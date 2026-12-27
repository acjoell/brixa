import { apiRequest, readJson } from "../../http.js";
export async function start(body, endpoint = "start") {
  const res = await apiRequest("/api/auth/google/" + endpoint, "POST", [200], undefined, body);
  if (res.kind !== "ok") return false;
  const result = await readJson(res.data);
  if (result.kind !== "ok") return false;
  const data = result.data;
  if (
    !data ||
    typeof data !== "object" ||
    !("url" in data) ||
    typeof data.url !== "string" ||
    !data.url.startsWith("https://accounts.google.com/o/oauth2/v2/auth?")
  )
    return false;
  globalThis.location.assign(data.url);
  return true;
}
