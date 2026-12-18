import type { Express, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { parseInput } from "../errors.js";
import { AdministrationError } from "../rbac/administration.js";
import type { createRoleService } from "../rbac/administration.js";

type Accounts = Pick<ReturnType<typeof createRoleService>, "disableUser" | "reactivateUser">;
const target = z.strictObject({ userId: z.uuid() });

export function mountAccountStatus(
  app: Express,
  accounts: Accounts,
  json: RequestHandler,
  authenticated: (
    req: Request,
    res: Response,
  ) => Promise<{ userId: string; token: unknown } | null>,
) {
  function transition(operation: Accounts["disableUser"]): RequestHandler {
    return async (req, res) => {
      const session = await authenticated(req, res);
      if (!session) return;
      const { userId } = parseInput(target, req.body);
      const actor = { userId: session.userId, requestId: String(res.getHeader("X-Request-Id")) };
      try {
        await operation(actor, session.token, userId.toLowerCase());
        res.status(204).end();
      } catch (error) {
        if (!(error instanceof AdministrationError)) throw error;
        switch (error.code) {
          case "INVALID_SESSION":
            res.status(401).json({ error: "Unauthorized" });
            break;
          case "FORBIDDEN":
            res.status(403).json({ error: "Forbidden" });
            break;
          case "NOT_FOUND":
            res.status(404).json({ error: "Not Found" });
            break;
          case "ACCOUNT_PENDING":
            res.status(409).json({ error: "Conflict" });
            break;
          default:
            throw error;
        }
      }
    };
  }
  app.post("/users/disable", json, transition(accounts.disableUser));
  app.post("/users/reactivate", json, transition(accounts.reactivateUser));
}
