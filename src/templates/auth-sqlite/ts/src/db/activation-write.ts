import { openSqlite, requirePersistentSqliteUrl } from "./sqlite-files.js";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { and, eq } from "drizzle-orm";
import { setTimeout } from "node:timers/promises";
import type { db } from "./client.js";
import * as schema from "./schema.js";

export { isInitialAdministrator as hasActivationAuthority } from "../auth/initial-administrator.js";

type Write = Pick<typeof db, "select" | "insert" | "update" | "delete">;
export type AuthDatabase = Write & {
  transaction<T>(operation: (tx: Write) => Promise<T>): Promise<T>;
};
export type ActivationDatabase = () => { database: AuthDatabase; close: () => void };

export function authDatabase(
  client: ReturnType<typeof openSqlite>,
  exclusive = false,
): AuthDatabase {
  if (client.memory) requirePersistentSqliteUrl(":memory:");
  const database = drizzle(client, { schema });
  return {
    select: database.select.bind(database),
    insert: database.insert.bind(database),
    update: database.update.bind(database),
    delete: database.delete.bind(database),
    async transaction(operation) {
      if (!exclusive)
        return withActivationWrite(
          sqliteActivationDatabase({ url: pathToFileURL(client.name).href }),
          operation,
        );
      client.exec("BEGIN IMMEDIATE");
      try {
        const result = await operation(database);
        client.exec("COMMIT");
        return result;
      } catch (error) {
        if (client.inTransaction) client.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

export function sqliteActivationDatabase(config: { url: string | undefined }): ActivationDatabase {
  const url = requirePersistentSqliteUrl(config.url);
  return () => {
    const client = openSqlite({ url }, false);
    return { database: authDatabase(client, true), close: () => client.close() };
  };
}

export async function withActivationWrite<T>(
  openDatabase: ActivationDatabase,
  operation: (tx: Write) => Promise<T>,
): Promise<T> {
  // Solo se reintenta antes de entrar al callback, con una conexión nueva.
  for (let retry = 0; ; retry++) {
    const { database, close } = openDatabase();
    let started = false;
    try {
      return await database.transaction(async (tx) => {
        started = true;
        return operation(tx);
      });
    } catch (error) {
      if (
        started ||
        retry >= 10 ||
        !(error instanceof Error) ||
        !("code" in error) ||
        error.code !== "SQLITE_BUSY"
      )
        throw error;
    } finally {
      close();
    }
    await setTimeout(20);
  }
}

export async function lockAccount(tx: Pick<Write, "select">, userId: string) {
  const { users } = schema;
  const [user] = await tx
    .select({
      status: users.status,
      recoveryMethod: users.recoveryMethod,
      passwordHash: users.passwordHash,
      canonicalIdentifier: users.canonicalIdentifier,
    })
    .from(users)
    .where(eq(users.id, userId));
  return user;
}

export async function lockActivationUser(tx: Pick<Write, "select">, userId: string) {
  return (await lockAccount(tx, userId))?.status;
}

export async function readActivation<T>(
  openDatabase: ActivationDatabase,
  read: (connection: Pick<Write, "select">) => Promise<T>,
): Promise<T> {
  const { database, close } = openDatabase();
  try {
    return await read(database);
  } finally {
    close();
  }
}

export async function lockActivationToken(
  tx: Pick<Write, "select">,
  userId: string,
  digest: string,
) {
  const { activationTokens } = schema;
  const [token] = await tx
    .select({ status: activationTokens.status, expiresAt: activationTokens.expiresAt })
    .from(activationTokens)
    .where(and(eq(activationTokens.userId, userId), eq(activationTokens.tokenDigest, digest)));
  return token;
}
