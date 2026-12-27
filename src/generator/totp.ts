import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import type { UserOptions } from "../types.js";

const events = [
  "totp_key_rotated",
  "totp_codes_regenerated",
  "totp_backup_used",
  "totp_recovery_started",
  "totp_emergency",
  "totp_enabled",
  "totp_replaced",
  "totp_disabled",
  "totp_denied",
  "totp_challenged",
];

export async function appendTotpMigration(
  folder: string,
  history: string,
  recoveryTag: string,
  entries: { idx: number; tag: string; version: string; when: number; breakpoints: boolean }[],
  pg: boolean,
) {
  const idx = entries.length,
    prev = entries[idx - 1];
  if (!prev) throw Error("Falta historial de Auth");
  const prefix = String(idx).padStart(4, "0"),
    tag = prefix + "_totp";
  const snapshot = (n: string) => path.join(history, "meta", n + "_snapshot.json");
  const base = JSON.parse(await fs.readFile(snapshot(prev.tag.slice(0, 4)), "utf8")) as {
    id: string;
    prevId: string;
    tables: Record<string, { checkConstraints: { audit_system_event?: { value: string } } }>;
  };
  const additions = JSON.parse(
    await fs.readFile(path.join(folder, "tables.json"), "utf8"),
  ) as Record<string, unknown>;
  const sql = await fs.readFile(path.join(folder, "tables.sql"), "utf8");
  // Reutilizar la reconstrucción con columnas, índices y triggers de esta composición.
  const prior = await fs.readFile(path.join(history, recoveryTag + ".sql"), "utf8");
  const start = prior.indexOf(
    pg
      ? "ALTER TABLE audit_log_system DROP CONSTRAINT audit_system_event"
      : "CREATE TABLE `__new_audit_log_system`",
  );
  const end = pg
    ? prior.indexOf(";", start) + 1
    : prior.indexOf("CREATE TEMP TABLE verify_recovery_fk", start);
  const audit =
    base.tables[pg ? "public.audit_log_system" : "audit_log_system"]?.checkConstraints
      .audit_system_event;
  if (!audit || start < 0 || end <= start || !prior.slice(start, end).includes(audit.value))
    throw Error("Historial incompatible con TOTP");
  const extended = audit.value.replace(
    "event IN (",
    "event IN (" + events.map((e) => "'" + e + "'").join(",") + ",",
  );
  const migration =
    prior.slice(start, end).replace(audit.value, extended) +
    (pg ? "\n--> statement-breakpoint\n" : "") +
    sql;
  audit.value = extended;
  Object.assign(base.tables, additions);
  base.prevId = base.id;
  const hex = createHash("sha256")
    .update(base.id + migration)
    .digest("hex");
  base.id = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    "4" + hex.slice(13, 16),
    "8" + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join("-");
  await fs.writeFile(path.join(history, tag + ".sql"), migration, { flag: "wx" });
  await fs.writeFile(snapshot(prefix), JSON.stringify(base, null, 2) + "\n", { flag: "wx" });
  entries.push({ idx, tag, version: prev.version, when: prev.when + 1, breakpoints: true });
}

export function contributeTotp(
  file: string,
  opts: UserOptions,
  add: (key: string, ...lines: string[]) => void,
) {
  const ts = opts.language === "ts";
  switch (file) {
    case "auth/totp-crypto":
      if (opts.google) add("providerKey", "value === env.GOOGLE_CLIENT_SECRET ||");
      break;
    case "auth/rotate-totp":
      add(
        "administrator",
        opts.database === "postgres"
          ? 'const {withPostgresAdministrator:withAdministrator}=await import("../db/bootstrap.js");'
          : 'const {withSqliteAdministrator:withAdministrator}=await import("../db/local-admin.js");',
        "await withAdministrator(rotate);",
      );
      break;
    case "db/schema":
      add("tables", 'export * from "./totp-schema.js";');
      break;
    case "auth/audit-events":
      add("events", ...events.map((e) => e + ': {category:"security", severity:"warning"},'));
      break;
    case "auth/login-abuse":
      add(
        "providerBudget",
        "consumeTotp:(id" +
          (ts ? ":string" : "") +
          ')=>consume(digest("identifier","totp:"+id),10,900000),',
      );
      break;
    case "auth/sessions":
      add("factorImport", 'import {challenges,factors} from "../db/totp-schema.js";');
      add("invalidate", "await tx.delete(challenges).where(eq(challenges.userId,userId));");
      add(
        "factorGuard",
        "if((await tx.select({id:factors.userId}).from(factors).where(eq(factors.userId,userId))).length)return null;",
      );
      break;
    case "auth/login":
      add("principalImport", 'import {challengeLogin} from "./totp.js";');
      add(
        "secondFactor",
        'const challenge=await challengeLogin(tx,userId,requestId,"password","' +
          (opts.authTransport ?? "cookie") +
          '");',
        "if(challenge)return challenge;",
      );
      break;
    case "auth/external-identity":
      add("factorImport", 'import {challengeLogin} from "./totp.js";');
      add(
        "secondFactor",
        'const challenge=await challengeLogin(tx,match.id,requestId,"google","cookie");',
        "if(challenge)return challenge;",
      );
      break;
    case "auth/recover-admin-console":
      add("emergencyImport", 'import {emergency,confirmEmergency} from "./totp-emergency.js";');
      add("emergencyArgs", "if(emergency)args.shift();");
      add(
        "emergencyConfirmation",
        "if(emergency&&!await confirmEmergency()){process.exitCode=1;return;}",
      );
      break;
    case "auth/recover-admin":
      add(
        "emergencyImport",
        'import {emergency,originalPassword,requireReenrollment} from "./totp-emergency.js";',
      );
      add(
        "oldPassword",
        opts.rbac
          ? 'const original=emergency&&currentEmail===null&&"password" in change?await originalPassword(database,candidate.id,change.password):null;'
          : "const original=emergency?await originalPassword(database,candidate.id,password):null;",
      );
      add(
        "requireReenrollment",
        "if(original){if(account.passwordHash!==original)return false;await requireReenrollment(tx,candidate.id,requestId);}",
      );
      break;
    case "auth/managed-recovery":
      add(
        "imports",
        'import {factor,verifyFactor} from "./totp.js";',
        'import {encryptionKey} from "./totp-crypto.js";',
      );
      add("secondFactorInput", 'code="",');
      add(
        "limitFactor",
        "if(await factor(db,actorId)&&!(await abuse.consumeTotp(actorId)).accepted)return null;",
      );
      add(
        "checkFactor",
        "const activeFactor=await factor(tx,actorId);",
        "if(activeFactor&&!await verifyFactor(tx,activeFactor,code,encryptionKey(env)))throw deny();",
      );
      break;
    case "auth/http":
      add("factorField", "code:z.string().max(6).optional(),");
      add("factorInput", "input.code,");
      if (ts)
        add("accounts", 'totp?:Awaited<ReturnType<typeof import("./totp-http.js").totpRoutes>>;');
      add("providerMount", "services.totp?.mount(app,json,noBody);");
      add("secondFactor", 'if(typeof token!=="string")return services.totp?.send(res,token);');
      break;
    case "auth/http-runtime":
      add(
        "docsImport",
        'import {totpRoutes} from "./totp-http.js";',
        ...(opts.google ? ['import {googleProvider} from "./google.js";'] : []),
      );
      add(
        "accounts",
        "totp:await totpRoutes(database,env,transport,mode,cookieName,abuse," +
          (opts.google
            ? `async value=>{
 const receipt=await googleProvider(database,transport.publicOrigin??"",env).redeem(value);
 if(receipt?.linkDigest==="totp"&&receipt.userId&&receipt.sessionHash)return {userId:receipt.userId,sessionHash:receipt.sessionHash,expires:receipt.expiresAt.getTime()};
 }`
            : "undefined") +
          "),",
      );
      break;
    case "auth/google-http":
      add("signupImport", 'import {sendChallenge} from "./totp-http.js";');
      add(
        "secondFactor",
        'if(typeof token!=="string")return sendChallenge(res,cookieName,"cookie",token);',
      );
      add(
        "challengeRedirect",
        'if(response.status===202){const result=await response.clone().json().catch(()=>null);if(result?.purpose)return location.replace("/login/totp");}',
        'if(response.status===203)return location.replace("/app/account?totp=verified");',
      );
      add(
        "reauthenticate",
        `app.post("/google/totp",admit,json,async(req,res)=>{
 const proof=await identity.current(transport.readToken(req));
 if(!proof||!z.strictObject({}).safeParse(req.body).success)return reject(res);
 const {url,verifier}=await provider.start(proof,browser(req),"first",{userId:proof.userId,linkDigest:"totp"});
 res.cookie(name,verifier,{...cookie,maxAge:lifetime}).json({url});
 });`,
      );
      add("rejectOtherProof", 'receipt?.linkDigest==="totp"||');
      add(
        "reauthenticated",
        `if(attempt.purpose==="first"&&attempt.linkDigest==="totp"){
 if(!proof||Date.now()>=deadline||!await identity.matches(proof.userId,subject))return reject(res);
 const value=await provider.receipt(attempt);
 res.clearCookie(name,cookie);
 return res.cookie("__Host-"+cookieName+"-totp-primary",value,{...cookie,sameSite:"strict",maxAge:deadline-Date.now()}).status(203).end();
 }`,
      );
      break;
    case "db/check-auth-privileges": {
      const refs = ["factors", "challenges", "backups"]
        .map((t) => "'public.totp_" + t + "'::regclass")
        .join(",");
      add(
        "readPrivileges",
        `const mfa=await pool.query("SELECT bool_and(relowner='table_owner'::regrole AND relkind='r' AND has_table_privilege(oid,'SELECT') AND has_table_privilege(oid,'UPDATE') AND has_table_privilege(oid,'INSERT') AND has_table_privilege(oid,'DELETE') AND NOT has_table_privilege(oid,'TRUNCATE,TRIGGER,MAINTAIN,DELETE WITH GRANT OPTION') AND NOT has_any_column_privilege(oid,'REFERENCES,SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION')) AS allowed FROM pg_class WHERE oid IN (${refs})");
 if(mfa.rows[0]?.allowed!==true)throw Error("Privilegios TOTP incompatibles.");`,
      );
      for (const key of ["writableTriggers", "deleteTriggers"]) add(key, ", " + refs);
      add(
        "authorityRoots",
        "UNION SELECT oid,false,true FROM pg_class WHERE oid IN (" + refs + ")",
      );
      if (!opts.google && !opts.rbac)
        add(
          "authorityRoutines",
          "OR EXISTS (SELECT FROM protected_views a WHERE a.authority AND (has_table_privilege(p.proowner,a.relid,'DELETE,TRUNCATE,TRIGGER') OR has_any_column_privilege(p.proowner,a.relid,'INSERT,UPDATE')))",
        );
      break;
    }
  }
}
