import { isInitialAdministrator } from "../auth/initial-administrator.js";
import type { AuthDatabase } from "./activation-write.js";
export type { AuthDatabase } from "./activation-write.js";

export type SessionWrite = Pick<AuthDatabase, "select" | "insert" | "update" | "delete">;

export function withSessionWrite<T>(
  database: AuthDatabase,
  _userId: string,
  _hash: string | null,
  operation: (tx: SessionWrite) => Promise<T>,
) {
  return database.transaction(operation);
}

export const lockSession: (connection: Pick<AuthDatabase, "select">, hash: string) => void = () => {
  // BEGIN IMMEDIATE ya reserva la escritura de la BD.
};

export { isInitialAdministrator as lockInitialAdministrator };
