import { randomUUID } from "node:crypto";
import { readdirSync, readlinkSync } from "node:fs";
import { users } from "../src/db/schema.js";
import { openSqlite } from "../src/db/sqlite-files.js";
import { authDatabase } from "../src/db/activation-write.js";
import { migrateFixture, executeSql } from "./sqlite-fixture.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { expect, it } from "vitest";
import {
  readActivation,
  withActivationWrite,
  sqliteActivationDatabase,
} from "../src/db/activation-write.js";
import {
  checkManagedActivation,
  checkManagedActivationRace,
  holdActivationCommit,
  managedActivationFixture,
} from "./managed-activation-contract.js";
import {
  checkAccountActivation,
  checkAccountActivationRaces,
} from "./account-activation-contract.js";
import type { ActivationRace } from "./managed-activation-contract.js";

it.each(["flujo y rollback", "carreras", "consumo y rollback", "carreras de consumo"])(
  "activación administrada SQLite: %s",
  async (scenario) => {
    const dir = await mkdtemp(join(tmpdir(), "brixa-managed-activation-"));
    const url = "file:" + join(dir, "auth.db");
    const first = openSqlite({ url });
    try {
      const database = authDatabase(first);
      const openDatabase = sqliteActivationDatabase({ url });
      await migrateFixture(first, { migrationsFolder: "drizzle" });
      const fixture = await managedActivationFixture(database);

      if (scenario === "flujo y rollback") {
        await checkManagedActivation(fixture, openDatabase, (event, enabled) =>
          executeSql(
            first,
            enabled
              ? `CREATE TRIGGER reject_audit BEFORE INSERT ON audit_log_system WHEN NEW.event='${event}' BEGIN SELECT RAISE(ABORT, 'fixture'); END`
              : "DROP TRIGGER reject_audit",
          ),
        );
        return;
      }

      if (scenario === "consumo y rollback") {
        await checkAccountActivation(fixture, openDatabase, (event, enabled) =>
          executeSql(
            first,
            enabled
              ? `CREATE TRIGGER reject_consumption BEFORE INSERT ON audit_log_system WHEN NEW.event='${event}' BEGIN SELECT RAISE(ABORT, 'fixture'); END`
              : "DROP TRIGGER reject_consumption",
          ),
        );
        return;
      }

      const race: ActivationRace = async (start, contend, onBlocked) => {
        const { gated, ready, release } = holdActivationCommit(database);
        const busy = Promise.withResolvers<void>();
        const observeBusy = () => {
          const { database: other, close } = openDatabase();
          const observer = new Proxy(other, {
            get(target, key, receiver) {
              if (key !== "transaction") return Reflect.get(target, key, receiver);
              return async (operation: Parameters<typeof other.transaction>[0]) => {
                try {
                  return await target.transaction(operation);
                } catch (error) {
                  if (error instanceof Error && "code" in error && error.code === "SQLITE_BUSY") {
                    busy.resolve();
                  }
                  throw error;
                }
              };
            },
          });
          return { database: observer, close };
        };
        const firstWork = Promise.allSettled([
          start(() => ({ database: gated, close() {} }), gated),
        ]);
        const timeout = setTimeout(
          () => busy.reject(new Error("SQLite no observó SQLITE_BUSY")),
          3000,
        );
        // Instalar el manejador desde el principio, incluso si la primera operación falla.
        const paused = Promise.allSettled([busy.promise]);
        try {
          await Promise.race([
            ready,
            firstWork.then(() => {
              throw new Error("Primera transacción terminó antes de la barrera");
            }),
          ]);
          const secondWork = Promise.allSettled([contend(observeBusy, database)]);
          try {
            await Promise.race([
              busy.promise,
              secondWork.then(() => {
                throw new Error("Segunda transacción terminó sin SQLITE_BUSY");
              }),
            ]);
            onBlocked?.();
          } finally {
            release();
            await secondWork;
          }
          const [[winner], [contender]] = await Promise.all([firstWork, secondWork]);
          if (winner.status === "rejected") throw winner.reason;
          return [winner.value, contender];
        } finally {
          clearTimeout(timeout);
          busy.resolve();
          release();
          await Promise.all([firstWork, paused]);
        }
      };
      if (scenario === "carreras de consumo")
        await checkAccountActivationRaces(fixture, openDatabase, race);
      else await checkManagedActivationRace(fixture, race);
    } finally {
      first.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);

it("libera conexiones de lectura y revierte un COMMIT bloqueado sin repetir mutaciones", async () => {
  const dir = await mkdtemp(join(tmpdir(), "auth-cierre-"));
  const file = join(dir, "auth.db");
  const url = "file:" + file;
  const open = sqliteActivationDatabase({ url });
  const reader = openSqlite({ url });
  try {
    await migrateFixture(reader, { migrationsFolder: "drizzle" });
    reader.pragma("journal_mode=DELETE");
    reader.exec("BEGIN");
    reader.prepare("SELECT * FROM users").all();
    let calls = 0;
    const insert = async () =>
      withActivationWrite(open, async (tx) => {
        calls++;
        await tx.insert(users).values({
          id: randomUUID(),
          canonicalIdentifier: "fixture",
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      });
    await expect(insert()).rejects.toMatchObject({ code: "SQLITE_BUSY" });
    expect(calls).toBe(1);
    reader.exec("ROLLBACK");
    expect(reader.prepare("SELECT * FROM users").all()).toEqual([]);
    await insert();
    expect(calls).toBe(2);
  } finally {
    reader.close();
  }
  try {
    for (let i = 1; i <= 1000; i++) {
      const rows = await readActivation(open, (db) => db.select({ id: users.id }).from(users));
      expect(rows).toHaveLength(1);
      if (process.platform === "linux" && [10, 100, 1000].includes(i)) {
        for (const fd of readdirSync("/proc/self/fd")) {
          try {
            expect(readlinkSync("/proc/self/fd/" + fd)).not.toBe(file);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          }
        }
      }
    }
  } finally {
    await rm(dir, { recursive: true });
  }
});

it("rechaza una conexión Auth privada en memoria antes de abrir otra conexión", () => {
  const client = openSqlite({ url: ":memory:" });
  try {
    expect(() => authDatabase(client)).toThrow("directorio privado");
    expect(() => sqliteActivationDatabase({ url: ":memory:" })).toThrow("directorio privado");
  } finally {
    client.close();
  }
});
