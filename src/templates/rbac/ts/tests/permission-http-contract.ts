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
import { auditLogSystem, users } from "../src/db/schema.js";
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
  // Actualización desde el catálogo sin users.read. Solo cambia la autoridad del principal.
  const previous = await sessions.createSession(root.userId);
  await owner.delete(rolePermissions).where(eq(rolePermissions.permissionId, "users.read"));
  expect(await sessions.validateSession(previous)).toBeTruthy();
  await owner.update(permissions).set({ active: false }).where(eq(permissions.id, "users.read"));
  await synchronizeCatalog(owner);
  expect(await sessions.validateSession(previous)).toBeNull();
  expect(
    await owner
      .select()
      .from(rolePermissions)
      .where(eq(rolePermissions.permissionId, "users.read")),
  ).toEqual([{ roleId: root.roleId, permissionId: "users.read" }]);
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
    const { initializeAuthHttp, requireAuth, authRoutes, rbacRoutes } =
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
    app.use("/rbac", rbacRoutes);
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
        await owner.insert(users).values({
          id: visitor,
          canonicalIdentifier: visitor + "@example.test",
          passwordHash: await hashPassword(randomUUID()),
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
      const visitorId = randomUUID();
      await owner.insert(users).values({
        id: visitorId,
        canonicalIdentifier: visitorId + "@example.test",
        passwordHash: await hashPassword(randomUUID()),
        status: "active",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const admin = headers(principal[1]);
      const visitorProof = async () => headers(await sessions.createSession(visitorId));
      const blocked = randomUUID();
      const requestRole = async (
        method: string,
        path: string,
        status: number,
        proof = admin,
        body?: unknown,
        event?: string,
        withCsrf = true,
        expectedActor = proof === admin ? root.userId : visitorId,
      ) => {
        const response = await fetch(base + "/rbac" + path, {
          method,
          headers: {
            ...proxy,
            ...proof,
            ...(withCsrf ? csrf : {}),
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: JSON.stringify(body),
        });
        const payload = await response.text();
        expect(response.status, method + " " + path).toBe(status);
        const correlation = response.headers.get("x-request-id");
        expect(correlation).toBeTruthy();
        const audit = await owner
          .select()
          .from(auditLogSystem)
          .where(eq(auditLogSystem.requestId, correlation!));
        expect(audit.map((row) => row.event)).toEqual(event ? [event] : []);
        if (event) expect(audit[0].actorId).toBe(expectedActor);
        if (status === 204) expect(payload).toBe("");
        else if (status >= 400) expect(JSON.parse(payload)).toEqual({ error: response.statusText });
        else return JSON.parse(payload);
      };
      const denied = "platform_admin_access_denied";
      const guest = await visitorProof();
      for (const route of ["/users", "/users/" + visitorId, "/me/permissions"])
        await requestRole("GET", route, 401, {});
      expect(await requestRole("GET", "/me/permissions", 200, guest)).toEqual([]);
      expect(await requestRole("GET", "/me/permissions", 200)).toContain("users.read");
      for (const query of [
        "include=permissions",
        "include=roles&include=roles",
        "limit=0",
        "limit=101",
        "after=x",
        "status=other",
        "q=a&q=b",
        "unknown=1",
      ])
        await requestRole("GET", "/users?" + query, 400);
      await requestRole("GET", "/users/" + randomUUID(), 404);
      const visitor = { id: visitorId, email: visitorId + "@example.test", status: "active" };
      expect(
        await requestRole("GET", "/users?q=" + visitorId.toUpperCase() + "&status=active", 200),
      ).toEqual({ items: [visitor], next: null });
      expect(await requestRole("GET", "/users?q=%25", 200)).toEqual({ items: [], next: null });
      const page = (await requestRole("GET", "/users?limit=1", 200)) as {
        items: { id: string }[];
        next: string;
      };
      expect(await requestRole("GET", "/users?include=roles&q=" + visitorId, 200)).toEqual({
        items: [{ ...visitor, roles: [] }],
        next: null,
      });
      expect(await requestRole("GET", "/users?include=roles&limit=1", 200)).toMatchObject({
        items: [{ ...page.items[0], roles: expect.any(Array) }],
        next: page.next,
      });
      expect(page.items).toHaveLength(1);
      expect(page.next).toBe(page.items[0].id);
      const rest = (await requestRole("GET", "/users?after=" + page.next, 200)) as {
        items: { id: string }[];
      };
      expect(
        await requestRole("GET", "/users?include=roles&after=" + page.next, 200),
      ).toMatchObject({ items: rest.items.map((row) => ({ ...row, roles: expect.any(Array) })) });
      expect(rest.items.length).toBeGreaterThan(0);
      expect(rest.items.every((row) => row.id > page.next)).toBe(true);
      expect(await requestRole("GET", "/users/" + root.userId, 200)).toEqual({
        id: root.userId,
        email: "principal@example.test",
        status: "active",
        actions: [],
      });
      await requestRole("GET", "/roles", 401, {});
      await requestRole("POST", "/roles", 401, headers("invalid"), { name: "invalid" });
      await requestRole("GET", "/roles/" + randomUUID(), 403, guest, undefined, denied);
      await requestRole("GET", "/permissions", 403, guest, undefined, denied);
      await requestRole("POST", "/roles", 403, guest, { name: "blocked" }, denied);
      if (mode === "cookie")
        await requestRole("POST", "/roles", 403, admin, { name: "blocked" }, undefined, false);
      await requestRole("POST", "/roles", 400, admin, { name: "bad", isPrincipal: true });
      await requestRole("POST", "/roles", 400, admin, { name: " " });
      await requestRole("GET", "/roles/invalid", 400);
      await requestRole("GET", "/roles/" + randomUUID(), 404);
      await requestRole("GET", "/users/" + randomUUID() + "/roles", 404);
      expect(await requestRole("GET", "/permissions", 200)).toContainEqual(
        expect.objectContaining({ id: "roles.read", active: true }),
      );
      expect(await requestRole("GET", "/roles", 200)).not.toContainEqual(
        expect.objectContaining({ name: "blocked" }),
      );
      const name = mode + "-http";
      const created = (await requestRole(
        "POST",
        "/roles",
        201,
        admin,
        { name },
        "role_created",
      )) as { id: string };
      const path = "/roles/" + created.id;
      const membership = "/users/" + visitorId + "/roles";
      const link = membership + "/" + created.id;
      const grant = path + "/permissions/roles.read";
      await requestRole("POST", "/roles", 409, admin, { name });
      await requestRole("PATCH", "/roles/" + root.roleId, 403, admin, { name }, denied);
      await requestRole("DELETE", "/roles/" + root.roleId, 403, admin, undefined, denied);
      await requestRole(
        "PUT",
        "/users/" + root.userId + "/roles/" + created.id,
        403,
        admin,
        undefined,
        denied,
      );
      await requestRole("PUT", membership + "/" + root.roleId, 403, admin, undefined, denied);
      await requestRole("PUT", path + "/permissions/roles.create", 403, admin, undefined, denied);
      await requestRole("PUT", path + "/permissions/roles.*", 400);
      await requestRole("PUT", link, 400, admin, { isPrincipal: true });
      expect(
        await requestRole("PATCH", path, 200, admin, { name: name + "2" }, "role_renamed"),
      ).toEqual({ id: created.id, name: name + "2" });
      await requestRole("PUT", grant, 204, admin, undefined, "role_permission_added");
      await requestRole("PUT", link, 204, admin, undefined, "role_assigned");
      await requestRole("GET", "/roles", 401, guest);
      const reader = await visitorProof();
      await requestRole("PUT", link, 204);
      await requestRole("PUT", grant, 204);
      await requestRole("DELETE", path, 409);
      expect(await requestRole("GET", "/me/permissions", 200, reader)).toEqual(["roles.read"]);
      expect(
        await requestRole("GET", "/users?include=roles&status=active&roleId=" + created.id, 200),
      ).toEqual({
        items: [{ ...visitor, roles: [{ id: created.id, name: name + "2", isPrincipal: false }] }],
        next: null,
      });
      expect(await requestRole("GET", "/users?roleId=" + created.id, 200)).toEqual({
        items: [visitor],
        next: null,
      });
      expect(await requestRole("GET", "/roles?include=permissions", 200)).toContainEqual(
        expect.objectContaining({ id: created.id, permissions: ["roles.read"] }),
      );
      expect(await requestRole("GET", path + "?context=true", 200)).toMatchObject({
        actions: {
          delete: false,
          blockers: ["assignments"],
          revoke: ["roles.read"],
          grant: expect.arrayContaining(["users.read"]),
        },
      });
      expect(await requestRole("GET", path + "?context=true", 200, reader)).toMatchObject({
        actions: { delete: false, grant: [], revoke: [] },
      });
      expect(
        await requestRole("GET", "/roles/" + root.roleId + "?context=true", 200),
      ).toMatchObject({ actions: { rename: false, delete: false, grant: [], revoke: [] } });
      expect(await requestRole("GET", path, 200, reader)).toMatchObject({
        permissions: ["roles.read"],
      });
      expect(await requestRole("GET", membership, 200, reader)).toEqual([
        { id: created.id, name: name + "2", isPrincipal: false },
      ]);
      await requestRole("DELETE", link, 403, reader, undefined, denied);
      await requestRole("DELETE", grant, 204, admin, undefined, "role_permission_removed");
      await requestRole("GET", membership, 401, reader);
      const fresh = await visitorProof();
      await requestRole("DELETE", grant, 204);
      await requestRole("GET", membership, 403, fresh, undefined, denied);
      await requestRole("DELETE", link, 204, admin, undefined, "role_revoked");
      await requestRole("GET", membership, 401, fresh);
      await requestRole("DELETE", link, 204);
      expect(await requestRole("GET", membership, 200)).toEqual([]);
      const source = await roles.createRole(...principal, mode + "-source");
      await roles.grantPermission(...principal, source.id, "roles.assign");
      const delegation = "/roles/" + source.id + "/delegation";
      const scope = delegation + "/" + created.id;
      const coverage = scope + "/permissions/roles.read";
      await owner.insert(users).values({
        id: blocked,
        canonicalIdentifier: blocked + "@example.test",
        passwordHash: await hashPassword(randomUUID()),
        status: "active",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await roles.assignRole(...principal, blocked, source.id);
      const blockedProof = headers(await sessions.createSession(blocked));
      expect(await requestRole("GET", delegation, 200)).toEqual([]);
      await requestRole("GET", "/roles/" + randomUUID() + "/delegation", 404);
      await requestRole("PUT", delegation + "/invalid", 400);
      await requestRole("PUT", delegation + "/" + source.id, 400);
      await requestRole("PUT", scope, 400, admin, { permissions: ["roles.read"] });
      await requestRole("PUT", coverage, 404);
      await requestRole("PUT", scope, 204, admin, undefined, "scope_created");
      await requestRole("GET", delegation, 401, blockedProof);
      const restricted = headers(await sessions.createSession(blocked));
      await requestRole("PUT", scope, 204);
      for (const [method, resource] of [
        ["GET", delegation],
        ["PUT", scope],
        ["DELETE", scope],
        ["PUT", coverage],
        ["DELETE", coverage],
      ] as const) {
        await requestRole(method, resource, 401, {});
        await requestRole(method, resource, 403, restricted, undefined, denied, true, blocked);
      }
      await requestRole("PUT", scope + "/permissions/roles.create", 403, admin, undefined, denied);
      await requestRole("PUT", scope + "/permissions/users.disable", 403, admin, undefined, denied);
      await requestRole("PUT", scope + "/permissions/future.read", 404);
      await requestRole("DELETE", scope + "/permissions/roles.*", 400);
      const emptyScope = [{ targetRoleId: created.id, permissions: [] }];
      expect(await requestRole("GET", delegation, 200)).toEqual(emptyScope);
      await roles.grantPermission(...principal, source.id, "users.read");
      const basicReader = headers(await sessions.createSession(blocked));
      expect(await requestRole("GET", "/users?q=" + visitorId, 200, basicReader)).toEqual({
        items: [visitor],
        next: null,
      });
      await requestRole(
        "GET",
        "/users?include=roles",
        403,
        basicReader,
        undefined,
        denied,
        true,
        blocked,
      );
      for (const resource of [
        "/users?roleId=" + source.id,
        "/users/" + visitorId + "?roleId=" + source.id,
      ])
        await requestRole("GET", resource, 403, basicReader, undefined, denied, true, blocked);
      await roles.grantPermission(...principal, source.id, "roles.read");
      await roles.grantPermission(...principal, source.id, "users.disable");
      await roles.grantPermission(...principal, source.id, "roles.revoke-permission");
      await roles.assignRole(...principal, visitorId, source.id);
      const delegate = await visitorProof();
      const projected = await requestRole(
        "GET",
        "/users?include=roles&q=" + visitorId + "&roleId=" + source.id,
        200,
        delegate,
      );
      expect(projected).toEqual({
        items: [{ ...visitor, roles: await requestRole("GET", membership, 200, delegate) }],
        next: null,
      });
      const candidate = "/users/" + userId + "?roleId=" + created.id;
      expect(await requestRole("GET", candidate, 200, delegate)).toMatchObject({
        actions: expect.arrayContaining(["roles.assign"]),
      });
      expect(await requestRole("GET", "/users/" + blocked, 200, delegate)).toEqual({
        id: blocked,
        email: blocked + "@example.test",
        status: "active",
        actions: [],
      });
      expect(await requestRole("GET", "/users/" + visitorId, 200, delegate)).toEqual({
        ...visitor,
        actions: [],
      });
      expect(await requestRole("GET", path + "?context=true", 200)).toMatchObject({
        actions: { blockers: ["delegation"] },
      });
      const context = (await requestRole("GET", "/roles/" + source.id + "?context=true", 200)) as {
        actions: { delegable: string[]; grant: string[]; delegationTargets: string[] };
      };
      expect(context.actions.delegable).toContain("users.read");
      expect(context.actions.delegable).not.toContain("users.disable");
      expect(context.actions.grant).not.toContain("roles.create");
      expect(context.actions.delegationTargets).toContain(created.id);
      expect(context.actions.delegationTargets).not.toContain(root.roleId);
      expect(context.actions.delegationTargets).not.toContain(source.id);
      const assignment = "/users/" + userId + "/roles/" + created.id;
      await requestRole("PUT", link, 403, delegate, undefined, denied);
      await requestRole("PUT", assignment, 204, delegate, undefined, "role_assigned");
      await requestRole("PUT", assignment, 204, delegate);
      await requestRole("DELETE", assignment, 403, delegate, undefined, denied);
      await requestRole("PUT", grant, 204, admin, undefined, "role_permission_added");
      await requestRole("PUT", assignment, 401, delegate);
      await requestRole("PUT", assignment, 403, await visitorProof(), undefined, denied);
      await roles.grantPermission(...principal, source.id, "permissions.read");
      const beforeGrant = await visitorProof();
      expect(await requestRole("GET", path + "?context=true", 200, beforeGrant)).toMatchObject({
        actions: { revoke: [] },
      });
      await requestRole("PUT", coverage, 204, admin, undefined, "scope_permission_added");
      await requestRole("PUT", assignment, 401, beforeGrant);
      const covered = await visitorProof();
      expect(await requestRole("GET", path + "?context=true", 200, covered)).toMatchObject({
        actions: { revoke: ["roles.read"], grant: [] },
      });
      expect(
        await requestRole("GET", "/roles/" + source.id + "?context=true", 200, covered),
      ).toMatchObject({ actions: { revoke: [], grant: [] } });
      await requestRole("PUT", coverage, 204);
      expect(await requestRole("GET", delegation, 200)).toEqual([
        { targetRoleId: created.id, permissions: ["roles.read"] },
      ]);
      await requestRole("PUT", assignment, 204, covered);
      await requestRole("DELETE", coverage, 204, admin, undefined, "scope_permission_removed");
      await requestRole("PUT", assignment, 401, covered);
      const lost = await visitorProof();
      expect(await requestRole("GET", path + "?context=true", 200, lost)).toMatchObject({
        actions: { revoke: [] },
      });
      await requestRole("DELETE", coverage, 204);
      await requestRole("PUT", assignment, 403, lost, undefined, denied);
      expect(await requestRole("GET", delegation, 200)).toEqual(emptyScope);
      await requestRole("PUT", coverage, 204, admin, undefined, "scope_permission_added");
      await requestRole("PUT", assignment, 204, await visitorProof());
      await roles.grantPermission(...principal, created.id, "users.disable");
      await requestRole("PUT", assignment, 403, await visitorProof(), undefined, denied);
      await roles.revokePermission(...principal, created.id, "users.disable");
      await requestRole("DELETE", coverage, 204, admin, undefined, "scope_permission_removed");
      await roles.revokePermission(...principal, created.id, "roles.read");
      const beforeDelete = await visitorProof();
      await requestRole("PUT", assignment, 204, beforeDelete);
      await requestRole("DELETE", scope, 204, admin, undefined, "scope_deleted");
      await requestRole("PUT", assignment, 401, beforeDelete);
      const outside = await visitorProof();
      await requestRole("DELETE", scope, 204);
      await requestRole("PUT", assignment, 403, outside, undefined, denied);
      expect(await requestRole("GET", delegation, 200)).toEqual([]);
      const outsider = randomUUID();
      await owner.insert(users).values({
        id: outsider,
        canonicalIdentifier: outsider + "@example.test",
        passwordHash: await hashPassword(randomUUID()),
        status: "active",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const deniedProof = headers(await sessions.createSession(outsider));
      for (const resource of ["/users", "/users/" + root.userId, "/users/" + randomUUID()])
        await requestRole("GET", resource, 403, deniedProof, undefined, denied, true, outsider);
      await roles.grantPermission(...principal, created.id, "roles.read");
      await roles.assignRole(...principal, outsider, created.id);
      const onlyRoles = headers(await sessions.createSession(outsider));
      await requestRole(
        "GET",
        "/users?include=roles",
        403,
        onlyRoles,
        undefined,
        denied,
        true,
        outsider,
      );
      await roles.assignRole(...principal, outsider, role.id);
      const assignments = await requestRole("GET", "/users/" + outsider + "/roles", 200);
      expect(assignments).toHaveLength(2);
      expect(
        await requestRole(
          "GET",
          "/users?include=roles&limit=1&q=" + outsider + "&roleId=" + created.id,
          200,
        ),
      ).toEqual({
        items: [
          { id: outsider, email: outsider + "@example.test", status: "active", roles: assignments },
        ],
        next: null,
      });
      await roles.revokeRole(...principal, outsider, role.id);
      await requestRole(
        "GET",
        "/roles?include=permissions",
        403,
        headers(await sessions.createSession(outsider)),
        undefined,
        denied,
        true,
        outsider,
      );
      await roles.revokeRole(...principal, outsider, created.id);
      await roles.revokePermission(...principal, created.id, "roles.read");
      await roles.revokeRole(...principal, userId, created.id);
      await requestRole("DELETE", path, 204, admin, undefined, "role_deleted");
      await requestRole("GET", path, 404);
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

      // VER-02. Pepito no es titular de Reader. Reutilizar la misma sesión
      // tras cambios propios y del principal, también en la consulta contextual.
      const pepito = randomUUID();
      await owner.insert(users).values({
        id: pepito,
        canonicalIdentifier: "pepito-" + mode + "@example.test",
        passwordHash: await hashPassword(randomUUID()),
        status: "active",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const create = async (name: string) =>
        (await roles.createRole(...principal, name + (mode === "cookie" ? "" : "-bearer"))).id;
      const viewer = await create("Viewer");
      const support = await create("Support");
      const target = await create("Reader");
      await roles.grantPermission(...principal, viewer, "roles.read");
      for (const permission of [
        "roles.grant-permission",
        "roles.revoke-permission",
        "permissions.read",
      ])
        await roles.grantPermission(...principal, support, permission);
      await roles.createScope(...principal, support, target);
      for (const permission of ["users.read", "permissions.read"])
        await roles.grantScopePermission(...principal, support, target, permission);
      await roles.grantPermission(...principal, target, "users.read");
      await roles.assignRole(...principal, pepito, viewer);
      await roles.assignRole(...principal, pepito, support);
      const proof = headers(await sessions.createSession(pepito));
      const detail = "/roles/" + target;
      const change = detail + "/permissions/permissions.read";
      for (const principalActs of [false, true]) {
        const actorProof = principalActs ? admin : proof;
        const actorId = principalActs ? root.userId : pepito;
        for (const method of ["PUT", "DELETE"]) {
          const add = method === "PUT";
          await requestRole(
            method,
            change,
            204,
            actorProof,
            undefined,
            add ? "role_permission_added" : "role_permission_removed",
            true,
            actorId,
          );
          await requestRole(method, change, 204, actorProof);
          const result = await requestRole("GET", detail + "?context=true", 200, proof);
          expect(result.actions[add ? "revoke" : "grant"]).toContain("permissions.read");
          await requestRole("GET", "/roles?include=permissions", 200, proof);
        }
      }
      // Fuera de cobertura, el alta y la baja pueden cambiar la autoridad.
      const uncovered = detail + "/permissions/roles.read";
      await requestRole("PUT", uncovered, 204, admin, undefined, "role_permission_added");
      await requestRole("GET", detail, 401, proof);
      const freshProof = headers(await sessions.createSession(pepito));
      await requestRole("DELETE", uncovered, 204, admin, undefined, "role_permission_removed");
      await requestRole("GET", detail, 401, freshProof);
    } finally {
      vi.unstubAllEnvs();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
}
