export const userIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  const failure = { kind: "http", status, retryAfter: response.headers.get("Retry-After") };
  if ((path === "/api/auth/activate" || path === "/api/auth/password") && status === 400) {
    const result = await readJson(response, signal);
    if (result.kind === "aborted" || result.kind === "communication") return result;
    if (result.kind === "ok" && isObject(result.data) && result.data.code === "PASSWORD_POLICY")
      return { ...failure, code: "PASSWORD_POLICY" };
  }
  return failure;
}

async function request(operation, signal, body) {
  const session = operation === "session";
  const responseResult = await apiRequest(
    `/api/auth/${operation}`,
    session ? "GET" : "POST",
    [session || operation === "session/renew" || operation === "activate/validate" ? 200 : 204],
    signal,
    body,
  );
  if (responseResult.kind !== "http") return responseResult;
  const failure = responseResult;
  const { status } = failure;
  if (
    status !== 401 ||
    operation === "password" ||
    operation === "activate" ||
    operation === "activate/validate"
  )
    return failure;
  return {
    ...failure,
    unauthorized: operation === "login" ? "invalid_credentials" : "no_session",
  };
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

export function getSession(signal) {
  return sessionRequest("session", signal);
}

export function renewSession(signal) {
  return sessionRequest("session/renew", signal);
}

async function sessionRequest(operation, signal) {
  const result = await request(operation, signal);
  if (result.kind !== "ok") return result;
  const parsed = await readJson(result.data, signal);
  if (parsed.kind !== "ok") return parsed;
  const payload = parsed.data;

  if (
    !isObject(payload) ||
    Object.keys(payload).length !== 1 ||
    typeof payload.userId !== "string" ||
    !userIdPattern.test(payload.userId)
  ) {
    return { kind: "unexpected_response", status: result.data.status };
  }
  const timestamp = (name) => {
    const raw = result.data.headers.get("X-Session-" + name);
    return raw && /^\d+$/.test(raw) ? Number(raw) : NaN;
  };
  const now = timestamp("Now");
  const idle = timestamp("Idle-Expires-At");
  const absolute = timestamp("Absolute-Expires-At");
  if (![now, idle, absolute].every(Number.isSafeInteger) || idle <= now || idle > absolute)
    return { kind: "unexpected_response", status: result.data.status };
  return {
    kind: "ok",
    data: { userId: payload.userId, remainingMs: idle - now, renewable: idle < absolute },
  };
}

async function mutate(operation, signal, body) {
  const result = await request(operation, signal, body);
  return result.kind === "ok" ? { kind: "ok", data: undefined } : result;
}

export function login({ email, password }, signal) {
  return mutate("login", signal, { email, password });
}

export function changePassword({ currentPassword, newPassword }, signal) {
  return mutate("password", signal, { currentPassword, newPassword });
}

export function logout(signal) {
  return mutate("logout", signal);
}

export function activate({ token, password }, signal) {
  return mutate("activate", signal, { token, password });
}

export async function validateActivation(token, signal) {
  const result = await request("activate/validate", signal, { token });
  if (result.kind !== "ok") return result;
  const parsed = await readJson(result.data, signal);
  if (parsed.kind !== "ok") return parsed;

  const body = parsed.data;
  const policy = isObject(body) && Object.keys(body).length === 1 ? body.passwordPolicy : undefined;
  if (isObject(policy) && Object.keys(policy).length === 3) {
    const { minLength, maxLength, maxBytes } = policy;
    if (
      typeof minLength === "number" &&
      Number.isInteger(minLength) &&
      minLength >= 8 &&
      typeof maxLength === "number" &&
      Number.isInteger(maxLength) &&
      minLength <= maxLength &&
      maxLength <= 128 &&
      maxBytes === 512
    )
      return { kind: "ok", data: { minLength, maxLength, maxBytes } };
  }
  return { kind: "unexpected_response", status: result.data.status };
}
