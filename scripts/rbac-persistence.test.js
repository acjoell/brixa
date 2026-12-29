import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { generate } from "../src/generator/generate.ts";

it.each(["postgres", "sqlite"])(
  "compone únicamente el historial RBAC interno de %s",
  async (database) => {
    const dir = await mkdtemp(join(tmpdir(), "brixa-rbac-"));
    try {
      const file = (name, path) => readFile(join(dir, name, path), "utf8");
      const options = { modality: "backend", auth: true, authTransport: "cookie", database };
      const outputDir = join(dir, "ordinary");
      expect(await generate({ ...options, language: "ts", outputDir })).toEqual({ ok: true });
      const files = await readdir(outputDir, { recursive: true });
      expect(files.filter((name) => name.includes("rbac"))).toEqual([]);
      for (const name of files.filter((f) => /\.(ts|mjs|sql|json)$/.test(f)))
        expect(await file("ordinary", name)).not.toMatch(/rbac|@@INSERT:/i);
      const journal = "drizzle/meta/_journal.json";
      const previous = JSON.parse(await file("ordinary", journal));
      expect(previous.entries.pop()).toMatchObject({ idx: 12, tag: "0012_managed_recovery" });
      expect(previous.entries.pop()).toMatchObject({ idx: 11, tag: "0011_business_audit" });
      for (const language of ["ts", "js"]) {
        const apiDocs = language === "ts";
        expect(
          await generate({
            rbac: true,
            ...options,
            language,
            apiDocs,
            outputDir: join(dir, language),
          }),
        ).toEqual({ ok: true });
        const history = JSON.parse(await file(language, journal));
        expect(history.entries.pop()).toMatchObject({ idx: 17, tag: "0017_managed_recovery" });
        expect(history.entries.pop()).toMatchObject({ idx: 16, tag: "0016_business_audit" });
        expect(history.entries.slice(0, -5)).toEqual(previous.entries);
        expect(history.entries.at(-5)).toMatchObject({ idx: 11, tag: "0011_rbac" });
        expect(history.entries.at(-4)).toMatchObject({ idx: 12, tag: "0012_role_created" });
        expect(history.entries.at(-3)).toMatchObject({ idx: 13, tag: "0013_role_governance" });
        expect(history.entries.at(-2)).toMatchObject({ idx: 14, tag: "0014_user_status" });
        expect(history.entries.at(-1)).toMatchObject({ idx: 15, tag: "0015_local_account" });
        const commands = JSON.parse(await file(language, "package.json")).scripts;
        for (const name of ["auth:recover-password", "auth:change-email"]) {
          expect(commands[name]).toContain("local-account-cli." + language);
          expect(JSON.parse(await file("ordinary", "package.json")).scripts[name]).toBeUndefined();
        }
        const json = async (n) =>
          JSON.parse(await file(language, "drizzle/meta/" + n + "_snapshot.json"));
        expect((await json("0017")).prevId).toBe((await json("0016")).id);
        expect((await json("0016")).prevId).toBe((await json("0015")).id);
        expect((await json("0015")).prevId).toBe((await json("0014")).id);
        expect((await json("0014")).prevId).toBe((await json("0013")).id);
        expect((await json("0013")).prevId).toBe((await json("0012")).id);
        expect((await json("0012")).prevId).toBe((await json("0011")).id);
        expect((await json("0011")).prevId).toBe((await json("0010")).id);
        expect((await json("0011")).tables).toHaveProperty(
          database === "sqlite" ? "rbac_roles" : "public.rbac_roles",
        );
        for (const { tag } of previous.entries) {
          const path = "drizzle/" + tag + ".sql";
          expect(await file(language, path)).toBe(await file("ordinary", path));
        }
        expect((await file(language, "src/rbac/catalog." + language)).includes('"swagger"')).toBe(
          apiDocs,
        );
        expect(await file(language, "src/index." + language)).toContain("await checkRbacStartup()");
        expect(await file(language, "src/db/migrate." + language)).toContain(
          "await synchronize(client)",
        );
      }
      if (database === "sqlite") {
        const db = new DatabaseSync(":memory:");
        try {
          for (const { tag } of previous.entries)
            db.exec(await file("ordinary", "drizzle/" + tag + ".sql"));
          db.exec("INSERT INTO audit_log_system VALUES ('prior','bootstrap',NULL,'request',1)");
          db.exec(await file("ts", "drizzle/0011_rbac.sql"));
          db.exec(
            "INSERT INTO audit_log_system(id,event,request_id,created_at,role_id,new_value) VALUES('prior2','principal_role_created','request',2,'role','Principal')",
          );
          db.exec(await file("ts", "drizzle/0012_role_created.sql"));
          db.exec(await file("ts", "drizzle/0013_role_governance.sql"));
          db.exec(await file("ts", "drizzle/0014_user_status.sql"));
          db.exec(await file("ts", "drizzle/0015_local_account.sql"));
          db.exec(await file("ts", "drizzle/0016_business_audit.sql"));
          db.exec(await file("ts", "drizzle/0017_managed_recovery.sql"));
          expect(() =>
            db.exec(
              "INSERT INTO audit_log_system(id,event,resource_id,request_id,created_at) VALUES('bad','logout','fake','req',1)",
            ),
          ).toThrow(/audit_system_resource/);
          expect(
            db.prepare("SELECT role_id,new_value FROM audit_log_system WHERE id='prior2'").get(),
          ).toEqual({ role_id: "role", new_value: "Principal" });
          expect(
            db.prepare("SELECT event FROM audit_log_system WHERE id='prior'").get().event,
          ).toBe("bootstrap");
          for (const sql of [
            "UPDATE audit_log_system SET event='logout'",
            "DELETE FROM audit_log_system",
            "REPLACE INTO audit_log_system(id,event,request_id,created_at) VALUES('prior','logout','other',2)",
          ])
            expect(() => db.exec(sql)).toThrow("append-only");
          for (const id of ["x", "x..y", "x.y.z", "x.-b", "x-.b", "x.*", "A.b", "x.a--b", "x.b-"])
            expect(() =>
              db.prepare("INSERT INTO rbac_permissions VALUES(?, 'test',0,1)").run(id),
            ).toThrow();
          const principal = randomUUID(),
            holder = randomUUID(),
            other = randomUUID();
          for (const user of [holder, other])
            db.prepare(
              "INSERT INTO users(id,canonical_identifier,status,password_hash,created_at,updated_at) VALUES(?,?,'active','fixture',1,1)",
            ).run(user, user);
          const role = db.prepare("INSERT INTO rbac_roles VALUES (?,?,?)");
          role.run(principal, "Principal", 1);
          expect(() => role.run(randomUUID(), "Otro", 1)).toThrow();
          const grant = db.prepare("INSERT INTO rbac_user_roles VALUES(?,?,?)");
          grant.run(holder, principal, 1);
          expect(() => grant.run(holder, principal, 1)).toThrow();
          expect(() => grant.run(other, principal, 1)).toThrow();
          expect(() => grant.run(other, principal, 0)).toThrow();
          expect(() => grant.run(other, randomUUID(), 0)).toThrow();
          expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
        } finally {
          db.close();
        }
      }
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  },
);
