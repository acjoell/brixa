import type { openSqlite } from "./sqlite-files.js";
import { authDatabase } from "./activation-write.js";
import { synchronizeCatalog } from "../rbac/authority.js";

type Client = ReturnType<typeof openSqlite>;

export function checkInstallation(client: Client) {
  const { count } = client
    .prepare(
      "SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('users','rbac_permissions','__drizzle_migrations')",
    )
    .get() as { count: number };
  if (count === 0) return;
  if (
    count !== 3 ||
    !client.prepare("SELECT 1 FROM __drizzle_migrations WHERE created_at = ?").get(1797485412996)
  )
    throw new Error("No se admite convertir una instalación Auth a RBAC.");
}

export async function synchronize(client: Client) {
  await synchronizeCatalog(authDatabase(client));
}
