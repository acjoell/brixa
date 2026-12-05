import { requirePersistentSqliteUrl, openSqlite } from "./sqlite-files.js";
import { authDatabase } from "./activation-write.js";

export async function withSqliteAdministrator(operation) {
  try {
    process.loadEnvFile();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const url = requirePersistentSqliteUrl(process.env.DATABASE_URL);
  const client = openSqlite({ url });
  try {
    return await operation(authDatabase(client));
  } finally {
    client.close();
  }
}
