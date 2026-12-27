import { randomBytes } from "node:crypto";
import type { Express, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import type { AuthDatabase } from "../db/session-write.js";
import { externalIdentity } from "./external-identity.js";
import { googleProvider, lifetime } from "./google.js";
import type { AuthHttpTransport } from "./http.js";
import type { createLoginAbuseService } from "./login-abuse.js";
import { recordSystemAudit, SystemAuditDenied } from "./system-audit.js";

const start = z.discriminatedUnion("purpose", [
  z.strictObject({ purpose: z.literal("login") }),
  z.strictObject({ purpose: z.literal("link"), password: z.string() }),
]);
const finish = z.strictObject({ query: z.string().min(1).max(6144) });
const remove = z.strictObject({ password: z.string() });
const cookie = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

function callback(_req: Request, res: Response) {
  const nonce = randomBytes(24).toString("base64");
  res
    .set({
      "Content-Security-Policy": `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; script-src 'nonce-${nonce}'; connect-src 'self'`,
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    })
    .type("html")
    .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google</title></head>
<body><main role="status">Google…</main><script nonce="${nonce}">
(async () => {
 const query = location.search;
 history.replaceState(null, "", "/login");
 try {
  const response = await fetch("/api/auth/google/finish", {
   method:"POST", mode:"same-origin", credentials:"same-origin", redirect:"error",
   cache:"no-store", referrer:location.origin + "/login", referrerPolicy:"same-origin",
   headers:{"Content-Type":"application/json","X-Requested-With":"XMLHttpRequest"},
   body:JSON.stringify({query})
  });
  if (response.status === 204) return location.replace("/app");
  if (response.status === 200) return location.replace("/login?signin=linked");
  if (response.status === 409) return location.replace("/login?signin=cancelled");
 } catch {}
 location.replace("/login?signin=error");
})();
</script></body></html>`);
}

export function googleRoutes(
  db: AuthDatabase,
  transport: AuthHttpTransport & { publicOrigin: string | undefined },
  sessions: { validateSession(token: unknown): Promise<string | null> },
  abuse: ReturnType<typeof createLoginAbuseService>,
  cookieName: string,
  env: NodeJS.ProcessEnv,
) {
  const origin = transport.publicOrigin ?? "";
  const provider = googleProvider(db, origin, env);
  const identity = externalIdentity(db, env);
  const name = "__Host-" + cookieName + "-oidc";
  const denied = (res: Response) => res.status(401).json({ error: "Unauthorized" });
  function browser(req: Request) {
    const values = (req.headersDistinct.cookie ?? [])
      .flatMap((v) => v.split(";"))
      .map((v) => v.trim())
      .filter((v) => v.startsWith(name + "="));
    if (values.length !== 1) return;
    const value = values[0].slice(name.length + 1);
    return /^[a-zA-Z0-9_-]{43,128}$/.test(value) ? value : undefined;
  }
  return (app: Express, json: RequestHandler, noBody: RequestHandler) => {
    app.get("/google/callback", noBody, callback);
    app.get("/google/status", noBody, async (req, res) => {
      const proof = await identity.current(transport.readToken(req));
      res.json({ available: !!proof, linked: proof ? await identity.linked(proof.userId) : false });
    });
    const admit: RequestHandler = async (req, res, next) => {
      if (req.headersDistinct.origin?.length !== 1 || req.get("origin") !== origin || !req.ip) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      const result = await abuse.consumeGoogleIp(req.ip);
      if (!result.accepted) {
        res
          .set("Retry-After", String(Math.ceil(result.retryAfterMs / 1000)))
          .status(429)
          .end();
        return;
      }
      await abuse.cleanupExpired();
      next();
    };
    async function reject(res: Response, actorId: string | null = null) {
      await db.transaction((tx) =>
        recordSystemAudit(tx, {
          actorId,
          event: "external_identity_denied",
          requestId: String(res.getHeader("X-Request-Id")),
        }),
      );
      denied(res);
    }
    async function local(req: Request, res: Response, password: string) {
      const proof = await identity.current(transport.readToken(req));
      if (!proof) return null;
      const admission = await abuse.consumePasswordChange(
        proof.userId,
        String(res.getHeader("X-Request-Id")),
      );
      if (!admission.accepted || !(await identity.reauthenticate(proof, password))) return null;
      return proof;
    }
    async function active(req: Request) {
      const token = transport.readToken(req);
      return !!token && !!(await sessions.validateSession(token));
    }
    app.post("/google/start", admit, json, async (req, res) => {
      const input = start.safeParse(req.body);
      if (!input.success) return res.sendStatus(400);
      const proof =
        input.data.purpose === "link" ? await local(req, res, input.data.password) : null;
      if (input.data.purpose === "link" ? !proof : await active(req)) return reject(res);
      const { url, verifier } = await provider.start(proof, browser(req));
      res.cookie(name, verifier, { ...cookie, maxAge: lifetime }).json({ url });
    });
    app.post("/google/remove", admit, json, async (req, res) => {
      const input = remove.safeParse(req.body);
      if (!input.success) return res.sendStatus(400);
      const proof = await local(req, res, input.data.password);
      if (!proof) return reject(res);
      try {
        if (
          await identity.change(
            proof,
            null,
            String(res.getHeader("X-Request-Id")),
            Date.now() + lifetime,
          )
        )
          transport.clearSession(res);
        res.status(204).end();
      } catch (error) {
        if (error instanceof SystemAuditDenied) return denied(res);
        return res.sendStatus(500);
      }
    });
    app.post("/google/finish", admit, json, async (req, res) => {
      const input = finish.safeParse(req.body);
      const verifier = browser(req);
      if (!input.success || !verifier) return reject(res);
      const result = await provider.consume(input.data.query, verifier);
      if (!result) return reject(res);
      res.clearCookie(name, cookie);
      if (result === "cancelled") return res.sendStatus(409);
      const { attempt } = result;
      const proof = await identity.current(transport.readToken(req));
      if (
        attempt.purpose === "link"
          ? !proof || proof.userId !== attempt.userId || proof.sessionHash !== attempt.sessionHash
          : await active(req)
      )
        return reject(res);
      let subject: string;
      try {
        subject = await result.exchange();
      } catch {
        return reject(res, proof?.userId);
      }
      const id = String(res.getHeader("X-Request-Id"));
      const deadline = attempt.expiresAt.getTime();
      try {
        if (attempt.purpose === "link" && proof) {
          if (await identity.change(proof, subject, id, deadline)) transport.clearSession(res);
          res.status(200).json({ linked: true });
        } else {
          const token = await identity.login(subject, id, deadline);
          await transport.establishSession(res, token);
        }
      } catch (error) {
        if (error instanceof SystemAuditDenied) return denied(res);
        return res.sendStatus(500);
      }
    });
  };
}
