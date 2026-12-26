export async function apiRequest(path, method, expected, signal, body) {
  if (signal?.aborted) return { kind: "aborted" };

  const headers = { Accept: "application/json" };
  if (method !== "GET") headers["X-Requested-With"] = "XMLHttpRequest";
  if (body) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await globalThis.fetch(path, {
      method,
      mode: "same-origin",
      referrerPolicy: "same-origin",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      headers,
      signal,
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch {
    return { kind: signal?.aborted ? "aborted" : "communication" };
  }

  const { status } = response;
  if (expected.includes(status)) return { kind: "ok", data: response };
  if (status < 400 || status > 599) return { kind: "unexpected_response", status };

  return { kind: "http", status, retryAfter: response.headers.get("Retry-After") };
}

export async function readJson(response, signal) {
  const unexpected = { kind: "unexpected_response", status: response.status };
  if (
    response.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  ) {
    return unexpected;
  }

  try {
    const payload = await response.json();
    return signal?.aborted ? { kind: "aborted" } : { kind: "ok", data: payload };
  } catch (error) {
    if (signal?.aborted) return { kind: "aborted" };
    return error instanceof SyntaxError ? unexpected : { kind: "communication" };
  }
}
