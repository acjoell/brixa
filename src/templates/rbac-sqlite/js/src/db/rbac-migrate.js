import { authDatabase } from "./activation-write.js";
import { synchronizeCatalog } from "../rbac/authority.js";

export function checkInstallation(client) {
  const { count } = client
    .prepare(
      "SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('users','rbac_permissions','__drizzle_migrations')",
    )
    .get();
  if (count === 0) return;
  if (
    count !== 3 ||
    !client.prepare("SELECT 1 FROM __drizzle_migrations WHERE created_at = ?").get(1797485412996)
  )
    throw new Error("No se admite convertir una instalación Auth a RBAC.");
}

export async function synchronize(client) {
  await synchronizeCatalog(authDatabase(client));
}
