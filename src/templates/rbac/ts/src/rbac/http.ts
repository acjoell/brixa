import { randomUUID } from "node:crypto";
import type { Request, Response, RequestHandler, Router, ErrorRequestHandler } from "express";
import { z } from "zod";
import type { ActorContext } from "../auth/managed-activation.js";
import { parseInput } from "../errors.js";
import { AdministrationError } from "./administration.js";
import type { createRoleService } from "./administration.js";
import type { createRoleQueries } from "./queries.js";

const nameBody = z.strictObject({ name: z.string() });
const uuid = z.uuid().toLowerCase();
const permission = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/);
const roleId = (req: Request) => parseInput(uuid, req.params.roleId);
const targetRoleId = (req: Request) => parseInput(uuid, req.params.targetRoleId);
const userId = (req: Request) => parseInput(uuid, req.params.userId);
const permissionId = (req: Request) => parseInput(permission, req.params.permissionId);

export function mountRoleRoutes(
  {
    router,
    queries,
    authenticate,
    readToken,
  }: {
    router: Router;
    queries: ReturnType<typeof createRoleQueries>;
    authenticate: RequestHandler;
    readToken: (req: Request) => unknown;
  },
  roles: ReturnType<typeof createRoleService>,
  json: RequestHandler,
  noBody: RequestHandler,
  handleError: ErrorRequestHandler,
) {
  router.use((_req, res, next) => {
    res.set("X-Request-Id", randomUUID());
    next();
  }, authenticate);
  function operation(
    run: (req: Request, res: Response, actor: ActorContext, token: unknown) => Promise<void>,
  ): RequestHandler {
    return async (req, res) => {
      if (!req.auth) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }
      const actor = { userId: req.auth.userId, requestId: String(res.getHeader("X-Request-Id")) };
      await run(req, res, actor, readToken(req));
    };
  }
  router.get(
    "/permissions",
    noBody,
    operation(async (_req, res, actor) => {
      res.json(await queries.listPermissions(actor));
    }),
  );
  router.get(
    "/roles",
    noBody,
    operation(async (_req, res, actor) => {
      res.json(await queries.listRoles(actor));
    }),
  );
  router.post(
    "/roles",
    json,
    operation(async (req, res, actor, token) => {
      res
        .status(201)
        .json(await roles.createRole(actor, token, parseInput(nameBody, req.body).name));
    }),
  );
  router.get(
    "/roles/:roleId",
    noBody,
    operation(async (req, res, actor) => {
      res.json(await queries.getRole(actor, roleId(req)));
    }),
  );
  router.patch(
    "/roles/:roleId",
    json,
    operation(async (req, res, actor, token) => {
      res.json(
        await roles.renameRole(actor, token, roleId(req), parseInput(nameBody, req.body).name),
      );
    }),
  );
  router.delete(
    "/roles/:roleId",
    noBody,
    operation(async (req, res, actor, token) => {
      await roles.deleteRole(actor, token, roleId(req));
      res.status(204).end();
    }),
  );
  router.put(
    "/roles/:roleId/permissions/:permissionId",
    noBody,
    operation(async (req, res, actor, token) => {
      await roles.grantPermission(actor, token, roleId(req), permissionId(req));
      res.status(204).end();
    }),
  );
  router.delete(
    "/roles/:roleId/permissions/:permissionId",
    noBody,
    operation(async (req, res, actor, token) => {
      await roles.revokePermission(actor, token, roleId(req), permissionId(req));
      res.status(204).end();
    }),
  );
  router.get(
    "/users/:userId/roles",
    noBody,
    operation(async (req, res, actor) => {
      res.json(await queries.userRoles(actor, userId(req)));
    }),
  );
  router.put(
    "/users/:userId/roles/:roleId",
    noBody,
    operation(async (req, res, actor, token) => {
      await roles.assignRole(actor, token, userId(req), roleId(req));
      res.status(204).end();
    }),
  );
  router.delete(
    "/users/:userId/roles/:roleId",
    noBody,
    operation(async (req, res, actor, token) => {
      await roles.revokeRole(actor, token, userId(req), roleId(req));
      res.status(204).end();
    }),
  );
  router.get(
    "/roles/:roleId/delegation",
    noBody,
    operation(async (req, res, actor) => {
      res.json(await queries.delegation(actor, roleId(req)));
    }),
  );
  router.put(
    "/roles/:roleId/delegation/:targetRoleId",
    noBody,
    operation(async (req, res, actor, token) => {
      await roles.createScope(actor, token, roleId(req), targetRoleId(req));
      res.status(204).end();
    }),
  );
  router.delete(
    "/roles/:roleId/delegation/:targetRoleId",
    noBody,
    operation(async (req, res, actor, token) => {
      await roles.deleteScope(actor, token, roleId(req), targetRoleId(req));
      res.status(204).end();
    }),
  );
  router.put(
    "/roles/:roleId/delegation/:targetRoleId/permissions/:permissionId",
    noBody,
    operation(async (req, res, actor, token) => {
      await roles.grantScopePermission(
        actor,
        token,
        roleId(req),
        targetRoleId(req),
        permissionId(req),
      );
      res.status(204).end();
    }),
  );
  router.delete(
    "/roles/:roleId/delegation/:targetRoleId/permissions/:permissionId",
    noBody,
    operation(async (req, res, actor, token) => {
      await roles.revokeScopePermission(
        actor,
        token,
        roleId(req),
        targetRoleId(req),
        permissionId(req),
      );
      res.status(204).end();
    }),
  );
  const errors: ErrorRequestHandler = (error: unknown, req, res, next) => {
    if (error instanceof URIError && "status" in error && error.status === 400)
      return res.status(400).json({ error: "Bad Request" });
    if (!(error instanceof AdministrationError)) return handleError(error, req, res, next);
    switch (error.code) {
      case "INVALID_SESSION":
        return res.status(401).json({ error: "Unauthorized" });
      case "FORBIDDEN":
        return res.status(403).json({ error: "Forbidden" });
      case "INVALID_INPUT":
        return res.status(400).json({ error: "Bad Request" });
      case "NOT_FOUND":
        return res.status(404).json({ error: "Not Found" });
      case "ROLE_IN_USE":
      case "USER_INACTIVE":
      case "ROLE_NAME_CONFLICT":
        return res.status(409).json({ error: "Conflict" });
      default:
        return handleError(error, req, res, next);
    }
  };
  router.use(errors);
}
