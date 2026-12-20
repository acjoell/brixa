import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";
import { authDatabase, sqliteActivationDatabase } from "../src/db/activation-write.js";
import { openSqlite } from "../src/db/sqlite-files.js";
import { migrateFixture } from "./sqlite-fixture.js";
import { checkPermissionHttp } from "./permission-http-contract.js";

// El presupuesto incluye ambos transportes y cientos de escrituras en disco.
it("RBAC HTTP SQLite en archivo", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brixa-http-"));
  const url = "file:" + join(directory, "auth.db");
  const client = openSqlite({ url });
  try {
    await migrateFixture(client, { migrationsFolder: "drizzle" });
    const db = authDatabase(client);
    const closed = openSqlite({ url });
    const unavailable = authDatabase(closed);
    closed.close();
    await checkPermissionHttp(db, db, sqliteActivationDatabase({ url }), unavailable);
  } finally {
    client.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 45_000);
