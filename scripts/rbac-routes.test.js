import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { generate } from "../src/generator/generate.ts";

// Inventario de registros Express de la composición generada, sin depender de OpenAPI.
const roleOperations = new Map([
  ["GET /rbac/me/permissions", "queries.myPermissions"],
  ["GET /rbac/users", "queries.listUsers"],
  ["GET /rbac/users/:userId", "queries.getUser"],
  ["GET /rbac/permissions", "queries.listPermissions"],
  ["GET /rbac/roles", "queries.listRoles"],
  ["POST /rbac/roles", "roles.createRole"],
  ["GET /rbac/roles/:roleId", "queries.getRole"],
  ["PATCH /rbac/roles/:roleId", "roles.renameRole"],
  ["DELETE /rbac/roles/:roleId", "roles.deleteRole"],
  ["PUT /rbac/roles/:roleId/permissions/:permissionId", "roles.grantPermission"],
  ["DELETE /rbac/roles/:roleId/permissions/:permissionId", "roles.revokePermission"],
  ["GET /rbac/users/:userId/roles", "queries.userRoles"],
  ["PUT /rbac/users/:userId/roles/:roleId", "roles.assignRole"],
  ["DELETE /rbac/users/:userId/roles/:roleId", "roles.revokeRole"],
  ["GET /rbac/roles/:roleId/delegation", "queries.delegation"],
  ["PUT /rbac/roles/:roleId/delegation/:targetRoleId", "roles.createScope"],
  ["DELETE /rbac/roles/:roleId/delegation/:targetRoleId", "roles.deleteScope"],
  [
    "PUT /rbac/roles/:roleId/delegation/:targetRoleId/permissions/:permissionId",
    "roles.grantScopePermission",
  ],
  [
    "DELETE /rbac/roles/:roleId/delegation/:targetRoleId/permissions/:permissionId",
    "roles.revokeScopePermission",
  ],
]);
const publicRoutes = [
  "GET /health",
  "POST /auth/login",
  "POST /auth/recovery/validate",
  "POST /auth/recovery/complete",
  "POST /auth/activate",
  "POST /auth/activate/validate",
];
const personal = [
  "GET /auth/session",
  "GET /auth/recovery/status",
  "POST /auth/session/renew",
  "POST /auth/logout",
  "POST /auth/password",
];
// La autorización de estas rutas se revalida dentro de la escritura.
const managed = new Map([
  ["POST /auth/recovery/issue", "issue"],
  ["POST /auth/users/disable", "disableUser"],
  ["POST /auth/users/reactivate", "reactivateUser"],
  ["POST /auth/register", "registerAccount"],
  ["POST /auth/activation/regenerate", "regenerateActivationToken"],
  ["POST /auth/activation/revoke", "revokeActivationToken"],
]);

for (const language of ["ts", "js"]) {
  const title = `clasifica rutas y comprueba controles Auth y Swagger con RBAC (${language})`;
  // Las tres generaciones y el análisis del AST de TS superan 5 s bajo contención.
  const testOptions = language === "ts" ? { timeout: 10_000 } : {};
  it(title, testOptions, async () => {
    const dir = await mkdtemp(join(tmpdir(), "brixa-routes-"));
    try {
      const outputDir = join(dir, "app");
      const options = {
        modality: "backend",
        database: "sqlite",
        language,
        auth: true,
        authTransport: "cookie",
        apiDocs: true,
      };
      const ordinary = join(dir, "ordinary");
      expect(await generate({ ...options, outputDir: ordinary })).toEqual({ ok: true });
      expect(
        (await readdir(ordinary, { recursive: true })).filter((file) =>
          /rbac|require-permission|permission-http|account-status-http/.test(file),
        ),
      ).toEqual([]);
      expect(await generate({ rbac: true, ...options, outputDir })).toEqual({ ok: true });
      const manifest = async (dir) => JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
      const generated = await manifest(outputDir);
      const legacyManifest = await manifest(ordinary);
      expect(generated.dependencies).toEqual(legacyManifest.dependencies);
      expect(generated.devDependencies).toEqual(legacyManifest.devDependencies);
      const setup = async (dir) =>
        JSON.parse(await readFile(join(dir, "scripts/setup.config.json"), "utf8"));
      expect(await setup(ordinary)).not.toHaveProperty("rbac");
      expect(await setup(outputDir)).toMatchObject({
        rbac: true,
        docsAccess: expect.stringContaining("swagger.read"),
      });
      const withoutDocs = join(dir, "without-docs");
      expect(
        await generate({ rbac: true, ...options, apiDocs: false, outputDir: withoutDocs }),
      ).toEqual({ ok: true });
      const absent = await readdir(withoutDocs, { recursive: true });
      expect(
        absent.filter(
          (file) => file.startsWith("src/docs/") || file.startsWith("tests/docs.test."),
        ),
      ).toEqual([]);
      for (const name of ["app", "auth/http-runtime", "rbac/catalog"])
        expect(await readFile(join(withoutDocs, "src", name + "." + language), "utf8")).not.toMatch(
          /swagger|setupApiDocs/i,
        );
      const src = join(outputDir, "src");
      const routes = [];
      const docs = [];
      for (const file of await readdir(src, { recursive: true })) {
        if (!file.endsWith("." + language)) continue;
        const code = await readFile(join(src, file), "utf8");
        const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest);
        const status = file === join("auth", "account-status-http." + language);
        const rbac = file === join("rbac", "http." + language);
        const auth = status || file === join("auth", "http." + language);
        function visit(node) {
          ts.forEachChild(node, visit);
          if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
          const receiver = node.expression.expression.getText(source);
          const method = node.expression.name.text;
          if (
            !["app", "router", "authRoutes"].includes(receiver) ||
            !/^(get|post|put|delete|patch|options|head|all|route|use)$/.test(method)
          )
            return;
          const [path, handler] = node.arguments;
          if (method === "use" && !ts.isStringLiteralLike(path)) return;
          expect(ts.isStringLiteralLike(path), file).toBe(true);
          const key =
            method.toUpperCase() + " " + (auth ? "/auth" : rbac ? "/rbac" : "") + path.text;
          if (path.text === "/docs") {
            docs.push([key, ts.isArrowFunction(handler) ? "redirect" : handler.getText(source)]);
            return;
          }
          routes.push(key);
          if (key === "USE /auth") expect(handler.getText(source)).toBe("authRoutes");
          const registration = node.getText(source);
          if (key === "USE /rbac") expect(handler.getText(source)).toBe("rbacRoutes");
          if (rbac) {
            const wrapper = node.arguments[2];
            expect(wrapper.expression.getText(source)).toBe("operation");
            const calls = [];
            function inspectCall(child) {
              if (
                ts.isCallExpression(child) &&
                child.expression.getText(source) === roleOperations.get(key)
              )
                calls.push(child.arguments[0].getText(source));
              ts.forEachChild(child, inspectCall);
            }
            inspectCall(wrapper);
            expect(calls).toEqual(["actor"]);
            expect(code).toMatch(/router\.use\([\s\S]*?authenticate,?\s*\)/);
          }
          if (status) {
            expect(managed.has(key)).toBe(true);
            expect(registration).toContain("transition(accounts." + managed.get(key) + ")");
            expect(code).toContain("await authenticated(req, res)");
            expect(code).toContain("if (!session) return;");
            expect(code).toContain("await operation(actor, session.token,");
            return;
          }
          if (personal.includes(key) || managed.has(key)) {
            expect(registration).toContain(
              key === "POST /auth/session/renew"
                ? "await authenticated(req, res, true)"
                : "await authenticated(req, res)",
            );
            expect(registration).toMatch(/if \(!session\) return;|if \(session\) res\.json/);
          }
          if (key === "POST /auth/recovery/issue") {
            expect(registration).toMatch(/recovery\.issue\(\s*session\.userId,\s*session\.token,/);
            expect(registration).toContain("if (!result) return res.sendStatus(403)");
          } else if (managed.has(key))
            expect(registration).toContain("activation.managed." + managed.get(key) + "(");
        }
        visit(source);
      }
      expect(roleOperations.size).toBe(19);
      expect(routes.sort()).toEqual(
        [
          ...publicRoutes,
          ...personal,
          ...managed.keys(),
          ...roleOperations.keys(),
          "USE /rbac",
          "USE /auth",
        ].sort(),
      );
      const inventory = async (dir) => {
        const { paths } = JSON.parse(await readFile(join(dir, "src/docs/openapi.json"), "utf8"));
        if (dir === outputDir) {
          const directory = paths["/rbac/users"].get;
          expect(directory.parameters).toContainEqual(
            expect.objectContaining({
              name: "include",
              schema: { type: "string", enum: ["roles"] },
            }),
          );
          expect(
            directory.responses[200].content["application/json"].schema.properties.items.items
              .properties.roles.type,
          ).toBe("array");
        }
        return Object.entries(paths)
          .filter(([path]) => path.startsWith("/rbac"))
          .flatMap(([path, methods]) =>
            Object.keys(methods).map(
              (method) => method.toUpperCase() + " " + path.replace(/\{(\w+)\}/g, ":$1"),
            ),
          )
          .sort();
      };
      expect(await inventory(outputDir)).toEqual([...roleOperations.keys()].sort());
      expect(await inventory(ordinary)).toEqual([]);
      const read = (name) => readFile(join(src, name + "." + language), "utf8");
      expect(await read("auth/http")).toContain("sessionToken: session.token");
      expect(await read("auth/http")).toContain(
        "mountAccountStatus(app, services.accounts, json, authenticated)",
      );
      expect(await read("auth/http-runtime")).toContain(
        "accounts: createRoleService(writer, denials, env)",
      );
      expect(await read("auth/managed-activation")).toContain("activationAuthority.authorize(");
      const policy = await read("auth/activation-authority");
      expect(policy).toContain("administrativeGrants(");
      expect(policy).not.toContain("hasActivationAuthority");
      for (const id of ["users.register", "activation.regenerate", "activation.revoke"])
        expect(policy).toContain('"' + id + '"');
      const legacy = await readFile(
        join(ordinary, "src/auth/activation-authority." + language),
        "utf8",
      );
      expect(await readFile(join(ordinary, "src/auth/http." + language), "utf8")).not.toMatch(
        /users\/(disable|reactivate)/,
      );
      expect(legacy).toContain("hasActivationAuthority(tx, actor.userId)");

      expect(await read("app")).toContain("setupApiDocs(app, protectApiDocs)");
      const runtime = await read("auth/http-runtime");
      expect(runtime).toContain("authenticate: requireAuth()");
      expect(runtime).toContain("createRoleQueries(database, writer, denials)");
      expect(runtime).toContain(
        'businessAuth.docsGuard = express\n    .Router()\n    .use(requireAuth(), requirePermission(database, "swagger.read"))',
      );
      expect(runtime).not.toContain("isInitialAdministrator");
      expect(await readFile(join(ordinary, "src/auth/http-runtime." + language), "utf8")).toContain(
        "await isInitialAdministrator(database, userId)",
      );
      expect(docs).toEqual([
        ["USE /docs", "guard"],
        ["USE /docs", "swaggerCsp"],
        ["GET /docs", "redirect"],
        ["USE /docs", "swaggerUi.serve"],
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
