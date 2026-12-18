import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { applicationCatalog } from "./catalog.js";
import { hasPermission } from "./effective-permissions.js";

// Montar después de requireAuth(). Las mutaciones administrativas revalidan en su transacción.
export function requirePermission(
  database: Parameters<typeof hasPermission>[0],
  permissionId: string,
): RequestHandler {
  if (!applicationCatalog().some(({ id }) => id === permissionId))
    throw new Error("Permiso RBAC no declarado.");

  return async (req, res, next) => {
    const requestId = res.get("X-Request-Id") || randomUUID();
    res.set("X-Request-Id", requestId);
    if (!req.auth) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const actor = { userId: req.auth.userId, requestId };
    try {
      if (!(await hasPermission(database, actor, permissionId))) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
    } catch {
      // El manejador global registra el error recibido. No propagar detalles de Drizzle.
      next(new Error("RBAC_PERMISSION_CHECK_FAILED"));
      return;
    }
    next();
  };
}
