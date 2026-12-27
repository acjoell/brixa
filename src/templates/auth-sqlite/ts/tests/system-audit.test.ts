import { hashPassword } from "../src/auth/password-crypto.js";
import { systemAuditCatalog, systemAuditEvents } from "../src/auth/audit-events.js";
import { Buffer } from "node:buffer";
import { checkAuditTransactions } from "./system-audit-contract.js";
import { randomUUID } from "node:crypto";
import { openSqlite } from "../src/db/sqlite-files.js";
import { authDatabase } from "../src/db/activation-write.js";
import {
  migrateFixture,
  executeSql,
  migrationCount,
  historicalAudit,
  seedHistoricalAudit,
} from "./sqlite-fixture.js";
import { expect, it } from "vitest";
import * as schema from "../src/db/schema.js";
import { recordSystemAudit } from "../src/auth/system-audit.js";
import { activationTokenDigest, generateActivationToken } from "../src/auth/activation-token.js";
import { isInitialAdministrator } from "../src/auth/initial-administrator.js";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

async function copyAuditMigrations(dir: string, count: number) {
  const folder = path.join(dir, "drizzle");
  await mkdir(path.join(folder, "meta"), { recursive: true });
  const journal = JSON.parse(await readFile("drizzle/meta/_journal.json", "utf8"));
  journal.entries = journal.entries.slice(0, count);
  await writeFile(path.join(folder, "meta/_journal.json"), JSON.stringify(journal));
  for (const { tag } of journal.entries as { tag: string }[]) {
    await copyFile(path.join("drizzle", tag + ".sql"), path.join(folder, tag + ".sql"));
  }
  return folder;
}

function historicalUser(
  client: ReturnType<typeof openSqlite>,
  id: string,
  email: string,
  now: Date,
) {
  return executeSql(client, {
    sql: "INSERT INTO users(id,canonical_identifier,created_at,updated_at) VALUES(?,?,?,?)",
    args: [id, email, now.getTime(), now.getTime()],
  });
}
function historicalUsers(client: ReturnType<typeof openSqlite>) {
  return executeSql(
    client,
    "SELECT id,canonical_identifier,status,password_hash,created_at,updated_at FROM users ORDER BY id",
  ).then(({ rows }) => rows);
}

async function migrationHistory(client: ReturnType<typeof openSqlite>) {
  return (await executeSql(client, "SELECT * FROM __drizzle_migrations ORDER BY created_at")).rows;
}

it("persiste solo los campos de auditoría permitidos y conserva la correlación", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "audit-test-"));
  const client = openSqlite({ url: "file:" + path.join(dir, "auth.db") });
  try {
    const db = authDatabase(client);
    await migrateFixture(client, { migrationsFolder: "drizzle" });
    await executeSql(client, "PRAGMA foreign_keys=ON");
    const id = randomUUID();
    const now = new Date();
    await db
      .insert(schema.users)
      .values({ id, canonicalIdentifier: id, createdAt: now, updatedAt: now });
    const input = {
      event: "logout" as const,
      actorId: id,
      requestId: randomUUID(),
      password: "sensitive",
      token: "sensitive",
      phc: "sensitive",
    };
    await recordSystemAudit(db, input);
    await recordSystemAudit(db, { event: "bootstrap", actorId: null, requestId: "cli-1" });
    const rows = await db.select().from(schema.auditLogSystem);
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual({
      resourceId: null,
      // @@INSERT:logoutFields@@
      event: "logout",
      actorId: id,
      requestId: input.requestId,
      id: expect.any(String),
      createdAt: expect.any(Date),
    });
    expect(rows).toContainEqual({
      resourceId: null,
      // @@INSERT:bootstrapFields@@
      event: "bootstrap",
      actorId: null,
      requestId: "cli-1",
      id: expect.any(String),
      createdAt: expect.any(Date),
    });
    await expect(recordSystemAudit(db, { ...input, actorId: randomUUID() })).rejects.toThrow();
    await expect(recordSystemAudit(db, { ...input, requestId: "" })).rejects.toThrow();
    for (const [event, correlation] of [
      ["sensitive", "valid"],
      ["logout", ""],
      ["logout", Buffer.from("a1")],
    ] as const) {
      await expect(
        executeSql(client, {
          sql: "INSERT INTO audit_log_system(id,event,request_id,created_at) VALUES(?,?,?,1)",
          args: [randomUUID(), event, correlation],
        }),
      ).rejects.toThrow(/CHECK/);
    }
  } finally {
    client.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("atomicidad de auditoría y denegación durable", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "audit-tx-"));
  const url = "file:" + path.join(dir, "auth.db");
  try {
    const client = openSqlite({ url });
    let requestId: string;
    try {
      const database = authDatabase(client);
      await migrateFixture(client, { migrationsFolder: "drizzle" });
      const observer = openSqlite({ url });
      try {
        requestId = await checkAuditTransactions(database, authDatabase(observer));
      } finally {
        observer.close();
      }
    } finally {
      client.close();
    }
    const reader = openSqlite({ url });
    try {
      expect(
        (
          await executeSql(reader, {
            sql: "SELECT event FROM audit_log_system WHERE request_id=? AND event='login_failed'",
            args: [requestId],
          })
        ).rows,
      ).toHaveLength(1);
    } finally {
      reader.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it.each([2, 4])(
  "migra auditoría SQLite desde %i migraciones conservando las protecciones",
  async (previousCount) => {
    const dir = await mkdtemp(path.join(tmpdir(), "audit-upgrade-"));
    const client = openSqlite({ url: "file:" + path.join(dir, "auth.db") });
    try {
      const db = authDatabase(client);
      const previous = await copyAuditMigrations(dir, previousCount);
      await migrateFixture(client, { migrationsFolder: previous });
      const id = randomUUID();
      const now = new Date();
      await historicalUser(client, id, id, now);
      await db.insert(schema.sessions).values({
        sessionTokenHash: "a".repeat(64),
        userId: id,
        createdAt: now,
        lastActivityAt: now,
        idleExpiresAt: new Date(now.getTime() + 60000),
      });
      seedHistoricalAudit(client, "logout", id, "original");
      const readData = () =>
        Promise.all([
          historicalUsers(client),
          db.select().from(schema.sessions),
          historicalAudit(client),
        ]);
      const before = await readData();
      const previousHistory = await migrationHistory(client);
      await migrateFixture(client, { migrationsFolder: "drizzle" });
      const migrated = await migrationHistory(client);
      expect(migrated.slice(0, previousCount)).toEqual(previousHistory);
      const journal = JSON.parse(await readFile("drizzle/meta/_journal.json", "utf8"));
      expect(migrated).toHaveLength(journal.entries.length);
      await migrateFixture(client, { migrationsFolder: "drizzle" });
      expect(await migrationHistory(client)).toEqual(migrated);
      expect(await readData()).toEqual(before);

      const { rows: tables } = await executeSql(
        client,
        "SELECT wr FROM pragma_table_list WHERE schema='main' AND name='audit_log_system'",
      );
      expect(tables).toEqual([expect.objectContaining({ wr: 1 })]);
      const { rows: triggers } = await executeSql(
        client,
        "SELECT name FROM sqlite_schema WHERE type='trigger' AND tbl_name='audit_log_system'",
      );
      expect(triggers.map(({ name }) => name)).toEqual(
        expect.arrayContaining([
          "audit_system_no_update",
          "audit_system_no_delete",
          "audit_system_no_replace",
        ]),
      );

      expect(Object.keys(systemAuditCatalog)).toEqual(systemAuditEvents);
      for (const event of systemAuditEvents) {
        const { category, severity } = systemAuditCatalog[event];
        expect(["authentication", "session", "identity", "security"]).toContain(category);
        expect(["info", "warning", "high"]).toContain(severity);
        await recordSystemAudit(db, { event, actorId: null, requestId: "new" });
      }
      expect(systemAuditCatalog.platform_admin_access_denied).toMatchObject({
        category: "security",
        severity: "warning",
      });
      expect(systemAuditCatalog.brute_force_detected).toMatchObject({
        category: "security",
        severity: "high",
      });
      await expect(
        executeSql(
          client,
          "INSERT INTO audit_log_system(id,event,actor_id,request_id,created_at) VALUES ('invalid', 'unknown', NULL, 'new', 0)",
        ),
      ).rejects.toThrow(/audit_system_event/);
      const events = () =>
        db.select().from(schema.auditLogSystem).orderBy(schema.auditLogSystem.id);
      const original = await events();
      expect(original).toHaveLength(1 + systemAuditEvents.length);
      expect(original).toContainEqual(
        expect.objectContaining({ event: "bootstrap", actorId: null, requestId: "new" }),
      );
      const target = before[2][0]!.id;
      const values =
        "audit_log_system(id,event,request_id,created_at) VALUES(?,'bootstrap','changed',0)";
      for (const recursive of [0, 1]) {
        await executeSql(client, "PRAGMA recursive_triggers=" + recursive);
        for (const sql of [
          "UPDATE audit_log_system SET event='bootstrap' WHERE id=?",
          "DELETE FROM audit_log_system WHERE id=?",
          "INSERT OR REPLACE INTO " + values,
          "REPLACE INTO " + values,
          "INSERT INTO " + values + " ON CONFLICT(id) DO UPDATE SET request_id=excluded.request_id",
          "INSERT OR REPLACE INTO audit_log_system(id,event,request_id,created_at) VALUES('fresh','logout','new',0),(?,'logout','changed',0)",
        ]) {
          await expect(executeSql(client, { sql, args: [target] })).rejects.toThrow(/append-only/);
          expect(await events()).toEqual(original);
        }
      }
      await expect(
        executeSql(
          client,
          "REPLACE INTO audit_log_system(rowid,id,event,request_id,created_at) VALUES(1,'other','logout','changed',0)",
        ),
      ).rejects.toThrow(/rowid/i);
      expect(await events()).toEqual(original);
    } finally {
      client.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);

it("revierte una reconstrucción interrumpida y permite reintentar la migración", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "audit-rollback-"));
  const client = openSqlite({ url: "file:" + path.join(dir, "auth.db") });
  try {
    await migrateFixture(client, {
      migrationsFolder: await copyAuditMigrations(path.join(dir, "before"), 2),
    });
    seedHistoricalAudit(client, "bootstrap", null, "original");
    const entries = () => historicalAudit(client);
    const auditSchema = async () =>
      (
        await executeSql(
          client,
          "SELECT name, sql FROM sqlite_schema WHERE tbl_name IN ('audit_log_system', 'audit_log_system_new') ORDER BY name",
        )
      ).rows;
    const before = await entries();
    const beforeSchema = await auditSchema();
    const beforeHistory = await migrationHistory(client);

    const brokenFolder = await copyAuditMigrations(path.join(dir, "broken"), 3);
    const filename = path.join(brokenFolder, "0002_audit_append_only.sql");
    const migration = await readFile(filename, "utf8");
    const drop = "DROP TABLE audit_log_system;";
    expect(migration).toContain(drop);
    await writeFile(
      filename,
      migration.replace(drop, drop + "\n--> statement-breakpoint\nDROP TABLE audit_test_missing;"),
    );
    await expect(migrateFixture(client, { migrationsFolder: brokenFolder })).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/no such table: (?:main\.)?audit_test_missing/) },
    });
    expect(await entries()).toEqual(before);
    expect(await auditSchema()).toEqual(beforeSchema);
    expect(await migrationHistory(client)).toEqual(beforeHistory);

    const retryFolder = await copyAuditMigrations(path.join(dir, "retry"), 3);
    await migrateFixture(client, { migrationsFolder: retryFolder });
    expect(await entries()).toEqual(before);
    const afterHistory = await migrationHistory(client);
    expect(afterHistory).toHaveLength(3);
    expect(afterHistory.slice(0, 2)).toEqual(beforeHistory);
    await expect(executeSql(client, "DELETE FROM audit_log_system")).rejects.toThrow(/append-only/);
  } finally {
    client.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("preserva los datos desde 0002 y restringe la autoridad inicial a una cuenta activa", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "initial-admin-"));
  const url = "file:" + path.join(dir, "auth.db");
  const client = openSqlite({ url });
  try {
    const db = authDatabase(client);
    await migrateFixture(client, { migrationsFolder: await copyAuditMigrations(dir, 3) });
    const id = randomUUID();
    const adminId = randomUUID();
    const now = new Date();
    await historicalUser(client, id, id, now);
    await historicalUser(client, adminId, adminId, now);
    await db.insert(schema.sessions).values({
      sessionTokenHash: "a".repeat(64),
      userId: id,
      createdAt: now,
      lastActivityAt: now,
      idleExpiresAt: now,
    });
    seedHistoricalAudit(client, "logout", id, "before-0003");
    const readData = () =>
      Promise.all([
        historicalUsers(client),
        db.select().from(schema.sessions),
        historicalAudit(client),
      ]);
    const before = await readData();
    const history = await migrationHistory(client);
    await migrateFixture(client, { migrationsFolder: "drizzle" });
    expect(await readData()).toEqual(before);
    expect((await migrationHistory(client)).slice(0, 3)).toEqual(history);
    expect(await db.select().from(schema.initialAdministrator)).toEqual([]);

    const assign = (singleton: string | null, userId: string) =>
      executeSql(client, {
        sql: "INSERT INTO initial_administrator(singleton,user_id) VALUES (?,?)",
        args: [singleton, userId],
      });
    await expect(assign(null, adminId)).rejects.toThrow(/NOT NULL/);
    await expect(assign("another", adminId)).rejects.toThrow(/CHECK/);
    await expect(assign("initial", randomUUID())).rejects.toThrow(/FOREIGN KEY/);
    await assign("initial", adminId);
    await expect(assign("initial", id)).rejects.toThrow(/UNIQUE/);
    const otherClient = openSqlite({ url });
    try {
      await expect(
        executeSql(otherClient, { sql: "DELETE FROM users WHERE id=?", args: [adminId] }),
      ).rejects.toThrow(/FOREIGN KEY/);
    } finally {
      otherClient.close();
    }
    await expect(isInitialAdministrator(db, adminId)).resolves.toBe(false);
    await executeSql(client, {
      sql: "UPDATE users SET status='active',password_hash=? WHERE id=?",
      args: [await hashPassword(randomUUID()), adminId],
    });
    await expect(isInitialAdministrator(db, adminId)).resolves.toBe(true);
    await expect(isInitialAdministrator(db, id)).resolves.toBe(false);
    await executeSql(client, {
      sql: "UPDATE users SET status='disabled' WHERE id=?",
      args: [adminId],
    });
    await expect(isInitialAdministrator(db, adminId)).resolves.toBe(false);
  } finally {
    client.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it.each(["vacía", "desde 0003", "desde 0009"])("tokens SQLite %s", async (scenario) => {
  const dir = await mkdtemp(path.join(tmpdir(), "activation-sqlite-"));
  const client = openSqlite({ url: "file:" + path.join(dir, "auth.db") });
  try {
    const db = authDatabase(client);
    const userId = randomUUID();
    const issuedAt = new Date("2026-11-21T12:00:00Z");
    const expiresAt = new Date("2026-11-22T12:00:00Z");
    const seedUser = () => historicalUser(client, userId, "activation@example.test", issuedAt);
    const readData = () =>
      Promise.all([
        historicalUsers(client),
        db.select().from(schema.sessions),
        db.select().from(schema.initialAdministrator),
        historicalAudit(client),
      ]);
    if (scenario !== "vacía") {
      const count = scenario === "desde 0003" ? 4 : 10;
      await migrateFixture(client, { migrationsFolder: await copyAuditMigrations(dir, count) });
      await seedUser();
      await db.insert(schema.sessions).values({
        userId,
        sessionTokenHash: "a".repeat(64),
        createdAt: issuedAt,
        lastActivityAt: issuedAt,
        idleExpiresAt: expiresAt,
      });
      await db.insert(schema.initialAdministrator).values({ singleton: "initial", userId });
      seedHistoricalAudit(client, "bootstrap", userId, "existing");
    }
    const before = scenario !== "vacía" ? await readData() : [[], [], [], []];
    const history = scenario !== "vacía" ? await migrationHistory(client) : [];
    await migrateFixture(client, { migrationsFolder: "drizzle" });
    const migrated = await migrationHistory(client);
    expect(migrated.slice(0, history.length)).toEqual(history);
    expect(migrated).toHaveLength(await migrationCount());
    expect(await readData()).toEqual(before);
    await migrateFixture(client, { migrationsFolder: "drizzle" });
    expect(await migrationHistory(client)).toEqual(migrated);
    if (scenario === "vacía") await seedUser();
    else {
      await expect(executeSql(client, "DELETE FROM audit_log_system")).rejects.toThrow();
      expect(await readData()).toEqual(before);
    }

    const token = generateActivationToken();
    const tokenDigest = activationTokenDigest(token);
    if (tokenDigest === null) throw new Error("El token generado debe ser canónico");
    const values = { tokenDigest, userId, issuedAt, expiresAt };
    const insert = (overrides: Partial<typeof schema.activationTokens.$inferInsert> = {}) =>
      db.insert(schema.activationTokens).values({ ...values, ...overrides });
    await insert();
    expect(await db.select().from(schema.activationTokens)).toEqual([
      {
        ...values,
        status: "open",
        closedAt: null,
        purpose: "activation",
        method: "password",
        issuedBy: null,
      },
    ]);
    const other = "b".repeat(64);
    await expect(insert({ tokenDigest: other })).rejects.toThrow();
    const closed = { status: "revoked", closedAt: issuedAt } as const;
    await expect(insert(closed)).rejects.toThrow();
    await insert({ tokenDigest: other, ...closed });
    await insert({ tokenDigest: "c".repeat(64), status: "expired", closedAt: expiresAt });
    await insert({ tokenDigest: "d".repeat(64), status: "consumed", closedAt: issuedAt });
    for (const invalid of [
      { tokenDigest: token },
      { tokenDigest: other.toUpperCase() },
      { tokenDigest: other + "\0" },
      { userId: randomUUID() },
      { expiresAt: issuedAt },
      { closedAt: issuedAt },
      { status: "revoked" },
      { status: "expired", closedAt: issuedAt },
      { status: "consumed", closedAt: expiresAt },
      { status: "revoked", closedAt: new Date(issuedAt.getTime() - 1) },
    ] satisfies Partial<typeof schema.activationTokens.$inferInsert>[]) {
      await expect(insert({ tokenDigest: "e".repeat(64), ...invalid })).rejects.toThrow();
    }
    await expect(
      executeSql(client, {
        sql: "INSERT INTO activation_tokens VALUES (?, ?, 'revoked', ?, ?, ?)",
        args: [
          Buffer.from(other),
          userId,
          issuedAt.getTime(),
          expiresAt.getTime(),
          issuedAt.getTime(),
        ],
      }),
    ).rejects.toThrow();
    await expect(
      executeSql(client, {
        sql: "INSERT INTO activation_tokens VALUES (?, ?, 'unknown', ?, ?, ?)",
        args: ["f".repeat(64), userId, issuedAt.getTime(), expiresAt.getTime(), issuedAt.getTime()],
      }),
    ).rejects.toThrow();
    expect(await db.select().from(schema.activationTokens)).toHaveLength(4);
  } finally {
    client.close();
    await rm(dir, { recursive: true, force: true });
  }
});
