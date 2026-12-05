#!/usr/bin/env bash
# Ejecutar desde la raíz del repositorio después de npm run build.
set -euo pipefail
umask 077

if [[ ${1:-} == --prepare ]]; then
  # VHS llama a este bloque en oculto. Solo escribe en el temporal de esta toma.
  : "${BRIXA_DEMO_DIR:?Ejecuta docs/record-setup-docker.sh}" "${BRIXA_DEMO_PROJECT:?}"
  tls="$BRIXA_DEMO_DIR/tls"
  mkdir -- "$tls"
  openssl req -x509 -newkey rsa:2048 -noenc -sha256 -days 2 -subj '/CN=Brixa Demo CA' \
    -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -keyout "$tls/ca.key" -out "$tls/ca.pem" 2>"$tls/openssl.log"
  openssl req -new -newkey rsa:2048 -noenc -subj '/CN=localhost' \
    -keyout "$tls/tls.key" -out "$tls/tls.csr" 2>>"$tls/openssl.log"
  openssl x509 -req -sha256 -days 1 -in "$tls/tls.csr" -CA "$tls/ca.pem" -CAkey "$tls/ca.key" \
    -CAcreateserial -out "$tls/tls.crt" -extfile <(printf '%s\n' \
      'subjectAltName=DNS:localhost' 'extendedKeyUsage=serverAuth' 'keyUsage=digitalSignature,keyEncipherment')
  rm -- "$tls/ca.key" "$tls/tls.csr" "$tls/ca.srl" "$tls/openssl.log"
  chmod 644 "$tls/tls.crt"
  chmod 400 "$tls/tls.key"
  # UID efectivo de nginx-unprivileged en un daemon local sin remapeo.
  setfacl -m u:101:r -- "$tls/tls.key"
  openssl verify -purpose sslserver -CAfile "$tls/ca.pem" -verify_hostname localhost "$tls/tls.crt"

  node --input-type=module <<'JS'
import { randomBytes } from "node:crypto";
import { chmod, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { generate } from "./dist/generator/generate.js";

const workspace = process.env.BRIXA_DEMO_DIR;
const outputDir = path.join(workspace, "my-app");
const result = await generate({
  modality: "fullstack", language: "ts", database: "postgres",
  auth: true, authAppMode: "private", docker: true, apiDocs: true, i18n: true, outputDir,
});
if (!result.ok) throw new Error("Falló la generación del proyecto: " + JSON.stringify(result.error));

// Compose obtiene un nombre exclusivo del manifiesto, sin cambiar el nombre de my-app.
const compose = path.join(outputDir, "compose.yaml");
await writeFile(compose, "name: " + process.env.BRIXA_DEMO_PROJECT + "\n" + await readFile(compose, "utf8"));
await chmod(path.join(outputDir, "frontend", "nginx.tls.conf"), 0o644);
const tls = name => JSON.stringify(path.join(workspace, "tls", name));
const env = (await readFile(path.join(outputDir, ".env.example"), "utf8"))
  .replace(/^(DATABASE_URL|POSTGRES_PASSWORD|MIGRATION_DATABASE_URL)=.*$/gm, "$1=")
  .replace(/^TLS_CERT_PATH=$/m, () => "TLS_CERT_PATH=" + tls("tls.crt"))
  .replace(/^TLS_KEY_PATH=$/m, () => "TLS_KEY_PATH=" + tls("tls.key"))
  .replace(/^TLS_CA_PATH=$/m, () => "TLS_CA_PATH=" + tls("ca.pem"))
  .replace(/^LOGIN_ABUSE_HMAC_KEY=$/m, () => "LOGIN_ABUSE_HMAC_KEY=" + randomBytes(32).toString("hex"))
  .replace(/^ENABLE_API_DOCS=false$/m, "ENABLE_API_DOCS=true");
await writeFile(path.join(outputDir, ".env"), env, { mode: 0o600, flag: "wx" });
JS
  exit
fi

if [[ $(uname -s) != Linux || $EUID == 0 || $EUID == 101 || -n ${DOCKER_HOST:-}${DOCKER_CONTEXT:-} ]]; then
  echo 'Usa Linux con un usuario normal distinto del UID 101 y un contexto Docker local.' >&2
  exit 1
fi
for command in node npm vhs docker openssl setfacl getfacl ip curl; do
  command -v "$command" >/dev/null || { echo "Falta $command." >&2; exit 1; }
done
[[ $(docker context inspect --format '{{.Endpoints.docker.Host}}') == unix:///* ]] ||
  { echo 'El contexto Docker debe usar un socket Unix local.' >&2; exit 1; }
security=$(docker info --format '{{json .SecurityOptions}}')
[[ $security != *rootless* && $security != *userns* ]] ||
  { echo 'Esta grabación requiere Docker local sin rootless ni userns-remap.' >&2; exit 1; }

BRIXA_DEMO_DIR=$(mktemp -d "${TMPDIR:-/tmp}/brixa-docker.XXXXXXXX")
BRIXA_DEMO_DIR=$(cd -- "$BRIXA_DEMO_DIR" && pwd -P)
BRIXA_DEMO_PROJECT="brixa-demo-${BRIXA_DEMO_DIR##*.}"
BRIXA_DEMO_PROJECT=${BRIXA_DEMO_PROJECT,,}
export BRIXA_DEMO_DIR BRIXA_DEMO_PROJECT
owned="label=com.docker.compose.project=$BRIXA_DEMO_PROJECT"
job_hash=$(printf '%s' "$BRIXA_DEMO_DIR/my-app" | sha256sum)
jobs="label=io.brixa.setup.job-project=${job_hash%% *}"
armed=false
vhs_pid=
cleanup() {
  local status=$? failed=0 ids tag
  trap - EXIT
  trap '' INT TERM HUP
  if [[ -n $vhs_pid ]]; then
    kill -TERM "$vhs_pid" 2>/dev/null || true
    wait "$vhs_pid" 2>/dev/null || true
  fi
  if $armed; then
    for filter in "$owned" "$jobs" "ancestor=$BRIXA_DEMO_PROJECT-frontend:latest"; do
      # Compose, trabajos puntuales y sonda de Nginx, que usa la imagen exclusiva.
      ids=$(docker ps -aq --filter "$filter") || failed=1
      if [[ -n $ids ]]; then
        xargs -r docker rm -f <<<"$ids" || failed=1
      fi
    done
    ids=$(docker network ls -q --filter "$owned") || failed=1
    if [[ -n $ids ]]; then xargs -r docker network rm <<<"$ids" || failed=1; fi
    ids=$(docker volume ls -q --filter "$owned") || failed=1
    if [[ -n $ids ]]; then xargs -r docker volume rm <<<"$ids" || failed=1; fi
    for tag in "$BRIXA_DEMO_PROJECT-backend:latest" "$BRIXA_DEMO_PROJECT-frontend:latest"; do
      ids=$(docker image ls -q --filter "reference=$tag") || failed=1
      if [[ -n $ids ]]; then docker image rm "$tag" || failed=1; fi
    done
  fi
  if (( failed )); then
    echo "Limpieza Docker incompleta. Proyecto: $BRIXA_DEMO_PROJECT. Temporal privado: $BRIXA_DEMO_DIR" >&2
    exit 1
  fi
  rm -rf -- "$BRIXA_DEMO_DIR"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
[[ $BRIXA_DEMO_DIR != *[$'\n\r,:"\\']* ]] ||
  { echo 'TMPDIR contiene caracteres incompatibles con los montajes TLS.' >&2; exit 1; }

# Comprobar publicaciones Docker, el puerto de loopback y el alcance de la red.
published=$(docker ps --format '{{.Ports}}')
[[ $published != *':8443->'* ]] ||
  { echo 'Docker ya publica el puerto 8443.' >&2; exit 1; }
ip -j -4 route show table all > "$BRIXA_DEMO_DIR/routes.json"
networks=$(docker network ls -q)
xargs -r docker network inspect <<<"$networks" > "$BRIXA_DEMO_DIR/networks.json"
node --input-type=module <<'JS'
import { readFileSync } from "node:fs";
import { BlockList, createServer, isIPv4 } from "node:net";
const dir = process.env.BRIXA_DEMO_DIR;
const read = name => JSON.parse(readFileSync(dir + "/" + name, "utf8") || "[]");
const subnet = new BlockList();
subnet.addSubnet("172.30.240.0", 28, "ipv4");
const ranges = [
  ...read("routes.json").map(route => route.dst),
  ...read("networks.json").flatMap(network => (network.IPAM?.Config ?? []).map(pool => pool.Subnet)),
];
for (const range of ranges) {
  const [address, prefix = "32"] = (range ?? "").split("/");
  if (!isIPv4(address)) continue;
  const existing = new BlockList();
  existing.addSubnet(address, Number(prefix), "ipv4");
  if (subnet.check(address, "ipv4") || existing.check("172.30.240.0", "ipv4"))
    throw new Error("La subred de la demo 172.30.240.0/28 se solapa con " + range);
}
await new Promise((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(8443, "127.0.0.1", () => server.close(resolve));
});
JS
existing=$(docker ps -aq --filter "$owned"; docker ps -aq --filter "$jobs"
  docker network ls -q --filter "$owned"; docker volume ls -q --filter "$owned"
  docker image ls -q --filter "reference=$BRIXA_DEMO_PROJECT-*")
[[ -z $existing ]] || { echo "El nombre reservado ya tiene recursos: $BRIXA_DEMO_PROJECT." >&2; exit 1; }
armed=true

VHS_PUBLISH=false vhs docs/setup-docker.tape -o "$BRIXA_DEMO_DIR/setup-docker.gif" &
vhs_pid=$!
wait "$vhs_pid"
vhs_pid=
curl --fail --silent --show-error --max-time 5 --noproxy '*' \
  --resolve localhost:8443:127.0.0.1 --cacert "$BRIXA_DEMO_DIR/tls/ca.pem" \
  https://localhost:8443/api/health >/dev/null
cp -- "$BRIXA_DEMO_DIR/setup-docker.gif" docs/assets/setup-docker.gif
