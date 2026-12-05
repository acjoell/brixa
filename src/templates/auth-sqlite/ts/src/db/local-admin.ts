import { requirePersistentSqliteUrl, openSqlite } from "./sqlite-files.js";
import { authDatabase, type AuthDatabase } from "./activation-write.js";

export async function withSqliteAdministrator<T>(
  operation: (database: AuthDatabase) => Promise<T>,
) {
  try {
    process.loadEnvFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const url = requirePersistentSqliteUrl(process.env.DATABASE_URL);
  const client = openSqlite({ url });
  try {
    return await operation(authDatabase(client));
  } finally {
    client.close();
  }
}
