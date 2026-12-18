import { checkManagedHttp } from "./auth-administration-contract.js";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { and, eq } from "drizzle-orm";
import express from "express";
import { expect, vi } from "vitest";
import { bootstrapInitialAdministrator } from "../src/auth/bootstrap.js";
import { hashPassword } from "../src/auth/password-crypto.js";
import { createSessionService, insertSession } from "../src/auth/sessions.js";
import type { ActivationDatabase } from "../src/db/activation-write.js";
import type { AuthDatabase } from "../src/db/session-write.js";
import { users } from "../src/db/schema.js";
import { permissions, rolePermissions } from "../src/db/rbac-schema.js";
import { errorHandler } from "../src/errors.js";
import { synchronizeCatalog } from "../src/rbac/authority.js";
import { requirePermission } from "../src/rbac/require-permission.js";
import { checkCatalog } from "../src/rbac/state.js";

export async function checkPermissionHttp(
  owner: AuthDatabase,
  db: AuthDatabase,
  writer: ActivationDatabase,
  unavailable: AuthDatabase,
) {
  await synchronizeCatalog(owner);
  await bootstrapInitialAdministrator(owner, {
    email: "principal@example.test",
    password: randomUUID(),
  });
  const root = await checkCatalog(owner);
  if (!root) throw new Error("Falta principal");
  const sessions = createSessionService(db);
  expect(await sessions.createSession(randomUUID())).toBeNull();
  const principal = [
    { userId: root.userId, requestId: randomUUID() },
    await sessions.createSession(root.userId),
  ] as const;
  const id = "roles.read";
  for (const invalid of [
    "",
    "roles.*",
    "roles.Read",
    "roles.read ",
    "unknown.read",
    "roles.read.extra",
  ])
    expect(() => requirePermission(db, invalid)).toThrow("no declarado");

  for (const mode of ["cookie", "bearer"] as const) {
    const docs = existsSync("src/docs/openapi.json");
    const app = express();
    const origin = "https://app.example.test";
    const env = {
      AUTH_PUBLIC_ORIGIN: origin,
      ACTIVATION_PAGE_URL: origin + "/activate",
      AUTH_TRUSTED_PROXIES: "127.0.0.1",
      LOGIN_ABUSE_HMAC_KEY: randomBytes(32).toString("hex"),
    };
    if (docs) {
      vi.resetModules();
      vi.stubEnv("ENABLE_API_DOCS", "false");
      app.use("/disabled", (await import("../src/app.js")).app);
      vi.resetModules();
      vi.stubEnv("ENABLE_API_DOCS", "true");
      const failed = await import("../src/auth/http-runtime.js");
      await failed.initializeAuthHttp(mode, "proof", unavailable, writer, env);
      app.use("/failed", (await import("../src/app.js")).app);
    }
    vi.resetModules();
    const { initializeAuthHttp, requireAuth, authRoutes } =
      await import("../src/auth/http-runtime.js");
    const { createAdminDenialBudget } = await import("../src/auth/admin-denial-budget.js");
    const { createRoleService } = await import("../src/rbac/administration.js");
    const budget = createAdminDenialBudget({ AUTH_ADMIN_DENIAL_LIMIT: "12" });
    const roles = createRoleService(writer, budget);
    await initializeAuthHttp(mode, "proof", db, writer, env, budget);
    const userId = randomUUID();
    const email = mode + "@example.test";
    const password = randomUUID();
    await owner.insert(users).values({
      id: userId,
      canonicalIdentifier: email,
      passwordHash: await hashPassword(password),
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const role = await roles.createRole(...principal, mode);
    const second = await roles.createRole(...principal, mode + "-second");
    await roles.assignRole(...principal, userId, role.id);
    await roles.assignRole(...principal, userId, second.id);
    await roles.grantPermission(...principal, second.id, "permissions.read");

    app.use("/auth", authRoutes);
    app.use(express.json());
    let calls = 0;
    const handler: express.RequestHandler = (req, res) => {
      calls++;
      res.json(req.auth);
    };
    app.all("/check", requireAuth(), requirePermission(db, id), handler);
    app.get(
      "/closed",
      requireAuth(),
      (_req, res, next) => {
        res.set("X-Request-Id", "trusted");
        next();
      },
      requirePermission(unavailable, id),
      handler,
    );
    app.get("/reserved", requireAuth(), requirePermission(db, "roles.create"), handler);
    app.get("/missing", requirePermission(db, id), handler);
    app.use(errorHandler);
    if (docs) app.use((await import("../src/app.js")).app);
    const server = app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
      const proxy = { "X-Forwarded-Proto": "https" };
      const csrf = { Origin: origin, "X-Requested-With": "XMLHttpRequest" };
      function headers(token: string | null): Record<string, string> {
        return mode === "cookie"
          ? { Cookie: "__Host-proof=" + token }
          : { Authorization: "Bearer " + token };
      }
      const login = async (): Promise<Record<string, string>> => {
        const response = await fetch(base + "/auth/login", {
          method: "POST",
          headers: { ...proxy, ...csrf, "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
        expect(response.status).toBe(mode === "cookie" ? 204 : 200);
        if (mode === "cookie") return { Cookie: response.headers.get("set-cookie")!.split(";")[0] };
        return headers(((await response.json()) as { token: string }).token);
      };
      const send = async (
        status: number,
        proof: Record<string, string> = {},
        path = "/check",
        method = "GET",
        expected = userId,
      ) => {
        const before = calls;
        const response = await fetch(
          base + path + "?userId=" + root.userId + "&permission=roles.read",
          {
            method,
            headers: {
              ...proxy,
              ...proof,
              "X-Request-Id": "untrusted",
              "X-User-Id": root.userId,
              "X-Permissions": id,
              "X-Role": "Principal",
              "Content-Type": "application/json",
            },
            body:
              method === "POST"
                ? JSON.stringify({ userId: root.userId, permissions: [id] })
                : undefined,
          },
        );
        expect(response.status).toBe(status);
        expect(calls).toBe(before + Number(status === 200));
        const messages: Record<number, string> = {
          401: "Unauthorized",
          403: "Forbidden",
          500: "Internal Server Error",
        };
        expect(await response.json()).toEqual(
          status === 200 ? { userId: expected } : { error: messages[status] },
        );
        if (status === 500) expect(response.headers.get("x-request-id")).toBe("trusted");
        if (status === 200) expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
      };
      await send(401);
      await send(401, headers("bad"));
      await send(401, headers(randomBytes(32).toString("hex")));
      await send(
        401,
        headers(
          await insertSession(
            owner,
            userId,
            { idleMs: 1000, lifetimeMs: 60000 },
            Date.now() - 2000,
          ),
        ),
      );
      const initial = await login();
      await send(403, initial);
      await send(403, { ...initial, ...csrf }, "/check", "POST");
      if (docs) {
        const permissionId = "swagger.read";
        const surface = [
          "/docs",
          "/docs/",
          "/docs/index.html",
          "/docs/swagger-ui-init.js",
          "/docs/swagger-ui.css",
          "/DOCS/swagger-ui-bundle.js",
          "/docs/favicon-32x32.png",
          "/docs/oauth2-redirect.html",
        ];
        type Proof = Record<string, string>;
        const request = async (path: string, status: number, proof: Proof = {}, method = "GET") => {
          const response = await fetch(base + path, {
            headers: { ...proxy, ...proof },
            redirect: "manual",
            method,
          });
          expect(response.status, method + " " + path).toBe(status);
          const body = await response.text();
          if (status !== 404) expect(response.headers.get("cache-control")).toBe("no-store");
          if (status === 403 || status === 200 || status === 301) {
            if (method !== "POST")
              expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
          }
          if (status >= 400 && method !== "HEAD") {
            const errors: Record<number, string> = {
              401: "Unauthorized",
              403: "Forbidden",
              404: "Not Found",
              500: "Internal Server Error",
            };
            expect(JSON.parse(body)).toEqual({ error: errors[status] });
          }
          if (status === 301) expect(response.headers.get("location")).toBe("docs/");
          if (status === 200 || status === 301)
            expect(response.headers.get("content-security-policy")).toContain("script-src 'self'");
          for (const key of ["Cookie", "Authorization"])
            if (proof[key]) expect(body).not.toContain(proof[key].slice(-64));
          return body;
        };
        const init = "/docs/swagger-ui-init.js";
        const rootProof = headers(principal[1]);
        for (const path of surface) {
          await request("/disabled" + path, 404, rootProof);
          await request(path, 401);
          await request(path, 403, initial);
        }
        await request("/disabled/docs", 404);
        await request(init, 401, headers("bad"));
        await request(
          init,
          401,
          headers(
            await insertSession(
              owner,
              userId,
              { idleMs: 1000, lifetimeMs: 60000 },
              Date.now() - 2000,
            ),
          ),
        );
        await request(init, 401, {}, "HEAD");
        await request(init, 403, initial, "HEAD");
        await request(init, 403, { ...initial, ...csrf }, "POST");
        await request(init, 200, rootProof);
        await owner
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, root.roleId),
              eq(rolePermissions.permissionId, permissionId),
            ),
          );
        await request(init, 403, rootProof);
        await owner.insert(rolePermissions).values({ roleId: root.roleId, permissionId });
        await roles.grantPermission(...principal, second.id, permissionId);
        await request(init, 401, initial);
        const reader = await login();
        for (const path of surface) {
          const body = await request(path, path === "/docs" ? 301 : 200, reader);
          if (path === "/docs/") expect(body).toContain("swagger-ui");
          if (path === init) {
            expect(body).toContain('"openapi"');
            expect(body).toContain('"/auth/register"');
            expect(body).toContain('"validatorUrl": null');
          }
        }
        await request("/docs?view=example", 301, reader);
        await request(init, 200, reader, "HEAD");
        if (mode === "cookie") await request(init, 403, reader, "POST");
        await request("/openapi.json", 404, reader);
        await request("/failed" + init, 500, reader);
        await send(403, reader);
        await owner
          .update(permissions)
          .set({ active: false })
          .where(eq(permissions.id, permissionId));
        await request(init, 403, reader);
        await owner
          .update(permissions)
          .set({ active: true })
          .where(eq(permissions.id, permissionId));
        await request(init, 200, reader);
        // Un lector distinto permite verificar una denegación administrativa sin
        // consumir el presupuesto del usuario de las pruebas de altas.
        const visitor = randomUUID();
        await owner
          .insert(users)
          .values({
            id: visitor,
            canonicalIdentifier: visitor + "@example.test",
            status: "active",
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        await roles.assignRole(...principal, visitor, second.id);
        const proof = headers(await sessions.createSession(visitor));
        await request(init, 200, proof);
        const denied = await fetch(base + "/auth/register", {
          method: "POST",
          headers: { ...proxy, ...csrf, ...proof, "Content-Type": "application/json" },
          body: JSON.stringify({ email: "denied@example.test" }),
        });
        expect(denied.status).toBe(403);
        await roles.revokePermission(...principal, second.id, permissionId);
        await request(init, 401, reader);
        await request(init, 403, await login());
        await roles.revokeRole(...principal, visitor, second.id);
      }
      await roles.grantPermission(...principal, role.id, id);
      await send(401, initial);
      const valid = await login();
      await send(200, valid);
      await send(401, valid, "/missing");
      if (mode === "cookie") await send(403, valid, "/check", "POST");
      await send(200, { ...valid, ...csrf }, "/check", "POST");
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await send(500, valid, "/closed");
        expect(log).toHaveBeenCalledWith(expect.stringContaining("RBAC_PERMISSION_CHECK_FAILED"));
      } finally {
        log.mockRestore();
      }
      await owner.update(users).set({ status: "disabled" }).where(eq(users.id, userId));
      await send(401, valid);
      await owner.update(users).set({ status: "active" }).where(eq(users.id, userId));
      await owner.update(permissions).set({ active: false }).where(eq(permissions.id, id));
      await send(403, valid);
      await owner.update(permissions).set({ active: true }).where(eq(permissions.id, id));
      await send(200, valid);
      await expect(
        Promise.resolve(
          owner.update(permissions).set({ principalOnly: true }).where(eq(permissions.id, id)),
        ),
      ).rejects.toThrow();
      // Una asociación incoherente no convierte un rol ordinario en gobierno reservado.
      await owner.insert(rolePermissions).values({ roleId: role.id, permissionId: "roles.create" });
      await send(403, valid, "/reserved");
      await owner
        .delete(rolePermissions)
        .where(
          and(
            eq(rolePermissions.roleId, role.id),
            eq(rolePermissions.permissionId, "roles.create"),
          ),
        );
      const rootHeaders = headers(principal[1]);
      await send(200, rootHeaders, "/check", "GET", root.userId);
      await owner
        .delete(rolePermissions)
        .where(and(eq(rolePermissions.roleId, root.roleId), eq(rolePermissions.permissionId, id)));
      await send(403, rootHeaders);
      await owner.insert(rolePermissions).values({ roleId: root.roleId, permissionId: id });
      await roles.revokePermission(...principal, role.id, id);
      await send(401, valid);
      await send(403, await login());
      await roles.grantPermission(...principal, role.id, id);
      const renewed = await login();
      await send(200, renewed);
      await roles.revokeRole(...principal, userId, role.id);
      await send(401, renewed);
      await send(403, await login());
      await checkManagedHttp(
        owner,
        db,
        roles,
        principal,
        base,
        mode,
        headers,
        userId,
        role.id,
        second.id,
        origin,
        (status, auth, id) => send(status, auth, "/check", "GET", id),
      );
    } finally {
      vi.unstubAllEnvs();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
}
