import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  mkdtemp,
  readFile,
  writeFile,
  mkdir,
  rm,
  stat,
  symlink,
  access,
  chmod,
  realpath,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { afterEach, expect, it } from "vitest";
import type { UserOptions } from "../types.js";
import { generate } from "./generate.js";

const roots: string[] = [];
const linux = process.platform === "linux";

async function project(options: Omit<UserOptions, "outputDir">) {
  const root = await mkdtemp(path.join(tmpdir(), "brixa setup "));
  roots.push(root);
  const app = path.join(root, "app");
  expect(await generate({ ...options, outputDir: app })).toEqual({ ok: true });
  return { root, app };
}

afterEach(async () =>
  Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))),
);

const auth = { modality: "fullstack", language: "ts", auth: true, database: "sqlite" } as const;
const dockerApp = { ...auth, database: "postgres", docker: true } as const;

function generateWithPermissiveUmask(options: UserOptions) {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `import { generate } from ${JSON.stringify(new URL("./generate.ts", import.meta.url).href)};
       process.umask(0o002);
       const result = await generate(JSON.parse(process.argv[1]));
       if (!result.ok) throw new Error(JSON.stringify(result.error));`,
      JSON.stringify(options),
    ],
    { cwd: path.resolve(import.meta.dirname, "../.."), encoding: "utf8", timeout: 10_000 },
  );
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
}

it.skipIf(process.platform === "win32").each([
  ["local", auth, "backend"],
  ["docker", dockerApp, "."],
  ["standalone", { modality: "backend", language: "js" }, "."],
] as const)(
  "crea directorios aptos para setup con umask permisiva (%s)",
  async (name, options, envDirectory) => {
    const root = await mkdtemp(path.join(tmpdir(), "brixa setup modes "));
    roots.push(root);
    const outputDir = path.join(root, name);
    generateWithPermissiveUmask({ ...options, outputDir });
    const directory = path.join(outputDir, envDirectory);
    expect((await stat(outputDir)).mode & 0o777).toBe(0o755);
    expect((await stat(directory)).mode & 0o777).toBe(0o755);
    if (linux && name !== "docker")
      expect(run(outputDir, (await npmFixture(root)).env).status).toBe(0);
  },
);

it.skipIf(process.platform === "win32")(
  "conserva los permisos existentes y rechaza la escritura de grupo en el backend",
  async () => {
    const root = await mkdtemp(path.join(tmpdir(), "brixa setup modes "));
    roots.push(root);
    const { env } = await npmFixture(root);
    const outputDir = path.join(root, "existing");
    const backend = path.join(outputDir, "backend");
    await mkdir(outputDir);
    await chmod(outputDir, 0o750);
    generateWithPermissiveUmask({ ...auth, outputDir });
    await chmod(backend, 0o775);
    expect((await stat(outputDir)).mode & 0o777).toBe(0o750);
    expect((await stat(backend)).mode & 0o777).toBe(0o775);
    if (linux) {
      expect(run(outputDir, env)).toMatchObject({
        status: 1,
        output: expect.stringContaining("Retira la escritura de grupo y otros"),
      });
      await expect(access(path.join(backend, ".env"))).rejects.toMatchObject({ code: "ENOENT" });
    }
  },
);

async function npmFixture(root: string) {
  const entry = path.join(root, "fake npm.mjs");
  await writeFile(
    entry,
    `
import { appendFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
if (process.argv.includes("install")) {
  appendFileSync(process.env.SETUP_TEST_TRACE, process.cwd() + "\\n");
  if (process.env.SETUP_TEST_FAILURE) {
    console.error(process.env.SETUP_TEST_FAILURE);
    process.exit(31);
  }
  if (process.env.SETUP_TEST_WAIT) {
    writeFileSync(process.env.SETUP_TEST_WAIT, "");
    if (process.env.SETUP_TEST_HEARTBEAT) {
      spawn(process.execPath, ["--input-type=module", "-e",
        'import { appendFileSync, writeFileSync } from "node:fs";' +
        'process.on("SIGTERM", () => {});' +
        'writeFileSync(process.env.SETUP_TEST_HEARTBEAT + ".pid", String(process.pid));' +
        'setInterval(() => appendFileSync(process.env.SETUP_TEST_HEARTBEAT, "."), 25);'
      ], { stdio: "ignore" });
    }
    setInterval(() => {}, 100);
  }
} else if (process.argv.includes("db:migrate") || process.argv.includes("auth:bootstrap")) {
  const bootstrap = process.argv.includes("auth:bootstrap");
  if (bootstrap && !process.argv.includes("--if-needed")) process.exit(35);
  if (!process.env.DATABASE_URL || process.env.MIGRATION_DATABASE_URL || process.env.POSTGRES_PASSWORD) process.exit(36);
  appendFileSync(process.env.SETUP_TEST_TRACE + ".db", (bootstrap ? "bootstrap" : "migrate") + "\\n");
  if (!bootstrap && process.env.SETUP_TEST_MIGRATION_FAILURE) {
    console.error(process.env.SETUP_TEST_MIGRATION_FAILURE);
    process.exit(37);
  }
}`,
  );
  const trace = path.join(root, "installations");
  const env: NodeJS.ProcessEnv = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "npm_execpath"),
    ),
    npm_execpath: entry,
    SETUP_TEST_TRACE: trace,
  };
  delete env.LOGIN_ABUSE_HMAC_KEY;
  delete env.DATABASE_URL;
  delete env.NODE_ENV;
  delete env.ENABLE_API_DOCS;
  return { env, trace };
}

function run(app: string, env: NodeJS.ProcessEnv) {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, ["scripts/setup.mjs"], {
    cwd: app,
    env,
    encoding: "utf8",
    timeout: 10_000,
  });
  if (error) throw error;
  return { status, output: stdout + stderr };
}

function stopFixtureProcess(pid: number) {
  if (!pid) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

it("incluye el mismo asistente en TS y JS y conserva los manifiestos de aplicación", async () => {
  const ts = await project(auth);
  const js = await project({ ...auth, language: "js" });
  expect(await readFile(path.join(ts.app, "scripts/setup.mjs"), "utf8")).toBe(
    await readFile(path.join(js.app, "scripts/setup.mjs"), "utf8"),
  );
  expect(JSON.parse(await readFile(path.join(ts.app, "package.json"), "utf8"))).toEqual({
    private: true,
    engines: { node: "^24.0.0 || >=26.0.0" },
    scripts: { setup: "node scripts/setup.mjs" },
  });
  for (const part of ["backend", "frontend"]) {
    expect(
      JSON.parse(await readFile(path.join(ts.app, part, "package.json"), "utf8")).scripts.setup,
    ).toBeUndefined();
  }
  const frontend = await project({ modality: "frontend", language: "js" });
  const { env, trace } = await npmFixture(frontend.root);
  expect(
    JSON.parse(await readFile(path.join(frontend.app, "package.json"), "utf8")).scripts.setup,
  ).toBe("node scripts/setup.mjs");
  const frontendRun = run(frontend.app, { ...env, FORCE_COLOR: "3" });
  expect(frontendRun).toMatchObject({
    status: 0,
    output: expect.stringContaining("No requerida"),
  });
  const frontendOutput = frontendRun.output;
  expect(frontendOutput).toContain("B R I X A  / setup");
  expect(frontendOutput).not.toMatch(/JavaScript|React|Vite|Tailwind CSS/);
  expect(frontendOutput).toContain("02 -- Dependencias");
  expect(frontendOutput).toMatch(/Frontend {2,}\d+\.\d s/);
  expect(frontendOutput).toContain("Tu proyecto está preparado para iniciar.");
  expect(frontendOutput).toMatch(/\| Siguientes pasos +\|/);
  expect(frontendOutput).not.toContain("\u001b");
  expect(frontendOutput).not.toMatch(/Autenticación|Swagger UI/);
  expect(await realpath((await readFile(trace, "utf8")).trim())).toBe(await realpath(frontend.app));
  await expect(access(path.join(frontend.app, "node_modules"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  const backend = await project({ modality: "backend", language: "js", docker: true });
  expect(JSON.parse(await readFile(path.join(backend.app, "package.json"), "utf8"))).toMatchObject({
    scripts: { setup: "node scripts/setup.mjs" },
    dependencies: { express: expect.any(String) },
  });
  expect(await readFile(path.join(backend.app, ".dockerignore"), "utf8")).toContain(
    ".brixa-setup/",
  );
}, 20_000);

it.runIf(linux)(
  "crea y reutiliza el entorno privado sin rotar secretos ni empaquetarlos",
  async () => {
    const { root, app } = await project({ ...auth, apiDocs: true });
    const destination = path.join(app, "backend", ".env");
    const { env, trace } = await npmFixture(root);
    const first = run(app, env);
    expect(first).toMatchObject({
      status: 0,
      output: expect.stringContaining("Creado con permisos 0600"),
    });
    expect((await readFile(trace, "utf8")).trim().split("\n")).toEqual(
      ["backend", "frontend"].map((part) => path.join(app, part)),
    );
    expect((await stat(destination)).mode & 0o777).toBe(0o600);
    const file = await readFile(destination, "utf8");
    const secret = parseEnv(file).LOGIN_ABUSE_HMAC_KEY ?? "";
    expect(secret).toMatch(/^[a-f0-9]{64}$/);
    expect(first.output).not.toContain(secret);
    expect(first.output).toContain("Clave HMAC de Auth");
    expect(first.output).toMatch(/Swagger UI {2,}Deshabilitado/);
    expect(first.output).toContain("requiere el administrador inicial");
    expect(first.output).toContain("npm run dev -- --strictPort");
    expect(parseEnv(file).ACTIVATION_PAGE_URL).toBe("http://localhost:5173/activate");
    const second = run(app, { ...env, ENABLE_API_DOCS: "true" });
    expect(second).toMatchObject({
      status: 0,
      output: expect.stringContaining("Reutilizado sin cambios"),
    });
    expect(second.output).not.toContain(secret);
    expect(second.output).not.toContain("Clave HMAC de Auth");
    expect(second.output).toMatch(/Swagger UI {2,}Habilitado/);
    expect(await readFile(destination, "utf8")).toBe(file);

    const npmEntry = process.env.npm_execpath;
    if (!npmEntry) throw new Error("Ejecuta esta prueba con npm test.");
    const pack = spawnSync(
      process.execPath,
      [
        npmEntry,
        "pack",
        "--ignore-scripts",
        "--dry-run",
        "--json",
        "--cache",
        path.join(root, "cache"),
      ],
      {
        cwd: path.join(app, "backend"),
        encoding: "utf8",
        timeout: 10_000,
      },
    );
    expect(pack.status).toBe(0);
    const files: { path: string }[] = JSON.parse(pack.stdout)[0].files;
    expect(files.map(({ path: name }) => name)).toContain(".env.example");
    expect(files.map(({ path: name }) => name)).not.toContain(".env");
    expect(pack.stdout + pack.stderr).not.toContain(secret);
  },
);

it.runIf(linux)(
  "rechaza configuraciones incompletas, enlaces y fallos de instalación sin divulgar valores",
  async () => {
    const { root, app } = await project(auth);
    const { env } = await npmFixture(root);
    const location = path.join(app, "backend", ".env");
    const secret = randomBytes(24).toString("hex");
    await writeFile(location, `LOGIN_ABUSE_HMAC_KEY=${secret}\n`, { mode: 0o600 });
    const incomplete = run(app, env);
    expect(incomplete).toMatchObject({
      status: 1,
      output: expect.stringContaining("LOGIN_ABUSE_HMAC_KEY"),
    });
    expect(incomplete.output).not.toContain(secret);
    expect(await readFile(location, "utf8")).toContain(secret);
    await rm(location);
    const other = path.join(root, "target.env");
    await writeFile(other, secret);
    await symlink(other, location);
    expect(run(app, env)).toMatchObject({
      status: 1,
      output: expect.stringContaining("sin enlaces"),
    });
    expect(await readFile(other, "utf8")).toBe(secret);
    await rm(location);
    const lock = path.join(app, "backend", ".brixa-setup");
    await mkdir(lock);
    await writeFile(path.join(lock, ".env"), secret, { mode: 0o600 });
    expect(run(app, env)).toMatchObject({
      status: 1,
      output: expect.stringContaining("consérvalo en privado"),
    });
    expect(await readFile(path.join(lock, ".env"), "utf8")).toBe(secret);
    await rm(lock, { recursive: true });
    const failed = run(app, { ...env, SETUP_TEST_FAILURE: secret });
    expect(failed).toMatchObject({ status: 1, output: expect.stringContaining("código 31") });
    expect(failed.output).not.toContain(secret);
    expect(failed.output).toContain("npm install en backend");
    await expect(access(location)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it.runIf(linux)(
  "espera las credenciales Google antes de migrar o arrancar y conserva las claves",
  async () => {
    const { root, app } = await project({ ...auth, google: true, totp: true });
    const { env, trace } = await npmFixture(root);
    delete env.GOOGLE_CLIENT_ID;
    delete env.GOOGLE_CLIENT_SECRET;
    delete env.AUTH_TOTP_ENCRYPTION_KEY;
    delete env.AUTH_PUBLIC_ORIGIN;
    const pending = run(app, env);
    expect(pending.status).toBe(0);
    expect(pending.output).toContain("Completa Google en backend/.env");
    expect(pending.output).not.toContain("npm run dev");
    await expect(access(trace + ".db")).rejects.toMatchObject({ code: "ENOENT" });
    const file = path.join(app, "backend/.env");
    const initial = await readFile(file, "utf8");
    const key = parseEnv(initial).AUTH_TOTP_ENCRYPTION_KEY ?? "";
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(pending.output).not.toContain(key);
    const resumed = run(app, env);
    expect(resumed.status).toBe(1);
    expect(resumed.output).toContain("GOOGLE_CLIENT_SECRET");
    expect(await readFile(file, "utf8")).toBe(initial);
  },
);

it.runIf(linux)(
  "comprueba las migraciones de SQLite y solo invoca bootstrap después de migrar Auth",
  async () => {
    const { root, app } = await project(auth);
    const { env, trace } = await npmFixture(root);
    const secret = randomBytes(24).toString("hex");
    const result = run(app, { ...env, SETUP_TEST_MIGRATION_FAILURE: secret });
    expect(result).toMatchObject({ status: 1, output: expect.stringContaining("código 37") });
    expect(result.output).not.toContain(secret);
    expect(await readFile(trace + ".db", "utf8")).toBe("migrate\n");
    expect(run(app, env).status).toBe(0);
    expect(await readFile(trace + ".db", "utf8")).toBe("migrate\nmigrate\nbootstrap\n");

    const plain = await project({ ...auth, auth: false });
    const plainFixture = await npmFixture(plain.root);
    const pending = run(plain.app, plainFixture.env).output;
    expect(pending).toContain("npm run db:generate");
    expect(pending).toContain("Preparación parcial");
    expect(pending).not.toContain("Preparación completada");
    expect(pending).not.toContain("npm run dev");
    expect(pending).toContain("npm run setup");
    await mkdir(path.join(plain.app, "backend/drizzle"), { recursive: true });
    await writeFile(path.join(plain.app, "backend/drizzle/0000_fixture.sql"), "SELECT 1;");
    expect(run(plain.app, plainFixture.env).status).toBe(0);
    expect(await readFile(plainFixture.trace + ".db", "utf8")).toBe("migrate\n");
  },
);

it.runIf(linux)("en Docker omite npm y prepara solo el entorno de Compose", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "brixa setup docker "));
  roots.push(root);
  const app = path.join(root, "app");
  generateWithPermissiveUmask({ ...dockerApp, outputDir: app });
  const { env, trace } = await npmFixture(root);
  await writeFile(
    path.join(root, "docker"),
    '#!/bin/sh\ntest -z "$POSTGRES_PASSWORD$MIGRATION_DATABASE_URL$SETUP_TEST_AMBIENT" || exit 42\ncase "$*" in "--version"|"compose version --short") exit 0;; *) exit 1;; esac\n',
    { mode: 0o700 },
  );
  const ambient = randomBytes(32).toString("hex");
  const result = run(app, {
    ...env,
    PATH: root + path.delimiter + env.PATH,
    POSTGRES_PASSWORD: ambient,
    MIGRATION_DATABASE_URL: ambient,
    SETUP_TEST_AMBIENT: ambient,
  });
  expect(result).toMatchObject({
    status: 0,
    output: expect.stringContaining("Las instala Docker"),
  });
  await expect(access(trace)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(access(path.join(app, "backend", ".env"))).rejects.toMatchObject({ code: "ENOENT" });
  const file = parseEnv(await readFile(path.join(app, ".env"), "utf8"));
  expect(file.LOGIN_ABUSE_HMAC_KEY).toMatch(/^[a-f0-9]{64}$/);
  expect(file.DATABASE_URL).toBe("");
  expect(file).not.toHaveProperty("POSTGRES_PASSWORD");
  expect(file).not.toHaveProperty("MIGRATION_DATABASE_URL");
  expect(result.output).toContain("Configuración pendiente: DATABASE_URL");
  expect(result.output).not.toContain(ambient);
  expect(result.output).toContain("el arranque asistido requiere una terminal");
  expect(result.output).toContain("Preparación parcial");
  expect(result.output).toContain("Completa la preparación TLS y repite npm run setup.");
  expect(result.output).not.toContain(" up -d");
  expect(result.output).not.toContain("Servicios Docker iniciados");
  await expect(access(path.join(app, ".env.migration"))).rejects.toMatchObject({ code: "ENOENT" });
  await expect(access(path.join(app, "scripts/setup-docker.mjs"))).resolves.toBeUndefined();
});

it.runIf(linux)(
  "bloquea otra ejecución y cancela el árbol de instalación sin publicar el entorno",
  async () => {
    const { root, app } = await project(auth);
    const { env } = await npmFixture(root);
    const marker = path.join(root, "started");
    const heartbeat = path.join(root, "heartbeat");
    const child = spawn(process.execPath, ["scripts/setup.mjs"], {
      cwd: app,
      env: { ...env, SETUP_TEST_WAIT: marker, SETUP_TEST_HEARTBEAT: heartbeat },
      stdio: "ignore",
    });
    const exited = new Promise<number | null>((resolve) => child.once("close", resolve));
    try {
      await expect
        .poll(() =>
          access(marker).then(
            () => true,
            () => false,
          ),
        )
        .toBe(true);
      await expect
        .poll(() =>
          access(heartbeat).then(
            () => true,
            () => false,
          ),
        )
        .toBe(true);
      const simultaneous = run(app, env);
      expect(simultaneous).toMatchObject({
        status: 1,
        output: expect.stringContaining("podría seguir activo"),
      });
      child.kill("SIGTERM");
      expect(await exited).toBe(130);
      const stopped = await readFile(heartbeat, "utf8");
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(await readFile(heartbeat, "utf8")).toBe(stopped);
      await expect(access(path.join(app, "backend", ".env"))).rejects.toMatchObject({
        code: "ENOENT",
      });
      await expect(access(path.join(app, "backend", ".brixa-setup"))).rejects.toMatchObject({
        code: "ENOENT",
      });
      expect(run(app, env).status).toBe(0);
    } finally {
      child.kill("SIGTERM");
      await exited;
      const descendant = Number(await readFile(heartbeat + ".pid", "utf8").catch(() => ""));
      stopFixtureProcess(descendant);
    }
  },
);

it("resuelve la sugerencia TLS con semántica nativa simulada de cada plataforma", () => {
  const module = new URL("../templates/setup/setup-docker.mjs", import.meta.url).href;
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import assert from "node:assert/strict";
    import { suggestTlsDirectory as suggest } from ${JSON.stringify(module)};
    assert.equal(suggest("/work/Olá", "linux", { XDG_DATA_HOME: "/data local" }, "/home/test"),
      "/data local/brixa/certs/Olá");
    assert.equal(suggest("/work/demo", "linux", { XDG_DATA_HOME: "relative" }, "/home/test"),
      "/home/test/.local/share/brixa/certs/demo");
    assert.equal(suggest("/work/demo", "linux", { XDG_DATA_HOME: "/work/demo/data" }, "/home/test"),
      "/home/test/.local/share/brixa/certs/demo");
    assert.equal(suggest("/work/demo", "darwin", {}, "/Users/test"),
      "/Users/test/Library/Application Support/Brixa/certs/demo");
    assert.equal(suggest("D:/work/CON", "win32", { LOCALAPPDATA: "C:/Data local" }, ""),
      "C:\\\\Data local\\\\Brixa\\\\certs\\\\proyecto-CON");
    assert.equal(suggest("D:/work/demo", "win32", { LOCALAPPDATA: "C:relative" }, "C:/Users/test"),
      undefined);
    assert.equal(suggest("D:/work/demo", "win32", {}, "C:/Users/test"), undefined);
  `,
    ],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
});

it("rechaza redes divergentes y solapamientos con diagnósticos sin secretos", async () => {
  const module = new URL("../templates/setup/setup-docker.mjs", import.meta.url).href;
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import assert from "node:assert/strict";
    import { createHash } from "node:crypto";
    import { checkDockerNetwork, dockerUpHint } from ${JSON.stringify(module)};
    const network = { name: "app_default", driver: "bridge",
      ipam: { config: [{ subnet: "172.30.242.0/28", ip_range: "172.30.242.8/29" }] } };
    const matching = {
      name: "app_default", scope: "local", driver: "bridge", project: "app", key: "default",
      hash: createHash("sha256").update(JSON.stringify(network)).digest("hex"),
      ipam: [{ Subnet: "172.30.242.0/28", IPRange: "172.30.242.8/29" }],
    };
    const check = (fixture, hasContainers = true) => checkDockerNetwork(network, "app", hasContainers,
      async (_, [command, operation]) => {
        assert.equal(command, "network");
        if (operation === "ls") return fixture.map((_, i) => i.toString()).join("\\n");
        assert.equal(operation, "inspect");
        return fixture.map(JSON.stringify).join("\\n");
      }, (message) => { throw new Error(message); });
    await check([matching]);
    await assert.rejects(check([{ ...matching, hash: "outdated" }]), /difiere/);
    await assert.rejects(check([{ ...matching,
      ipam: [{ Subnet: "172.30.242.0/28", IPRange: "172.30.242.4/30" }] }]), /difiere/);
    await assert.rejects(check([{ name: "otra_red", scope: "local",
      ipam: [{ Subnet: "172.30.242.0/24" }] }], false), /172\\.30\\.242\\.0\\/28.*otra_red/);
    const suggest = (pools) => checkDockerNetwork({
      ...network, ipam: { config: [{ subnet: "172.30.240.0/28", ip_range: "172.30.240.8/29" }] },
    }, "app", false, async (_, [, operation]) => operation === "ls" ? "test" :
      JSON.stringify({ name: "ajena", scope: "local", ipam: pools.map(Subnet => ({ Subnet })) }),
    (message) => { throw new Error(message); }, true);
    assert.equal(await suggest(["172.30.239.0/24"]), undefined);
    assert.deepEqual((await suggest(["172.30.240.8/30"])).suggestion, {
      TLS_SUBNET: "172.30.240.16/28", TLS_DYNAMIC_RANGE: "172.30.240.24/29", TLS_NGINX_IP: "172.30.240.18",
    });
    assert.equal((await suggest(["172.30.240.0/24"])).suggestion.TLS_SUBNET, "172.30.241.0/28");
    assert.equal((await suggest(["172.30.240.0/23"])).suggestion, undefined);
    const diagnostic = dockerUpHint("Pool overlaps; postgresql://user:SECRET@postgres/app");
    assert.match(diagnostic, /conflicto/);
    assert.doesNotMatch(diagnostic, /SECRET|postgresql:/);
  `,
    ],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
});

it.runIf(linux)(
  "indica cómo generar las primeras migraciones Docker antes de reanudar",
  async () => {
    const { root, app } = await project({
      modality: "fullstack",
      language: "js",
      database: "sqlite",
      docker: true,
    });
    await writeFile(
      path.join(root, "docker"),
      `#!/bin/sh
case "$*" in
  "--version"|"compose version --short"|"info --format {{.ServerVersion}}"|ps*) exit 0;;
  context*) printf 'unix:///var/run/docker.sock';;
  compose*config*) printf '{"name":"app"}';;
  *) exit 1;;
esac
`,
      { mode: 0o700 },
    );
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: root + path.delimiter + process.env.PATH,
    };
    delete env.DOCKER_HOST;
    delete env.DOCKER_CONTEXT;
    const result = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'for (const stream of [process.stdin, process.stdout]) Object.defineProperty(stream, "isTTY", { value: true }); await import("./scripts/setup.mjs");',
      ],
      { cwd: app, env, encoding: "utf8", timeout: 10_000 },
    );
    if (result.error) throw result.error;
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(
      /backend\/src\/db\/schema\.js[\s\S]+\$ cd backend[\s\S]+\$ npm install[\s\S]+\$ npm run db:generate[\s\S]+\$ cd \.\.[\s\S]+\$ npm run setup/,
    );
    expect(result.stdout).not.toContain("up -d");
  },
);

it.each([80, 26])("conserva la lectura de filas de estado a %i columnas sin color", (width) => {
  const module = new URL("../templates/setup/setup-terminal.mjs", import.meta.url).href;
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    process.stdout.columns = ${width};
    const { terminalView } = await import(${JSON.stringify(module)});
    terminalView.success("Migraciones", "Completadas");
    terminalView.info("Descripción extensa que no cabe en la columna", "Verificado");
    `,
    ],
    { env: { ...process.env, NO_COLOR: "1", LANG: "C" }, encoding: "utf8" },
  );
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  const lines = result.stdout.trimEnd().split(/\r?\n/);
  expect(lines.at(-2)).toContain("Descripción extensa que no cabe en la columna");
  expect(lines.at(-1)?.trim()).toBe("Verificado");
  expect(result.stdout).not.toContain("\x1b");
  if (width === 80)
    expect(lines.at(-1)?.indexOf("Verificado")).toBe(lines[0]?.indexOf("Completadas"));
  else expect(lines[1]?.trim()).toBe("Completadas");
});

it("muestra el resultado HTTPS sin cambiar la CA ni el criterio de salud", () => {
  const module = new URL("../templates/setup/setup-docker.mjs", import.meta.url).href;
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import assert from "node:assert/strict";
    import { EventEmitter } from "node:events";
    import https from "node:https";
    import { syncBuiltinESMExports } from "node:module";
    let statusCode = 200;
    https.get = (url, options, onResponse) => {
      assert.equal(url.href, "https://localhost:8443/api/health");
      assert.deepEqual(options, { ca: "ca-configurada", family: 4, timeout: 5000 });
      queueMicrotask(() => onResponse({ statusCode, resume() {} }));
      return new EventEmitter();
    };
    syncBuiltinESMExports();
    const { checkHttps } = await import(${JSON.stringify(module)});
    const check = () => checkHttps("https://localhost:8443", async () => "ca-configurada",
      (message) => { throw new Error(message); }, false);
    await check();
    statusCode = 503;
    await assert.rejects(check(), /no respondió por HTTPS con la CA configurada/);
    `,
    ],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toMatch(/\/api\/health por HTTPS\s+Verificado/);
  expect(result.stderr).toContain("/api/health por HTTPS · Falló la comprobación");
});
