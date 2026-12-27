import { z } from "zod";

import { createTotp, factor } from "./totp.js";
import { createSessionService } from "./sessions.js";

const cookie = { httpOnly: true, secure: true, sameSite: "strict", path: "/" };
const name = (id) => "__Host-" + id + "-totp";
export function singleCookie(req, key) {
  const values = (req.headersDistinct.cookie ?? [])
    .flatMap((line) => line.split(";"))
    .map((v) => v.trim())
    .filter((v) => v.startsWith(key + "="));
  return values.length === 1 ? values[0].slice(key.length + 1) : undefined;
}

export function sendChallenge(res, id, mode, result) {
  const { challenge, purpose, ...rest } = result;
  if (mode === "cookie") res.cookie(name(id), challenge, { ...cookie, maxAge: 300000 });
  res.status(202).json({ purpose, ...rest, ...(mode === "bearer" ? { challenge } : {}) });
}

const manage = z.strictObject({
  action: z.enum(["setup", "replace", "disable", "regenerate"]),
  password: z.string().max(1024).optional(),
  code: z.string().max(6).optional(),
  confirmed: z.literal(true),
});
const finish = z.strictObject({
  action: z.enum(["verify", "confirm", "cancel", "restore", "emergency"]),
  challenge: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  code: z.string().max(32).optional(),
});

export async function totpRoutes(db, env, transport, mode, id, abuse, redeem) {
  const service = await createTotp(db, env, mode, abuse);
  const sessions = createSessionService(db, env);
  return {
    send: (res, result) => sendChallenge(res, id, mode, result),
    mount(app, json, noBody) {
      app.get("/totp", noBody, async (req, res) => {
        const userId = await sessions.validateSession(transport.readToken(req));
        if (!userId) return res.sendStatus(401);
        res.json({ enabled: !!(await factor(db, userId)) });
      });
      app.post("/totp", json, async (req, res) => {
        if (!req.ip || !(await abuse.consumeIp(req.ip)).accepted) return res.sendStatus(429);
        await abuse.cleanupExpired();
        const requestId = String(res.getHeader("X-Request-Id")),
          session = transport.readToken(req);
        const input = manage.safeParse(req.body);
        if (input.success) {
          const { action, password, code } = input.data;
          const proof = singleCookie(req, name(id) + "-primary");
          if (proof) res.clearCookie(name(id) + "-primary", cookie);
          const result = await service.manage(
            session,
            action,
            password ?? "",
            code ?? "",
            requestId,
            proof && redeem ? await redeem(proof) : undefined,
          );
          if (!result) return res.sendStatus(403);
          if ("challenge" in result) return sendChallenge(res, id, mode, result);
          transport.clearSession(res);
          if (result.codes) return res.json({ codes: result.codes });
          return res.status(204).end();
        }
        const check = finish.safeParse(req.body);
        if (!check.success || (mode === "cookie" && check.data.challenge))
          return res.sendStatus(400);
        const token = mode === "cookie" ? singleCookie(req, name(id)) : check.data.challenge;
        if (!token || !/^[a-f0-9]{64}$/.test(token)) return res.sendStatus(401);
        const result = await service.complete(
          token,
          session,
          check.data.action,
          check.data.code ?? "",
          requestId,
        );
        if (!result) return res.sendStatus(401);
        if ("challenge" in result) return sendChallenge(res, id, mode, result);
        if (mode === "cookie") res.clearCookie(name(id), cookie);
        if (result.access) return transport.establishSession(res, result.access);
        if (result.codes) {
          transport.clearSession(res);
          return res.json({ codes: result.codes });
        }
        return res.status(204).end();
      });
    },
  };
}
