import { createHash, randomBytes, randomUUID, X509Certificate } from "node:crypto";
import { access, chmod, lstat, mkdir, mkdtemp, readdir, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { get } from "node:https";
import path from "node:path";
import { homedir } from "node:os";
import { isIPv4 } from "node:net";
import { parseEnv } from "node:util";
import { terminalView as view } from "./setup-terminal.mjs";

const privileged = ["POSTGRES_PASSWORD", "MIGRATION_DATABASE_URL", "PGPASSWORD", "PGPASSFILE"];
const secret = () => randomBytes(32).toString("hex");

export function suggestTlsDirectory(
  root,
  platform = process.platform,
  env = process.env,
  home = homedir(),
) {
  const paths = platform === "win32" ? path.win32 : path.posix;
  const absolute = (value) =>
    typeof value === "string" &&
    paths.isAbsolute(value) &&
    !/[\x00-\x1f]/.test(value) &&
    (platform === "win32"
      ? /^[a-z]:[\\/]/i.test(value) && !/[<>:"|?*]/.test(value.slice(2))
      : !/[:,]/.test(value));
  const name = Array.from(paths.basename(root).replace(/[<>:"/\\|?*,\x00-\x1f]/g, "-"))
    .slice(0, 48)
    .join("")
    .replace(/[ .]+$/, "");
  const project =
    !name || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
      ? "proyecto-" + (name || "brixa")
      : name;
  const bases = [];
  if (platform === "win32") {
    if (absolute(env.LOCALAPPDATA)) bases.push(paths.join(env.LOCALAPPDATA, "Brixa"));
    // Una ruta redirigida de Windows no se puede inferir de HOME.
  } else if (platform === "darwin") {
    if (absolute(home)) bases.push(paths.join(home, "Library", "Application Support", "Brixa"));
  } else if (platform === "linux") {
    if (absolute(env.XDG_DATA_HOME)) bases.push(paths.join(env.XDG_DATA_HOME, "brixa"));
    if (absolute(home)) bases.push(paths.join(home, ".local", "share", "brixa"));
  }
  return bases
    .map((base) => paths.join(base, "certs", project))
    .find((candidate) => {
      const relative = paths.relative(root, candidate);
      return (
        paths.isAbsolute(relative) || relative === ".." || relative.startsWith(".." + paths.sep)
      );
    });
}

async function createSuggestedDirectory(directory) {
  const parent = path.dirname(directory);
  if (parent !== directory) await createSuggestedDirectory(parent);
  try {
    await mkdir(directory, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const entry = await lstat(directory);
  if (!entry.isDirectory() || ![0, process.getuid()].includes(entry.uid) || entry.mode & 0o022)
    throw new Error("Directorio inseguro");
}

function external(file, root) {
  const relative = path.relative(root, file);
  return relative === ".." || relative.startsWith(".." + path.sep);
}

function versionAtLeast(version, minimum) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) return false;
  for (const [index, required] of minimum.entries()) {
    const current = Number(match[index + 1]);
    if (current !== required) return current > required;
  }
  return true;
}

function ipv4Number(address) {
  return address.split(".").reduce((value, part) => value * 256 + Number(part), 0);
}

function subnet(cidr) {
  const [ip, bits] = cidr?.split("/") ?? [];
  if (!isIPv4(ip ?? "") || !/^\d+$/.test(bits ?? "") || Number(bits) > 32) return;
  const size = 2 ** (32 - Number(bits));
  const first = ipv4Number(ip);
  if (first % size === 0) return { first, last: first + size - 1 };
}

const tlsDefaults = {
  TLS_SUBNET: "172.30.240.0/28",
  TLS_DYNAMIC_RANGE: "172.30.240.8/29",
  TLS_NGINX_IP: "172.30.240.2",
};

function overlappingNetwork(cidr, networks, current) {
  const pool = subnet(cidr);
  if (!pool) return;
  return networks.find(
    (item) =>
      item !== current &&
      item.scope === "local" &&
      item.ipam?.some(({ Subnet }) => {
        const other = subnet(Subnet);
        return other && pool.first <= other.last && other.first <= pool.last;
      }),
  );
}

function suggestTlsNetwork(networks) {
  for (let index = 0; index < 32; index++) {
    const prefix = "172.30." + (240 + Math.floor(index / 16)) + ".";
    const base = (index % 16) * 16;
    const cidr = prefix + base + "/28";
    if (!overlappingNetwork(cidr, networks))
      return {
        TLS_SUBNET: cidr,
        TLS_DYNAMIC_RANGE: prefix + (base + 8) + "/29",
        TLS_NGINX_IP: prefix + (base + 2),
      };
  }
}

export function dockerUpHint(diagnostic) {
  if (/pool overlaps/i.test(diagnostic))
    return "La subred solicitada entra en conflicto con otra red Docker. Revisa TLS_SUBNET, TLS_DYNAMIC_RANGE y TLS_NGINX_IP sin eliminar recursos.";
  if (/invalid pool request/i.test(diagnostic))
    return "Docker rechazó la configuración IPAM. Revisa TLS_SUBNET, TLS_DYNAMIC_RANGE y TLS_NGINX_IP.";
  if (
    /port is already allocated|address already in use|failed to bind host port|ports are not available/i.test(
      diagnostic,
    )
  )
    return "Un puerto publicado está ocupado. Revisa el puerto y conserva los volúmenes.";
  if (
    /unhealthy|health check|waiting for.*timeout|wait timeout|context deadline exceeded/i.test(
      diagnostic,
    )
  )
    return "Docker no confirmó la salud del servicio. Revisa docker compose ps -a y los logs del servicio antes de reintentar.";
  return "Revisa los contenedores y su salud con docker compose ps -a antes de reintentar. Conserva los volúmenes.";
}

export async function checkDockerNetwork(
  network,
  name,
  hasContainers,
  exec,
  fail,
  allowSuggestion = false,
) {
  if (!network || network.name !== name + "_default" || network.external)
    fail("El proyecto debe utilizar la red local generada por Compose.");
  const ids = (
    await exec("Inspeccionando las redes Docker", ["network", "ls", "-q"], {
      capture: true,
    })
  )
    .split("\n")
    .filter(Boolean);
  const networks = ids.length
    ? (
        await exec(
          "Comprobando propiedad y rangos de red",
          [
            "network",
            "inspect",
            "--format",
            '{"name":{{json .Name}},"scope":{{json .Scope}},"driver":{{json .Driver}},"ipam":{{json .IPAM.Config}},"project":{{json (index .Labels "com.docker.compose.project")}},"key":{{json (index .Labels "com.docker.compose.network")}},"hash":{{json (index .Labels "com.docker.compose.config-hash")}}}',
            ...ids,
          ],
          { capture: true },
        )
      )
        .split("\n")
        .map((line) => JSON.parse(line))
    : [];
  const requested = network.ipam?.config ?? [];
  const owned = networks.filter((item) => item.name === network.name);
  if (owned.length > 1) fail("Docker devolvió más de una red para " + network.name + ".");
  const [current] = owned;
  if (current) {
    if (
      !hasContainers ||
      current.project !== name ||
      current.key !== "default" ||
      current.scope !== "local"
    )
      fail("Hay una red existente que setup no puede atribuir a este proyecto.");
    // Compose representa NetworkConfig como JSON tanto en config como al calcular su hash.
    // Si otra versión produce una representación distinta, es más seguro detenerse.
    const hash = createHash("sha256").update(JSON.stringify(network)).digest("hex");
    if (
      current.driver !== (network.driver || "bridge") ||
      (current.hash && current.hash !== hash) ||
      (requested.length &&
        (current.ipam?.length !== requested.length ||
          requested.some(({ subnet, ip_range, gateway }, index) => {
            const actual = current.ipam[index];
            return (
              actual.Subnet !== subnet ||
              (actual.IPRange || "") !== (ip_range || "") ||
              Boolean(gateway && actual.Gateway !== gateway)
            );
          })))
    )
      fail(
        "La red " +
          network.name +
          " difiere del Compose efectivo. Revisa TLS_SUBNET, TLS_DYNAMIC_RANGE y TLS_NGINX_IP antes de repetir npm run setup. No se modificó la red.",
      );
  } else if (hasContainers) {
    fail(
      "Falta la red esperada de los contenedores existentes. Revisa el estado sin eliminar recursos.",
    );
  }

  for (const { subnet: cidr } of requested) {
    const conflict = overlappingNetwork(cidr, networks, current);
    if (!conflict) continue;
    const message = "La subred " + cidr + " se solapa con la red Docker " + conflict.name + ".";
    if (allowSuggestion && !current && !hasContainers) {
      return { message, suggestion: suggestTlsNetwork(networks) };
    }
    fail(
      message +
        " Revisa TLS_SUBNET, TLS_DYNAMIC_RANGE y TLS_NGINX_IP antes de repetir npm run setup.",
    );
  }
}

export async function checkHttps(origin, readCa, fail, interrupted) {
  const label = "/api/health por HTTPS";
  const clear = view.progress(label, false, interrupted);
  let passed = false;
  try {
    const ca = await readCa();
    const healthy = await new Promise((resolve) => {
      const request = get(
        new URL("/api/health", origin),
        { ca, family: 4, timeout: 5_000 },
        (response) => {
          response.resume();
          resolve(response.statusCode === 200);
        },
      );
      request.on("error", () => resolve(false));
      request.on("timeout", () => request.destroy());
    });
    if (!healthy) fail("El servicio no respondió por HTTPS con la CA configurada.");
    passed = true;
  } finally {
    clear();
    if (passed) view.success(label, "Verificado");
    else view.error(label + " · Falló la comprobación");
  }
}

const tlsPaths = ["TLS_CERT_PATH", "TLS_KEY_PATH", "TLS_CA_PATH"];

async function prepareTls({ root, settings, exec, fail, readFile, update, wasInterrupted }) {
  const configured = tlsPaths.some((name) => settings[name]);
  const reuse = tlsPaths.every((name) => settings[name]);
  let ca;
  if (!configured) {
    try {
      const caRoot = await exec(
        "Buscando mkcert y su CA",
        ["-CAROOT"],
        { capture: true, quiet: true, timeout: 5000 },
        "mkcert",
      );
      if (path.isAbsolute(caRoot)) {
        const candidate = await realpath(path.join(caRoot, "rootCA.pem"));
        const key = await lstat(path.join(caRoot, "rootCA-key.pem"));
        if (external(candidate, root) && key.isFile()) {
          new X509Certificate(await readFile(candidate));
          ca = candidate;
        }
      }
    } catch (error) {
      if (wasInterrupted()) throw error;
    }
  }
  let choice = "e";
  if (reuse) {
    view.info("Rutas TLS", "Desde .env; acceso y par por comprobar.");
  } else {
    view.detail("Existentes: usa las rutas TLS del .env. Generar: usa una CA local de mkcert.");
    view.detail(
      "La confianza de la CA en el navegador es manual. También puedes continuar más tarde.",
    );
    choice = await view.select(
      "¿Cómo quieres preparar HTTPS local?",
      [
        { value: "e", label: "Usar certificados existentes" },
        { value: "g", label: "Generar certificados con mkcert" },
        { value: "p", label: "Configurar más tarde" },
      ],
      ca ? 1 : 0,
    );
    if (choice !== "e" && choice !== "g") return false;
  }
  const origin = URL.parse(settings.AUTH_PUBLIC_ORIGIN ?? "");
  const port = Number(settings.TLS_PORT || "8443");
  if (
    origin?.protocol !== "https:" ||
    origin.origin !== settings.AUTH_PUBLIC_ORIGIN ||
    !["localhost", "127.0.0.1"].includes(origin.hostname) ||
    (Number(origin.port) || 443) !== port ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    fail("Ajusta AUTH_PUBLIC_ORIGIN y TLS_PORT al mismo origen HTTPS de loopback.");

  const composeVersion = await exec(
    "Comprobando versión de Compose para TLS",
    ["compose", "version", "--short"],
    { capture: true },
  );
  const engineVersion = await exec(
    "Comprobando versión del motor para TLS",
    ["version", "--format", "{{.Server.Version}}"],
    { capture: true },
  );
  if (!versionAtLeast(composeVersion, [2, 24, 4]) || !versionAtLeast(engineVersion, [28, 0, 0]))
    fail("HTTPS requiere Docker Engine 28.0.0 y Docker Compose 2.24.4 o posteriores.");

  if (choice === "g") {
    if (configured)
      fail(
        "Ya hay rutas TLS configuradas. Conserva los archivos y repite npm run setup con la opción existente.",
      );
    if (!ca)
      fail(
        "Generar certificados requiere mkcert y una CA local existente fuera del proyecto. Prepara la CA manualmente o usa certificados existentes y repite npm run setup.",
      );
    const suggestion = suggestTlsDirectory(await realpath(root));
    view.detail("Se creará un subdirectorio privado para el par TLS, fuera del proyecto.");
    if (suggestion) view.detail("Ruta sugerida: " + suggestion);
    let parent;
    for (;;) {
      const answer = await view.ask(
        suggestion
          ? "Directorio de certificados [Enter para la ruta sugerida]: "
          : "Directorio externo existente: ",
      );
      const destination = answer || suggestion;
      if (destination && path.isAbsolute(destination) && !/[\x00-\x1f,:]/.test(destination)) {
        try {
          if (destination === suggestion) await createSuggestedDirectory(destination);
          const resolved = await realpath(destination);
          const stat = await lstat(resolved);
          if (
            stat.isDirectory() &&
            !/[\x00-\x1f,:]/.test(resolved) &&
            external(resolved, await realpath(root)) &&
            stat.uid === process.getuid() &&
            !(stat.mode & 0o022)
          ) {
            parent = resolved;
            break;
          }
        } catch (error) {
          if (wasInterrupted()) throw error;
        }
      }
      view.warn(
        "Usa un directorio absoluto externo de tu propiedad, sin escritura de grupo u otros. Puedes indicar uno existente.",
      );
    }
    view.info("Directorio de certificados", parent);
    if (wasInterrupted()) throw new DOMException("Pregunta cancelada", "AbortError");
    const directory = await mkdtemp(path.join(parent, "brixa-tls-"));
    const cert = path.join(directory, "tls.crt");
    const key = path.join(directory, "tls.key");
    await exec(
      "Emitiendo certificado local con la CA existente",
      ["-cert-file", cert, "-key-file", key, origin.hostname],
      {},
      "mkcert",
    );
    await chmod(key, 0o400);
    await chmod(cert, 0o644);
    await update({ TLS_CERT_PATH: cert, TLS_KEY_PATH: key, TLS_CA_PATH: ca });
    view.success(
      "Certificado emitido y rutas guardadas. Configura la confianza de la CA en el navegador.",
    );
  }

  for (const name of tlsPaths) {
    const file = settings[name];
    if (!file || !path.isAbsolute(file) || /[\x00-\x1f,:]/.test(file))
      fail("Configura " + name + " en .env con una ruta absoluta externa y repite npm run setup.");
  }
  return origin;
}

class TlsAccessPending extends Error {}

const keyHelp =
  "Prepara TLS_KEY_PATH con modo 0400 para la identidad efectiva de Nginx o una ACL Linux " +
  "limitada a esa identidad. Consulta «HTTPS local con Compose» en docs/deployment.md.";

async function retryTls(check, wasInterrupted) {
  for (;;) {
    try {
      await check();
      return true;
    } catch (error) {
      if (!(error instanceof TlsAccessPending) || wasInterrupted()) throw error;
      view.warn("HTTPS pendiente. " + error.message);
      view.detail(
        "Puedes ajustar los permisos o restaurar el archivo en la ruta configurada desde otra terminal.",
      );
    }
    if (
      (await view.select(
        "¿Cómo quieres continuar?",
        [
          { value: "retry", label: "Volver a comprobar" },
          { value: "later", label: "Continuar más tarde" },
        ],
        0,
      )) !== "retry"
    ) {
      view.info(
        "HTTPS pendiente",
        "Se conservó la preparación. Repite npm run setup para continuar.",
      );
      return false;
    }
  }
}

async function verifyTlsFiles(root, settings, origin, exec, fail, readFile, wasInterrupted) {
  for (const name of tlsPaths) {
    const file = settings[name];
    try {
      if (!external(await realpath(file), root) || !(await lstat(file)).isFile())
        fail(name + " debe apuntar a un archivo regular fuera del proyecto.");
      if (name !== "TLS_KEY_PATH") await access(file, constants.R_OK);
    } catch (error) {
      if (!["EACCES", "EPERM", "ENOENT"].includes(error.code)) throw error;
      throw new TlsAccessPending(
        name + " no está disponible. Comprueba que el archivo externo existe y es accesible.",
      );
    }
  }
  const key = await lstat(settings.TLS_KEY_PATH);
  if (key.nlink !== 1)
    throw new TlsAccessPending("TLS_KEY_PATH debe tener un único enlace. " + keyHelp);
  const mode = key.mode & 0o7777;
  const namedReader = mode === 0o440;
  if (namedReader) {
    let acl;
    try {
      acl = await exec(
        "Comprobando la ACL de TLS_KEY_PATH",
        ["-cn", "--", settings.TLS_KEY_PATH],
        { capture: true, resultLabel: null },
        "getfacl",
      );
    } catch (error) {
      if (wasInterrupted()) throw error;
      throw new TlsAccessPending(
        "No se pudo comprobar la ACL de TLS_KEY_PATH con getfacl. " + keyHelp,
      );
    }
    if (!/^user::r--\nuser:[0-9]+:r--\ngroup::---\nmask::r--\nother::---$/.test(acl))
      throw new TlsAccessPending("TLS_KEY_PATH tiene una ACL incompatible. " + keyHelp);
  } else if (mode !== 0o400) {
    throw new TlsAccessPending("TLS_KEY_PATH tiene permisos incompatibles. " + keyHelp);
  }
  let cert;
  try {
    cert = new X509Certificate(await readFile(settings.TLS_CERT_PATH));
  } catch (error) {
    if (!error.code?.startsWith("ERR_OSSL_")) throw error;
    fail(
      "TLS_CERT_PATH no contiene un certificado TLS reconocible. Revisa el archivo y repite npm run setup.",
    );
  }
  const hostMatches = isIPv4(origin.hostname)
    ? cert.checkIP(origin.hostname)
    : cert.checkHost(origin.hostname, { subject: "never" });
  if (!hostMatches) fail("El SAN del certificado no cubre el origen HTTPS.");
  await exec(
    "Comprobando vigencia y cadena del certificado TLS",
    [
      "verify",
      "-purpose",
      "sslserver",
      "-CAfile",
      settings.TLS_CA_PATH,
      "-untrusted",
      settings.TLS_CERT_PATH,
      isIPv4(origin.hostname) ? "-verify_ip" : "-verify_hostname",
      origin.hostname,
      settings.TLS_CERT_PATH,
    ],
    { failureHint: () => "Revisa la vigencia, el SAN y la cadena de TLS_CERT_PATH y TLS_CA_PATH." },
    "openssl",
  );
  view.info(
    "Cadena verificada contra TLS_CA_PATH. La confianza del navegador se configura manualmente.",
  );
  return namedReader;
}

function checkCompose(config, project, backend, root, tls, settings, fail) {
  const services = config.services;
  const expected = [
    "backend",
    ...(project.modality === "fullstack" ? ["frontend"] : []),
    ...(project.database === "postgres" ? ["postgres"] : []),
  ];
  if (Object.keys(services).sort().join() !== expected.sort().join())
    fail("Setup solo admite los servicios Compose generados.");
  for (const name of expected) {
    const service = services[name];
    if (
      service.env_file ||
      service.secrets ||
      (service.build &&
        (service.build.args || service.build.secrets || service.build.additional_contexts))
    )
      fail("El Compose modificado puede transmitir secretos a un contenedor o al build.");
    if (
      name !== "postgres" &&
      privileged.some((key) => Object.hasOwn(service.environment ?? {}, key))
    )
      fail("Compose entrega credenciales privilegiadas a un servicio de aplicación.");
  }
  if (
    services.backend.build?.context !== backend ||
    (services.frontend && services.frontend.build?.context !== path.join(root, "frontend"))
  )
    fail("Los contextos de construcción difieren de los generados.");
  if (
    services.postgres &&
    (services.postgres.ports?.length ||
      services.postgres.image !== "postgres:17.4-alpine" ||
      services.postgres.command ||
      services.postgres.entrypoint ||
      Object.keys(services.postgres.environment ?? {})
        .sort()
        .join() !== "POSTGRES_DB,POSTGRES_PASSWORD,POSTGRES_USER")
  )
    fail("PostgreSQL debe permanecer interno y recibir solo sus variables de administración.");
  if (services.postgres) {
    const effective = structuredClone(config);
    delete effective.services.postgres.environment.POSTGRES_PASSWORD;
    const rendered = JSON.stringify(effective);
    const owner = URL.parse(settings.MIGRATION_DATABASE_URL ?? "");
    if (
      [
        settings.MIGRATION_DATABASE_URL,
        settings.POSTGRES_PASSWORD,
        owner && decodeURIComponent(owner.password),
      ].some((value) => value?.length >= 12 && rendered.includes(value))
    )
      fail("La configuración Compose interpoló credenciales privilegiadas fuera de PostgreSQL.");
  }
  if (tls) {
    const ports = services.frontend.ports ?? [];
    const frontend = services.frontend;
    const mounts = new Map(frontend.volumes?.map((mount) => [mount.target, mount]));
    const ipam = config.networks?.default?.ipam?.config ?? [];
    const network = subnet(ipam[0]?.subnet);
    const dynamic = subnet(ipam[0]?.ip_range);
    const nginx = isIPv4(settings.TLS_NGINX_IP ?? "") ? ipv4Number(settings.TLS_NGINX_IP) : -1;
    if (
      ipam.length !== 1 ||
      !network ||
      !dynamic ||
      dynamic.first < network.first ||
      dynamic.last > network.last ||
      nginx <= network.first + 1 ||
      nginx >= network.last ||
      ipam[0]?.gateway === settings.TLS_NGINX_IP ||
      (nginx >= dynamic.first && nginx <= dynamic.last)
    )
      fail(
        "Red TLS inválida: revisa la relación entre TLS_SUBNET, TLS_DYNAMIC_RANGE y TLS_NGINX_IP.",
      );
    if (
      services.backend.ports?.length ||
      ports.length !== 1 ||
      ports[0].host_ip !== "127.0.0.1" ||
      ports[0].target !== 8443 ||
      Number(ports[0].published) !== Number(settings.TLS_PORT || "8443") ||
      frontend.networks.default.ipv4_address !== settings.TLS_NGINX_IP ||
      services.backend.environment.AUTH_TRUSTED_PROXIES !== settings.TLS_NGINX_IP ||
      services.backend.environment.AUTH_PUBLIC_ORIGIN !== settings.AUTH_PUBLIC_ORIGIN ||
      services.backend.environment.ACTIVATION_PAGE_URL !==
        settings.AUTH_PUBLIC_ORIGIN + "/activate" ||
      ![
        ["/etc/nginx/tls.crt", settings.TLS_CERT_PATH],
        ["/etc/nginx/tls.key", settings.TLS_KEY_PATH],
        ["/etc/nginx/conf.d/default.conf", path.join(root, "frontend/nginx.tls.conf")],
      ].every(([target, source]) => {
        const mount = mounts.get(target);
        return mount?.read_only && mount.type === "bind" && mount.source === source;
      })
    )
      fail("El override TLS efectivo no conserva los puertos, proxy o montajes de D-114.");
  }
}

export async function setupDocker({
  project,
  root,
  backend,
  plan,
  run,
  fail,
  readFile,
  wasInterrupted,
  publish,
}) {
  const env = Object.fromEntries(
    [
      "PATH",
      "HOME",
      "USER",
      "LOGNAME",
      "LANG",
      "TMPDIR",
      "XDG_CONFIG_HOME",
      "DOCKER_CONFIG",
      "CAROOT",
    ]
      .filter((key) => process.env[key] !== undefined)
      .map((key) => [key, process.env[key]]),
  );
  const exec = (label, args, flags = {}, command = "docker") =>
    run(label, command, args, root, { exactEnv: env, ...flags });
  view.section("Docker Compose");
  await exec("Comprobando Docker", ["--version"], {
    resultLabel: "Docker",
    resultStatus: "Disponible",
  });
  await exec("Comprobando Compose", ["compose", "version", "--short"], {
    resultLabel: "Compose",
    resultStatus: "Disponible",
  });
  const tlsCapable = project.auth && project.modality === "fullstack";
  if (process.platform !== "linux" || !process.stdin.isTTY || !process.stdout.isTTY) {
    view.warn(
      "Docker pendiente: el arranque asistido requiere una terminal en Linux. Consulta el README.",
    );
    return;
  }
  const stat = await lstat(root);
  if (stat.uid !== process.getuid() || stat.mode & 0o022)
    fail("El directorio del proyecto debe pertenecer al usuario y excluir escritura de terceros.");
  if (process.env.DOCKER_HOST || process.env.DOCKER_CONTEXT)
    fail("Desactiva DOCKER_HOST y DOCKER_CONTEXT y selecciona un contexto Docker local.");
  const host = await exec(
    "Verificando el contexto local de Docker",
    ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
    { capture: true },
  );
  if (!host.startsWith("unix:///"))
    fail("Setup solo aprovisiona con un daemon local mediante socket Unix.");
  await exec("Comprobando el daemon Docker", ["info", "--format", "{{.ServerVersion}}"], {
    failureHint: () =>
      "Verifica que el daemon local esté en ejecución y sea accesible. Repite npm run setup.",
  });

  const settings = parseEnv(plan?.content ?? "");
  if (Object.keys(settings).some((key) => key.startsWith("COMPOSE_")))
    fail("Las variables COMPOSE_* no están admitidas en el .env del asistente.");
  for (const directory of [
    backend,
    ...(project.modality === "fullstack" ? [path.join(root, "frontend")] : []),
  ]) {
    const ignore = (await readFile(path.join(directory, ".dockerignore"))).split(/\r?\n/);
    if (
      !ignore.includes(".env") ||
      !ignore.includes(".env.*") ||
      ignore.some((line) => line.trim().startsWith("!")) ||
      (await readFile(path.join(directory, "Dockerfile.dockerignore"), { optional: true })) !==
        undefined
    )
      fail(
        "Los contextos de construcción deben excluir .env y .env.* con el .dockerignore generado.",
      );
  }
  const update = async (values, replaceNetworkDefaults = false) => {
    let content = plan.content;
    for (const [name, value] of Object.entries(values)) {
      if (settings[name] === value) continue;
      const pattern = new RegExp("^" + name + "=[^\\r\\n]*", "gm");
      const lines = content.match(pattern) ?? [];
      const replaceDefault =
        replaceNetworkDefaults &&
        Object.hasOwn(tlsDefaults, name) &&
        settings[name] === tlsDefaults[name];
      if (lines.length > 1 || (lines.length && settings[name] && !replaceDefault))
        fail("No se reemplazará la configuración existente: " + name + ".");
      const line = name + "=" + JSON.stringify(value);
      content = lines.length
        ? content.replace(pattern, () => line)
        : content.trimEnd() + "\n" + line + "\n";
    }
    await publish({ ...plan, content });
    plan.content = plan.previous = content;
    Object.assign(settings, values);
  };

  view.section("Recursos de Compose");
  const base = ["compose", "--env-file", plan ? ".env" : "/dev/null", "-f", "compose.yaml"];
  const skeleton = JSON.parse(
    await exec(
      "Identificando recursos del proyecto Compose",
      [...base, "config", "--no-interpolate", "--format", "json"],
      { capture: true },
    ),
  );
  const name = skeleton.name;
  const projectLocation = createHash("sha256").update(root).digest("hex");
  const jobProjectLabel = "io.brixa.setup.job-project=" + projectLocation;
  const unfinished = await exec(
    "Comprobando trabajos puntuales anteriores",
    ["ps", "-aq", "--filter", "label=" + jobProjectLabel],
    { capture: true },
  );
  if (unfinished)
    fail(
      "Hay un trabajo puntual de setup registrado. Comprueba su estado en docker ps -a antes de repetir. Conserva los volúmenes.",
    );
  const migrations =
    project.database !== "none" &&
    (
      await readdir(path.join(backend, "drizzle"), { withFileTypes: true }).catch((error) => {
        if (error.code !== "ENOENT") throw error;
        return [];
      })
    ).some((entry) => entry.isFile() && entry.name.endsWith(".sql"));
  if (project.database !== "none" && !migrations) {
    if (project.auth) fail("Faltan las migraciones incluidas de Auth.");
    view.warn("Migraciones pendientes: genera SQL con db:generate antes de iniciar la aplicación.");
    return { pendingMigrations: true };
  }
  const volumeKey = project.database === "postgres" ? "postgres_data" : "sqlite_data";
  const volumeName = project.database === "none" ? undefined : skeleton.volumes?.[volumeKey]?.name;
  if (
    project.database !== "none" &&
    (volumeName !== name + "_" + volumeKey ||
      skeleton.volumes[volumeKey].external ||
      skeleton.volumes[volumeKey].driver_opts)
  )
    fail("La persistencia debe utilizar el volumen local generado por Compose.");
  const listContainers = async () =>
    (
      await exec(
        "Inspeccionando contenedores existentes",
        ["ps", "-aq", "--no-trunc", "--filter", "label=com.docker.compose.project=" + name],
        { capture: true },
      )
    )
      .split("\n")
      .filter(Boolean)
      .sort();
  const containers = await listContainers();
  const existing = new Map();
  for (const id of containers) {
    const { labels, image } = JSON.parse(
      await exec(
        "Comprobando la propiedad de un contenedor",
        ["inspect", "--format", '{"labels":{{json .Config.Labels}},"image":{{json .Image}}}', id],
        { capture: true },
      ),
    );
    if (labels["com.docker.compose.project.working_dir"] !== root)
      fail("El nombre Compose también pertenece a otro directorio.");
    const service = labels["com.docker.compose.service"];
    if (!Object.hasOwn(skeleton.services, service) || existing.has(service))
      fail("Los contenedores existentes no coinciden con los servicios del proyecto.");
    existing.set(service, { id, image, hash: labels["com.docker.compose.config-hash"] });
  }
  const hasVolume = async () =>
    volumeName &&
    (
      await exec("Buscando el volumen de datos", ["volume", "ls", "--format", "{{.Name}}"], {
        capture: true,
      })
    )
      .split("\n")
      .includes(volumeName);
  const volumeExists = await hasVolume();
  let volumeMarker;
  if (volumeExists) {
    const volume = JSON.parse(
      await exec(
        "Comprobando la propiedad del volumen",
        ["volume", "inspect", "--format", "{{json .}}", volumeName],
        { capture: true },
      ),
    );
    const service = project.database === "postgres" ? "postgres" : "backend";
    const attachedToProject = existing.has(service);
    const reservedBySetup =
      volume.Labels?.["io.brixa.setup.root"] === projectLocation &&
      /^[0-9a-f-]{36}$/.test(volume.Labels?.["io.brixa.setup"] ?? "");
    if (
      volume.Labels?.["com.docker.compose.project"] !== name ||
      volume.Labels?.["com.docker.compose.volume"] !== volumeKey ||
      volume.Driver !== "local" ||
      Object.keys(volume.Options ?? {}).length ||
      (!attachedToProject && !reservedBySetup)
    )
      fail(
        "Volumen existente no atribuible con seguridad. Comprueba su origen y los contenedores con docker compose ps -a. Conserva el volumen y continúa manualmente.",
      );
    if (reservedBySetup && project.database === "postgres")
      volumeMarker = volume.Labels["io.brixa.setup"];
    view.success(
      "Volumen de datos",
      reservedBySetup ? "Reserva de setup verificada" : "Existente, verificado",
    );
  }
  if (project.database !== "none" && !volumeExists && existing.size)
    fail("Hay contenedores existentes sin el volumen esperado. Revisa el estado manualmente.");

  if (existing.size) view.info("Contenedores", "Configuración y salud por comprobar.");
  const resume =
    existing.size || volumeExists || (tlsCapable && tlsPaths.every((key) => settings[key]));
  const question = resume
    ? "¿Retomar la preparación de Docker con la configuración y los recursos existentes?"
    : "¿Preparar el proyecto con Docker Compose?";
  if (!(await view.confirm(question))) {
    view.info("Preparación Docker aplazada", "Se conservaron la configuración y los recursos.");
    return;
  }
  const sameResources = async () =>
    (await listContainers()).join("\n") === containers.join("\n") &&
    (await hasVolume()) === volumeExists;
  if (
    !(await sameResources()) ||
    (plan && (await readFile(plan.destination, { privateFile: true })) !== plan.content)
  )
    fail(
      "La configuración o los recursos cambiaron durante la confirmación. Repite npm run setup.",
    );

  if (tlsCapable) view.section("HTTPS local");
  const tls =
    tlsCapable &&
    (await prepareTls({ root, settings, exec, fail, readFile, update, wasInterrupted }));
  if (tlsCapable && !tls) {
    view.warn(
      "HTTPS pendiente. Se conservó la configuración. Prepara el par TLS y repite npm run setup.",
    );
    return;
  }
  const compose = (label, args, flags) =>
    exec(label, [...base, ...(tls ? ["-f", "compose.tls.yaml"] : []), ...args], flags);

  const readCompose = async (flags) =>
    JSON.parse(
      await compose("Validando el Compose efectivo", ["config", "--format", "json"], {
        ...flags,
        capture: true,
      }),
    );
  const checkNetwork = async (config, hasContainers, allowSuggestion) => {
    if (Object.keys(config.networks ?? {}).length !== 1)
      fail("El proyecto debe utilizar la red local generada por Compose.");
    return checkDockerNetwork(
      config.networks.default,
      name,
      hasContainers,
      exec,
      fail,
      allowSuggestion,
    );
  };
  // Solo lectura/build de frontend. Compose exige interpolar también PostgreSQL.
  const previewFlags =
    project.database === "postgres" && !volumeExists
      ? {
          exactEnv: {
            ...env,
            DATABASE_URL: "postgresql://app_exec@postgres/app",
            POSTGRES_PASSWORD: "preflight",
          },
        }
      : {};
  let preview = await readCompose(previewFlags);
  checkCompose(preview, project, backend, root, tls, settings, fail);
  const pool = preview.networks?.default?.ipam?.config?.[0];
  const defaultNetwork =
    tls &&
    !volumeExists &&
    !existing.size &&
    pool?.subnet === tlsDefaults.TLS_SUBNET &&
    pool.ip_range === tlsDefaults.TLS_DYNAMIC_RANGE &&
    settings.TLS_NGINX_IP === tlsDefaults.TLS_NGINX_IP &&
    Object.entries(tlsDefaults).every(([key, value]) => !settings[key] || settings[key] === value);
  const conflict = await checkNetwork(preview, existing.size > 0, defaultNetwork);
  if (conflict) {
    view.warn(conflict.message);
    const { suggestion } = conflict;
    if (suggestion) {
      view.detail(
        "Sugerencia: " + suggestion.TLS_SUBNET + " sin solapamiento observado en Docker local.",
      );
      view.detail("Las VPN y rutas externas pueden exigir otra configuración.");
    } else {
      view.warn("No se encontró una alternativa entre los rangos comprobados.");
    }
    const options = [
      { value: "manual", label: "Configurar manualmente" },
      { value: "later", label: "Continuar más tarde" },
    ];
    if (suggestion)
      options.unshift({ value: "suggested", label: "Usar la configuración sugerida" });
    const choice = await view.select("¿Cómo quieres continuar?", options, suggestion ? 0 : 1);
    if (choice !== "suggested") {
      if (choice === "manual")
        view.detail(
          "Ajusta juntos TLS_SUBNET, TLS_DYNAMIC_RANGE y TLS_NGINX_IP en .env; la IP debe quedar dentro de la subred y fuera del rango dinámico y de la puerta de enlace.",
        );
      view.info("Red pendiente", "Conserva la configuración y repite npm run setup.");
      return;
    }
    preview = await readCompose({
      exactEnv: { ...(previewFlags.exactEnv ?? env), ...suggestion },
    });
    checkCompose(preview, project, backend, root, tls, { ...settings, ...suggestion }, fail);
    const selected = preview.networks.default.ipam.config[0];
    if (
      selected.subnet !== suggestion.TLS_SUBNET ||
      selected.ip_range !== suggestion.TLS_DYNAMIC_RANGE
    )
      fail(
        "Compose no aplicó la subred sugerida. Revisa compose.tls.yaml; no se guardó la selección.",
      );

    await checkNetwork(preview, false);
    await update(suggestion, true);
    view.success("Red TLS", "Configuración guardada en .env");
  }

  if (tls) {
    const frontend = preview.services.frontend;
    if (
      frontend.user ||
      frontend.userns_mode ||
      frontend.group_add ||
      frontend.privileged ||
      frontend.cap_add?.length
    )
      fail(
        "El servicio frontend debe conservar la identidad sin privilegios de la imagen generada.",
      );
    const mounts = frontend.volumes.filter(({ target }) =>
      ["/etc/nginx/tls.key", "/etc/nginx/tls.crt"].includes(target),
    );
    const existingImage = existing.get("frontend")?.image;
    let imageReady = Boolean(existingImage);
    if (existingImage) view.info("Imagen frontend", "Se usará la del contenedor.");
    const ready = await retryTls(async () => {
      const namedReader = await verifyTlsFiles(
        root,
        settings,
        tls,
        exec,
        fail,
        readFile,
        wasInterrupted,
      );
      if (!imageReady) {
        await compose(
          "Construyendo la imagen frontend para comprobar TLS",
          ["build", "frontend"],
          previewFlags,
        );
        imageReady = true;
      }
      const unreadable = await exec(
        "Comprobando que Nginx puede leer el par TLS y que certificado y clave coinciden",
        [
          "run",
          "--rm",
          "--network",
          "none",
          "--cap-drop",
          "ALL",
          "--security-opt",
          "no-new-privileges",
          ...mounts.flatMap(({ source, target }) => [
            "--mount",
            `type=bind,src=${source},dst=${target},readonly`,
          ]),
          "--entrypoint",
          "sh",
          existingImage ?? frontend.image ?? name + "-frontend",
          "-ec",
          [
            'test "$(id -u)" -ne 0',
            // Comprueba que se puede abrir el montaje sin leer ni imprimir su contenido.
            "unreadable=",
            "for file in /etc/nginx/tls.key /etc/nginx/tls.crt; do",
            '  if ! ( : < "$file" ) 2>/dev/null; then printf "%s\\n" "$file"; unreadable=1; fi',
            "done",
            'if test -n "$unreadable"; then exit 0; fi',
            // Si el proceso no es el propietario y no tiene capacidades, la única
            // vía de lectura del patrón ACL admitido es su entrada nominal.
            ...(namedReader
              ? [
                  'if test "$(id -u)" = "$(stat -c %u /etc/nginx/tls.key)"; then echo /etc/nginx/tls.key; exit 0; fi',
                ]
              : []),
            "config=$(mktemp)",
            `printf '%s\n' 'pid /tmp/nginx.pid; error_log stderr; events {} http { access_log off; server { listen 8443 ssl; ssl_certificate /etc/nginx/tls.crt; ssl_certificate_key /etc/nginx/tls.key; } }' > "$config"`,
            'nginx -t -c "$config"',
          ].join("\n"),
        ],
        {
          capture: true,
          resultLabel: null,
          failureHint: (diagnostic) => {
            if (
              /bind source path does not exist|error mounting [^\n]+: permission denied/i.test(
                diagnostic,
              )
            )
              throw new TlsAccessPending(
                "Docker no pudo montar el par TLS. Revisa las rutas TLS_KEY_PATH y TLS_CERT_PATH y su acceso desde el daemon. " +
                  keyHelp,
              );
            if (/key values mismatch/i.test(diagnostic))
              return "TLS_CERT_PATH y TLS_KEY_PATH no forman un par. Revisa los archivos y repite npm run setup.";
            return "Nginx no pudo validar el par TLS. Revisa el formato y la correspondencia del certificado y la clave.";
          },
        },
      );
      if (unreadable) {
        const paths = [
          ["/etc/nginx/tls.key", "TLS_KEY_PATH"],
          ["/etc/nginx/tls.crt", "TLS_CERT_PATH"],
        ]
          .filter(([target]) => unreadable.split("\n").includes(target))
          .map(([, name]) => name);
        if (!paths.length) fail("Resultado inesperado al comprobar el acceso TLS de Nginx.");
        throw new TlsAccessPending(
          "Nginx no tiene el acceso requerido a " +
            paths.join(" y ") +
            ". " +
            (paths.includes("TLS_KEY_PATH")
              ? keyHelp
              : "Da acceso de lectura al certificado público a la identidad efectiva de Nginx."),
        );
      }
      view.success("Par TLS", "Leído y validado por Nginx");
    }, wasInterrupted);
    if (!ready) return;
    if (
      !(await sameResources()) ||
      JSON.stringify(await readCompose(previewFlags)) !== JSON.stringify(preview)
    )
      fail(
        "Los recursos o la configuración Compose cambiaron. Se conservaron los archivos TLS. Repite npm run setup.",
      );
    await checkNetwork(preview, existing.size > 0);
  }

  let postgres;
  if (project.database === "postgres") {
    view.section("PostgreSQL");
    const database = settings.POSTGRES_DB || "app";
    const admin = settings.POSTGRES_USER || "postgres";
    if (
      !/^[a-z_][a-z_0-9]*$/.test(database) ||
      !/^[a-z_][a-z_0-9]*$/.test(admin) ||
      ["postgres", "template0", "template1"].includes(database) ||
      ["app_exec", "table_owner"].includes(admin)
    )
      fail("POSTGRES_DB y POSTGRES_USER deben identificar una base dedicada y su administrador.");
    const keys = ["POSTGRES_PASSWORD", "DATABASE_URL", "MIGRATION_DATABASE_URL"];
    const fresh = !volumeExists;
    if (fresh) {
      if (keys.some((key) => settings[key]))
        fail("Ya hay credenciales, pero falta el volumen. Revisa el estado antes de aprovisionar.");
      view.detail(
        "Se creará una base local dedicada. Las credenciales quedarán en el .env privado.",
      );
      if (!(await view.confirm("¿Crear y aprovisionar un PostgreSQL local dedicado?"))) {
        view.warn(
          "PostgreSQL pendiente. Se conservó la configuración TLS. Repite npm run setup para aprovisionar la base.",
        );
        return;
      }
      await update({
        POSTGRES_PASSWORD: secret(),
        DATABASE_URL: "postgresql://app_exec:" + secret() + "@postgres:5432/" + database,
        MIGRATION_DATABASE_URL:
          "postgresql://table_owner:" + secret() + "@postgres:5432/" + database,
      });
      view.success("Credenciales de PostgreSQL", "Guardadas en .env privado");
    }
    if (!keys.every((key) => settings[key]))
      fail("Faltan credenciales en el .env privado para comprobar el PostgreSQL existente.");
    const password = (value, role) => {
      const url = URL.parse(value);
      if (
        !url ||
        !["postgres:", "postgresql:"].includes(url.protocol) ||
        url.username !== role ||
        url.hostname !== "postgres" ||
        (url.port && url.port !== "5432") ||
        url.pathname !== "/" + database ||
        url.search ||
        url.hash ||
        !url.password
      )
        fail("Las credenciales deben corresponder a los roles y a la base interna de Compose.");
      return decodeURIComponent(url.password);
    };
    const ownerPassword = password(settings.MIGRATION_DATABASE_URL, "table_owner");
    const appPassword = password(settings.DATABASE_URL, "app_exec");
    if (
      new Set([settings.POSTGRES_PASSWORD, ownerPassword, appPassword]).size !== 3 ||
      [settings.POSTGRES_PASSWORD, ownerPassword, appPassword].some((value) =>
        /[\r\n\0]/.test(value),
      )
    )
      fail("PostgreSQL requiere tres contraseñas distintas de una sola línea.");
    postgres = { database, admin, fresh, ownerPassword, appPassword };
  }

  const config = await readCompose();
  checkCompose(config, project, backend, root, tls, settings, fail);
  await checkNetwork(config, existing.size > 0);
  if (existing.size) {
    const hashes = new Map(
      (
        await compose(
          "Verificando la configuración de contenedores existentes",
          ["config", "--hash=*"],
          { capture: true },
        )
      )
        .split("\n")
        .map((line) => line.split(/\s+/, 2)),
    );
    if ([...existing].some(([service, { hash }]) => hashes.get(service) !== hash))
      fail(
        "La configuración de un contenedor existente difiere. Revisa Compose manualmente antes de reintentar.",
      );
  }

  if (volumeName && !volumeExists) {
    volumeMarker = randomUUID();
    await exec("Reservando un volumen nuevo para este proyecto", [
      "volume",
      "create",
      "--label",
      "com.docker.compose.project=" + name,
      "--label",
      "com.docker.compose.volume=" + volumeKey,
      "--label",
      "io.brixa.setup=" + volumeMarker,
      "--label",
      "io.brixa.setup.root=" + projectLocation,
      volumeName,
    ]);
    const actual = await exec(
      "Confirmando reserva exclusiva del volumen",
      ["volume", "inspect", "--format", '{{index .Labels "io.brixa.setup"}}', volumeName],
      { capture: true },
    );
    if (actual !== volumeMarker) fail("El volumen ya existía. No se aprovisionará ni modificará.");
    view.success("Volumen de datos", "Nuevo, reservado");
  }

  const healthy = async (services) => {
    if (!services.every((service) => existing.has(service))) return false;
    const ids = (
      await exec(
        "Comprobando la salud de los contenedores existentes",
        [
          "ps",
          "--no-trunc",
          "--quiet",
          "--filter",
          "health=healthy",
          "--filter",
          "label=com.docker.compose.project=" + name,
        ],
        { capture: true },
      )
    ).split("\n");
    return services.every((service) => ids.includes(existing.get(service).id));
  };
  const services = Object.keys(config.services);
  const up = async (label, services, flags) => {
    const current = await readCompose();
    if (JSON.stringify(current) !== JSON.stringify(config))
      fail("La configuración Compose cambió durante setup. Revisa .env y repite npm run setup.");
    const attached =
      existing.size ||
      (
        await compose("Consultando contenedores", ["ps", "-aq"], {
          capture: true,
        })
      ).length;
    await checkNetwork(current, Boolean(attached));
    if (await healthy(services.length ? services : Object.keys(current.services))) {
      view.success(
        services.length ? "PostgreSQL existente" : "Servicios existentes",
        "Salud comprobada",
      );
      return false;
    }
    await compose(
      label,
      ["up", "-d", "--wait", "--wait-timeout", "90", "--no-recreate", ...services],
      {
        ...flags,
        failureHint: dockerUpHint,
      },
    );
    return true;
  };

  if (postgres)
    await preparePostgres({
      postgres,
      settings,
      compose,
      up,
      exec,
      volumeName,
      volumeMarker,
      backend,
      readFile,
      fail,
    });

  if (migrations || !(await healthy(services))) {
    view.section("Imágenes de la aplicación");
    await compose(
      "Construyendo las imágenes de la aplicación",
      tls ? ["build", "backend"] : ["build"],
      {
        timed: true,
        resultLabel: "Build de imágenes",
      },
    );
  } else {
    view.info("Imágenes de la aplicación", "Se conservan las de los servicios en ejecución.");
  }
  const image = config.services.backend.image ?? name + "-backend";
  const language = project.language === "ts" ? "ts" : "js";
  const tree = language === "ts" ? "dist" : "src";
  const runtime = { DATABASE_URL: settings.DATABASE_URL };
  const operation = postgres
    ? { MIGRATION_DATABASE_URL: settings.MIGRATION_DATABASE_URL }
    : { DATABASE_URL: "file:./data/app.db" };
  async function job(
    label,
    args,
    variables = {},
    tty = false,
    mounts = [],
    { resultLabel, resultStatus } = {},
  ) {
    const jobLabel = "io.brixa.setup.job=" + randomUUID();
    try {
      return await exec(
        label,
        [
          "run",
          "--rm",
          "--label",
          jobProjectLabel,
          "--label",
          jobLabel,
          ...(tty ? ["-it"] : []),
          "--network",
          postgres ? config.networks.default.name : "none",
          ...(project.database === "sqlite"
            ? ["--mount", "type=volume,src=" + volumeName + ",dst=/app/data"]
            : []),
          ...mounts,
          ...Object.keys(variables).flatMap((key) => ["--env", key]),
          image,
          "node",
          ...args,
        ],
        { tty, exactEnv: { ...env, ...variables }, resultLabel, resultStatus },
      );
    } catch (error) {
      if (wasInterrupted()) {
        try {
          const id = await exec(
            "Buscando el trabajo interrumpido",
            ["ps", "-q", "--filter", "label=" + jobLabel],
            { capture: true, afterInterrupt: true, timeout: 8_000 },
          );
          if (id && /^[a-f0-9]{12,64}$/.test(id))
            await exec("Deteniendo solo el trabajo interrumpido", ["stop", "--time", "5", id], {
              afterInterrupt: true,
              timeout: 8_000,
            });
        } catch {
          view.error(
            "No se pudo comprobar la parada del trabajo puntual. Revisa docker ps -a antes de repetir.",
          );
        }
      }
      throw error;
    }
  }
  const checkRuntime = (auth) =>
    job(
      auth
        ? "Comprobando los privilegios efectivos de Auth"
        : "Comprobando los privilegios de app_exec",
      [
        "--input-type=module",
        "--eval",
        'const {pool, checkRuntimeIdentity} = await import("./' +
          tree +
          '/db/client.js");' +
          "try { await (" +
          (auth
            ? '(await import("./' + tree + '/db/check-auth-privileges.js")).checkAuthPrivileges'
            : "checkRuntimeIdentity") +
          ")(); } finally { await pool.end(); }",
      ],
      runtime,
    );
  if (migrations) view.section(postgres ? "Migraciones PostgreSQL" : "SQLite y migraciones");
  if (postgres) await checkRuntime(false);
  if (migrations)
    await job("Aplicando migraciones pendientes", [tree + "/db/migrate.js"], operation, false, [], {
      resultLabel: "Migraciones",
      resultStatus: "Completadas",
    });
  if (project.auth) {
    view.section("Autenticación");
    if (postgres) await checkRuntime(true);
    for (const key of ["AUTH_PASSWORD_MIN_LENGTH", "AUTH_PASSWORD_MAX_LENGTH"]) {
      if (settings[key] !== undefined) operation[key] = settings[key];
    }
    const display = {};
    for (const key of ["TERM", "COLORTERM", "NO_COLOR", "LC_ALL", "LC_CTYPE", "LANG"]) {
      if (process.env[key] !== undefined) display[key] = process.env[key];
    }
    await job(
      "Comprobando el administrador inicial",
      [tree + "/auth/bootstrap-cli.js", "--if-needed"],
      { ...operation, ...display },
      true,
      [],
      { resultLabel: null },
    );
  }
  if (project.auth && !tls) {
    view.warn(
      "Backend con Auth preparado. Configura el transporte HTTPS externo antes de iniciar el servicio.",
    );
    return;
  }
  view.section("Servicios Docker");
  const started = await up("Iniciando los servicios y esperando su salud", [], {
    resultLabel: "Servicios Docker",
    resultStatus: "Salud comprobada",
  });
  const swagger = config.services.backend.environment?.ENABLE_API_DOCS;
  if (tls) {
    await checkHttps(
      settings.AUTH_PUBLIC_ORIGIN,
      () => readFile(settings.TLS_CA_PATH),
      fail,
      wasInterrupted(),
    );
    return {
      running: true,
      started,
      swagger,
      url: settings.AUTH_PUBLIC_ORIGIN,
      command: "docker compose --env-file .env -f compose.yaml -f compose.tls.yaml",
    };
  }
  const fullstack = project.modality === "fullstack";
  const service = fullstack ? "frontend" : "backend";
  const port = fullstack ? "8080" : "3000";
  const binding = await compose("Identificando la publicación HTTP", ["port", service, port], {
    capture: true,
  });
  const match = /^(?:0\.0\.0\.0|127\.0\.0\.1):([0-9]+)$/.exec(binding.split("\n")[0]);
  return {
    running: true,
    started,
    swagger,
    url: match && "http://localhost:" + match[1],
    command: "docker compose",
    portCommand: `docker compose port ${service} ${port}`,
  };
}

async function preparePostgres({
  postgres,
  settings,
  compose,
  up,
  exec,
  volumeName,
  volumeMarker,
  backend,
  readFile,
  fail,
}) {
  const { database, admin, fresh, ownerPassword, appPassword } = postgres;
  await up("Iniciando solo PostgreSQL y esperando su salud", ["postgres"]);
  const id = await compose("Identificando el contenedor PostgreSQL", ["ps", "-q", "postgres"], {
    capture: true,
  });
  if (!/^[a-f0-9]{12,64}$/.test(id)) fail("No se pudo identificar un único contenedor PostgreSQL.");
  const mounts = JSON.parse(
    await exec(
      "Confirmando el volumen montado en PostgreSQL",
      ["inspect", "--format", "{{json .Mounts}}", id],
      { capture: true },
    ),
  );
  if (
    !mounts.some(
      (item) =>
        item.Type === "volume" &&
        item.Name === volumeName &&
        item.Destination === "/var/lib/postgresql/data" &&
        item.RW,
    )
  )
    fail("PostgreSQL no está usando el volumen verificado del proyecto.");
  await compose("Esperando la conexión de red de PostgreSQL", [
    "exec",
    "-T",
    "postgres",
    "sh",
    "-c",
    'for n in $(seq 1 30); do pg_isready -q -h postgres -U "$1" -d "$2" && exit 0; sleep 1; done; exit 1',
    "sh",
    admin,
    database,
  ]);
  const psql = (label, args, flags) =>
    compose(
      label,
      [
        "exec",
        "-T",
        "postgres",
        "psql",
        "-XqAtw",
        "-U",
        admin,
        "-d",
        database,
        "-v",
        "ON_ERROR_STOP=1",
        ...args,
      ],
      flags,
    );
  async function checkIdentity(role, password) {
    const identity = await compose(
      "Verificando la conexión TCP de " + (role === admin ? "administración" : role),
      [
        "exec",
        "-T",
        "postgres",
        "sh",
        "-c",
        "IFS= read -r wrong; IFS= read -r PGPASSWORD; export PGPASSWORD; " +
          'if PGPASSWORD="$wrong" psql -XwAt -h postgres -U "$1" -d "$2" -c "SELECT 1" >/dev/null 2>&1; then exit 1; fi; ' +
          'exec psql -XwAt -h postgres -U "$1" -d "$2" -c "SELECT current_user"',
        "sh",
        role,
        database,
      ],
      { input: secret() + "\n" + password + "\n", capture: true },
    );
    if (identity !== role) fail("La identidad PostgreSQL no coincide con el rol solicitado.");
  }
  const roles = "('table_owner','app_exec')";
  if (volumeMarker) {
    const marker = await exec(
      "Verificando de nuevo el volumen reservado",
      ["volume", "inspect", "--format", '{{index .Labels "io.brixa.setup"}}', volumeName],
      { capture: true },
    );
    if (marker !== volumeMarker) fail("El volumen cambió antes del aprovisionamiento.");
    const empty = await psql(
      "Comprobando el estado de aprovisionamiento de PostgreSQL",
      [
        "-c",
        "SELECT NOT EXISTS (SELECT FROM pg_roles WHERE rolname IN " +
          roles +
          ") AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace) AND to_regnamespace('drizzle') IS NULL",
      ],
      { capture: true },
    );
    if (fresh && empty !== "t") fail("La base no está vacía. No se modificaron roles.");
    if (empty === "t") {
      if (!fresh)
        view.info("PostgreSQL", "Reserva existente; aprovisionamiento de roles pendiente.");
      await checkIdentity(admin, settings.POSTGRES_PASSWORD);
      await psql(
        "Aprovisionando los roles con ops/provision.sql",
        ["-v", "target=" + database, "-f", "-"],
        { input: await readFile(path.join(backend, "ops/provision.sql")) },
      );
      for (const [role, password] of [
        ["table_owner", ownerPassword],
        ["app_exec", appPassword],
      ]) {
        await psql(
          "Asignando una credencial SCRAM a " + role,
          ["-c", "SET password_encryption = 'scram-sha-256'", "-c", "\\password " + role],
          { input: password + "\n" + password + "\n" },
        );
      }
    }
  }
  const ready = await psql(
    "Comprobando verificadores SCRAM e identidades PostgreSQL",
    [
      "-c",
      "SELECT count(*) = 3 AND bool_and(COALESCE(rolpassword LIKE 'SCRAM-SHA-256$%', false) AND rolcanlogin) " +
        "AND bool_and(rolname NOT IN " +
        roles +
        " OR (NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) " +
        "AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=pg_authid.oid) " +
        "AND shobj_description(oid, 'pg_authid') IS NOT DISTINCT FROM 'Brixa Auth PostgreSQL / database oid ' || " +
        "(SELECT oid FROM pg_database WHERE datname = current_database()))) FROM pg_authid WHERE rolname IN ('" +
        admin +
        "','table_owner','app_exec')",
    ],
    { capture: true },
  );
  if (ready !== "t")
    fail(
      "Roles incompletos o incompatibles. Revisa la instancia dedicada y el .env con el operador según ops/README.md. Conserva el volumen y las credenciales.",
    );
  for (const [role, password] of [
    [admin, settings.POSTGRES_PASSWORD],
    ["table_owner", ownerPassword],
    ["app_exec", appPassword],
  ]) {
    await checkIdentity(role, password);
  }
}
