import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { generate } from "../src/generator/generate.ts";
import { startSqliteUi } from "./fixtures/auth-https/ui-deployment.js";
import { runStep } from "./verify-auth.js";
import { browser, certificates, secret, spawnTlsBrowser } from "./verify-auth-https.js";
import { stopProcess } from "./verify-generated.js";

await using cleanup = new globalThis.AsyncDisposableStack();
const workspace = await mkdtemp(path.join(tmpdir(), "brixa-pwa-"));
cleanup.defer(() => rm(workspace, { recursive: true, force: true, maxRetries: 5 }));
const project = path.join(workspace, "privateapp");
const frontend = path.join(project, "frontend");
const result = await generate({
  modality: "fullstack",
  language: "js",
  database: "sqlite",
  auth: true,
  authAppMode: "private",
  pwa: true,
  outputDir: project,
});
assert(result.ok);
const npm = (...args) => runStep(args.join(" "), "npm", args, frontend, { timeoutMs: 180000 });
await npm("install", "--no-audit", "--no-fund", "--prefer-offline");
await npm("run", "lint");
await npm("run", "build");
const fixture = await certificates(workspace);
const csp = (
  await readFile(
    path.join(import.meta.dirname, "../src/templates/docker/fullstack/frontend/nginx.conf"),
    "utf8",
  )
).match(/Content-Security-Policy "([^"]+)"/)[1];
const admin = { email: "admin@example.test", password: secret() };
let offline = false;
const origin = await startSqliteUi({
  project,
  workspace,
  tls: fixture.tls,
  csp,
  admin,
  cleanup,
  offline: () => offline,
});
const chrome = spawnTlsBrowser(fixture);
cleanup.defer(() => stopProcess(chrome));
const { send, evaluate, open } = await browser(chrome);
await send("Page.enable");
async function until(expression) {
  for (let i = 0; i < 80; i++) {
    if (await evaluate(expression)) return;
    await delay(100);
  }
  throw new Error("Timeout: " + expression);
}
const login = 'main input[autocomplete="username"]';
await open(origin, login);
await until("navigator.serviceWorker.getRegistration().then(r=>r?.active?.state==='activated')");
const manifest = await send("Page.getAppManifest");
assert.deepEqual(manifest.errors, []);
assert.equal(JSON.parse(manifest.data).display, "standalone");
assert.deepEqual((await send("Page.getInstallabilityErrors")).installabilityErrors, []);
const names = () => evaluate("caches.keys()");
const [initial] = await names();
async function checkCache() {
  assert.deepEqual(await names(), [initial]);
  const urls = await evaluate(
    `caches.open(${JSON.stringify(initial)}).then(c=>c.keys()).then(keys=>keys.map(k=>k.url).sort())`,
  );
  assert.deepEqual(
    urls,
    ["css", "html", "js"].map(
      (ext) => origin + "/offline/" + initial.slice(-64) + "/offline." + ext,
    ),
  );
}
const status = () => evaluate("fetch('/api/auth/session').then(r=>r.status)");
async function signIn() {
  await evaluate(
    `{const form=document.querySelector('main form'); form.elements.email.value=${JSON.stringify(admin.email)};form.elements.password.value=${JSON.stringify(admin.password)};form.requestSubmit()}`,
  );
  await until("location.pathname==='/app' && !!document.querySelector('main button')");
  assert.equal(await status(), 200);
  await checkCache();
}
async function disconnect() {
  offline = true;
  await open(origin + "/app", "body > main button");
  assert.equal(await evaluate("document.querySelector('h1').textContent"), "You're offline");
  assert.equal(await evaluate("document.body.innerText.includes('admin@example.test')"), false);
  await checkCache();
  offline = false;
  await evaluate("document.querySelector('button').click()");
}
const atLogin = "!!document.querySelector('main input[autocomplete=username]')";
await open(origin + "/app", login);
await until("!!navigator.serviceWorker.controller");
await signIn();
await disconnect();
await until("!!document.querySelector('#root main button')");
assert.equal(await status(), 200);
await evaluate("document.querySelector('main button').click()");
await until(atLogin);
assert.equal(await status(), 401);
await disconnect();
await until(atLogin);
const db = new DatabaseSync(path.join(workspace, "auth.db"));
cleanup.defer(() => db.close());
for (const column of ["idle_expires_at", "revoked_at"]) {
  await signIn();
  db.prepare(`UPDATE sessions SET ${column} = ? WHERE revoked_at IS NULL`).run(Date.now() - 1000);
  await disconnect();
  await until(atLogin);
  assert.equal(await status(), 401);
}
console.log("PASS HTTPS, instalación técnica, sesión, logout, caducidad y revocación");
const other = initial.replace(":privateapp-frontend:", ":other:");
assert.notEqual(other, initial);
await evaluate(`caches.open(${JSON.stringify(other)}).then(()=>true)`);
await appendFile(path.join(frontend, "offline.css"), "\nbody { --version: 2 }\n");
await npm("run", "build");
await evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update()).then(()=>true)");
await until("navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)");
assert.equal((await names()).length, 3);
await send("Page.navigate", { url: "about:blank" });
await delay(500);
await open(origin, login);
await until("caches.keys().then(keys=>keys.length===2)");
const remaining = await names();
assert(remaining.includes(other) && !remaining.includes(initial));
offline = true;
await open(origin + "/app", "body > main button");
await until("getComputedStyle(document.body).getPropertyValue('--version').trim()==='2'");
console.log("PASS actualización diferida y limpieza selectiva");
