import { randomUUID } from "node:crypto";
import type { Request, RequestHandler } from "express";
import type { ActorContext } from "./managed-activation.js";
import { withSessionWrite } from "../db/session-write.js";
import { parseSessionConfig } from "./session-config.js";
import { businessAudit } from "./system-audit.js";
import { URL, URLSearchParams } from "node:url";
import express from "express";
import type { AuthDatabase, SessionWrite } from "../db/session-write.js";
import type { ActivationDatabase } from "../db/activation-write.js";
import {
  createAccountActivationService,
  createActivationValidationService,
} from "./activate-account.js";
import { createAdminDenialBudget } from "./admin-denial-budget.js";
import { createPasswordChangeService } from "./change-password.js";
import { createAuthHttpApp } from "./http.js";
import { createAuthHttpTransport, isMutableMethod } from "./http-transport.js";
// @@INSERT:docsImport@@
import { createLoginService } from "./login.js";
import { createLoginAbuseService } from "./login-abuse.js";
import { createManagedActivationService } from "./managed-activation.js";
import { parsePasswordPolicy } from "./password-policy.js";
import { createSessionService, isSessionValid, readSession, tokenDigest } from "./sessions.js";

declare module "express-serve-static-core" {
  interface Request {
    auth?: Readonly<{ userId: string }>;
  }
}

export const authRoutes = express();
authRoutes.disable("x-powered-by");
let businessAuth:
  | {
      database: AuthDatabase;
      config: ReturnType<typeof parseSessionConfig>;
      docsGuard?: RequestHandler;
      transport: ReturnType<typeof createAuthHttpTransport>;
      sessions: ReturnType<typeof createSessionService>;
    }
  | undefined;

// La prueba es privada y pertenece a esta petición y a esta instancia de Auth.
const proofs = new WeakMap<
  Request,
  {
    identity: NonNullable<Request["auth"]>;
    actor: ActorContext;
    hash: string;
    runtime: NonNullable<typeof businessAuth>;
  }
>();

export function requireAuth({
  intentionalActivity = false,
}: { intentionalActivity?: boolean } = {}): RequestHandler {
  return (req, res, next) => {
    res.set("Cache-Control", "no-store");
    proofs.delete(req);
    const runtime = businessAuth;
    if (!runtime) {
      res.status(503).json({ error: "Service Unavailable" });
      return;
    }

    const internalError = () => res.status(500).json({ error: "Internal Server Error" });
    const authenticate = async () => {
      let userId: string | null;
      let hash: string | null;
      try {
        const token = runtime.transport.readToken(req);
        hash = tokenDigest(token);
        userId = await runtime.sessions.validateSession(
          token,
          intentionalActivity === true && isMutableMethod(req.method),
        );
      } catch {
        internalError();
        return;
      }
      if (!userId || !hash) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }
      const identity = Object.freeze({ userId });
      const actor = Object.freeze({ userId, requestId: randomUUID() });
      req.auth = identity;
      res.set("X-Request-Id", actor.requestId);
      proofs.set(req, { identity, actor, hash, runtime });
      res.once("close", () => proofs.delete(req));
      next();
    };

    try {
      runtime.transport.protect(req, res, (error?: unknown) => {
        if (error !== undefined) {
          internalError();
          return;
        }
        void authenticate();
      });
    } catch {
      internalError();
    }
  };
}

type SensitiveResult<T> = { status: 401 | 403 } | { status: 200; value: T };

// Tras los guards HTTP. Las reglas del recurso y sus escrituras pertenecen al callback.
export async function executeSensitiveOperation<T>(
  req: Request,
  permission: string | null,
  operation: (context: {
    actor: ActorContext;
    tx: SessionWrite;
    recordBusinessAudit: ReturnType<typeof businessAudit>;
  }) => Promise<T>,
) {
  const proof = proofs.get(req);
  const unauthorized = { status: 401 } as const;
  if (!proof || req.auth !== proof.identity || proof.runtime !== businessAuth) return unauthorized;
  const { actor, runtime, hash } = proof;
  try {
    return await withSessionWrite<SensitiveResult<T>>(
      runtime.database,
      actor.userId,
      hash,
      async (tx) => {
        const [session] = await readSession(tx, hash);
        if (!isSessionValid(runtime.config, session, Date.now()) || session.userId !== actor.userId)
          return unauthorized;
        // @@INSERT:permissionCheck@@
        if (proofs.get(req) !== proof || req.auth !== proof.identity || runtime !== businessAuth)
          return unauthorized;
        const value = await operation({ actor, tx, recordBusinessAudit: businessAudit(tx, actor) });
        return { status: 200, value };
      },
    );
  } catch {
    // Ni el error del driver (puede incluir la prueba) ni los datos de negocio salen al log.
    throw new Error("SENSITIVE_OPERATION_FAILED");
  }
}

export const protectApiDocs: RequestHandler = (req, res, next) => {
  if (businessAuth?.docsGuard) return businessAuth.docsGuard(req, res, next);
  res.set("Cache-Control", "no-store").status(503).json({ error: "Service Unavailable" });
};

function activationPage(raw: string | undefined, publicOrigin: string | undefined): URL {
  try {
    if (raw && !raw.includes("?") && !raw.includes("#")) {
      const url = new URL(raw);
      if (
        !url.username &&
        !url.password &&
        (url.protocol === "https:" || (url.protocol === "http:" && url.origin === publicOrigin))
      )
        return url;
    }
  } catch {
    // Keep configuration errors free of URL contents.
  }
  throw new Error(
    "ACTIVATION_PAGE_URL debe indicar una URL HTTPS sin credenciales, query ni fragmento (HTTP solo en el origen local de desarrollo).",
  );
}

export async function initializeAuthHttp(
  mode: "cookie" | "bearer",
  cookieName: string,
  database: AuthDatabase,
  writer: ActivationDatabase,
  env = process.env,
  denials = createAdminDenialBudget(env),
  // @@INSERT:providerOption@@
) {
  const transport = createAuthHttpTransport(mode, cookieName, env);
  const passwordPolicy = parsePasswordPolicy(env);
  const page = activationPage(env.ACTIVATION_PAGE_URL, transport.publicOrigin);
  if (mode === "cookie" && page.origin !== transport.publicOrigin)
    throw new Error("ACTIVATION_PAGE_URL debe compartir el origen público en modo cookie.");
  const abuse = createLoginAbuseService(writer, env);
  const sessions = createSessionService(database, env);
  const login = await createLoginService(writer, env);
  const changePassword = createPasswordChangeService(writer, env);
  // @@INSERT:administration@@
  const activation = {
    // @@INSERT:recovery@@
    managed: createManagedActivationService(
      writer,
      env,
      Date.now,
      denials,
      // @@INSERT:invitationPolicy@@
    ),
    activateAccount: createAccountActivationService(
      writer,
      Date.now,
      passwordPolicy,
      // @@INSERT:activationPolicy@@
    ),
    validateToken: createActivationValidationService(writer),
    consumeIp: abuse.consumeActivationIp,
    consumeValidationIp: abuse.consumeActivationValidationIp,
    cleanupExpired: abuse.cleanupExpired,
    link(token: string) {
      const url = new URL(page);
      url.hash = new URLSearchParams({ token }).toString();
      return url.href;
    },
  };
  authRoutes.use(
    createAuthHttpApp(
      {
        login,
        sessions,
        changePassword,
        activation,
        // @@INSERT:accounts@@
      },
      transport,
      env,
      passwordPolicy,
    ),
  );
  businessAuth = { transport, sessions, database, config: parseSessionConfig(env) };
  // @@INSERT:docsGuard@@
}
