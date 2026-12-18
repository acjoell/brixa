import { client, db } from "./client.js";
import { checkCatalog } from "../rbac/state.js";

export async function checkRbacStartup() {
  client.exec("BEGIN");
  try {
    await checkCatalog(db);
  } finally {
    client.exec("ROLLBACK");
  }
}
