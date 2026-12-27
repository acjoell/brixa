import { apiRequest as send, readJson } from '../../http.js'
import type { HttpResult } from '../../http.js'

export { readJson }

export type AuthResult<T = undefined> = HttpResult<
  T,
  {
    unauthorized?: 'invalid_credentials' | 'no_session'
    code?: 'PASSWORD_POLICY'
  }
>

type PostOperation =
  | 'password'
  | 'session/renew'
  | 'login'
  | 'logout'
  | 'recovery/validate'
  | 'recovery/complete'
  | 'activate'
  | 'activate/validate'
type LoginInput = { email: string; password: string }
type ActivationInput = { token: string; password: string }
type PasswordInput = { currentPassword: string; newPassword: string }
type PostBody = PasswordInput | LoginInput | { token: string } | ActivationInput
type Session = { userId: string; remainingMs: number; renewable: boolean }
export type PasswordPolicy = { minLength: number; maxLength: number; maxBytes: number }

export const userIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Mantiene el contrato anterior para quienes importan desde Auth.
export async function apiRequest(...args: Parameters<typeof send>): Promise<AuthResult<Response>> {
  const [path, method, expected, signal, body] = args
  if (
    (path !== '/api/auth/recovery/complete' &&
      path !== '/api/auth/activate' &&
      path !== '/api/auth/password') ||
    expected.includes(400)
  )
    return send(...args)

  const response = await send(path, method, [...expected, 400], signal, body)
  if (response.kind !== 'ok' || response.data.status !== 400) return response
  const failure = {
    kind: 'http',
    status: 400,
    retryAfter: response.data.headers.get('Retry-After'),
  } as const
  const result = await readJson(response.data, signal)
  if (result.kind === 'aborted' || result.kind === 'communication') return result
  if (result.kind === 'ok' && isObject(result.data) && result.data.code === 'PASSWORD_POLICY')
    return { ...failure, code: 'PASSWORD_POLICY' }
  return failure
}

async function request(
  operation: 'session' | PostOperation,
  signal?: AbortSignal,
  body?: PostBody,
): Promise<AuthResult<Response>> {
  const session = operation === 'session'
  const responseResult = await apiRequest(
    `/api/auth/${operation}`,
    session ? 'GET' : 'POST',
    [
      session ||
      operation === 'recovery/validate' ||
      operation === 'session/renew' ||
      operation === 'activate/validate'
        ? 200
        : 204,
      // @@INSERT:challengeStatus@@
    ],
    signal,
    body,
  )
  // @@INSERT:challenge@@
  if (responseResult.kind !== 'http') return responseResult
  const failure = responseResult
  const { status } = failure
  if (
    status !== 401 ||
    operation === 'password' ||
    operation === 'activate' ||
    operation === 'activate/validate'
  )
    return failure
  return {
    ...failure,
    unauthorized: operation === 'login' ? 'invalid_credentials' : 'no_session',
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function getSession(signal?: AbortSignal) {
  return sessionRequest('session', signal)
}

export function renewSession(signal?: AbortSignal) {
  return sessionRequest('session/renew', signal)
}

async function sessionRequest(
  operation: 'session' | 'session/renew',
  signal?: AbortSignal,
): Promise<AuthResult<Session>> {
  const result = await request(operation, signal)
  if (result.kind !== 'ok') return result
  const parsed = await readJson(result.data, signal)
  if (parsed.kind !== 'ok') return parsed
  const payload = parsed.data

  if (
    !isObject(payload) ||
    Object.keys(payload).length !== 1 ||
    typeof payload.userId !== 'string' ||
    !userIdPattern.test(payload.userId)
  ) {
    return { kind: 'unexpected_response', status: result.data.status }
  }
  const timestamp = (name: string) => {
    const raw = result.data.headers.get('X-Session-' + name)
    return raw && /^\d+$/.test(raw) ? Number(raw) : NaN
  }
  const now = timestamp('Now')
  const idle = timestamp('Idle-Expires-At')
  const absolute = timestamp('Absolute-Expires-At')
  if (![now, idle, absolute].every(Number.isSafeInteger) || idle <= now || idle > absolute)
    return { kind: 'unexpected_response', status: result.data.status }
  return {
    kind: 'ok',
    data: { userId: payload.userId, remainingMs: idle - now, renewable: idle < absolute },
  }
}

async function mutate(
  operation: PostOperation,
  signal?: AbortSignal,
  body?: PostBody,
): Promise<AuthResult> {
  const result = await request(operation, signal, body)
  return result.kind === 'ok' ? { kind: 'ok', data: undefined } : result
}

export function login({ email, password }: LoginInput, signal?: AbortSignal): Promise<AuthResult> {
  return mutate('login', signal, { email, password })
}

export function changePassword(
  { currentPassword, newPassword }: PasswordInput,
  signal?: AbortSignal,
) {
  return mutate('password', signal, { currentPassword, newPassword })
}

export function logout(signal?: AbortSignal): Promise<AuthResult> {
  return mutate('logout', signal)
}

export function activate(
  { token, password }: ActivationInput,
  signal?: AbortSignal,
  recovery = false,
): Promise<AuthResult> {
  return mutate(recovery ? 'recovery/complete' : 'activate', signal, { token, password })
}

export async function validateActivation(
  token: string,
  signal?: AbortSignal,
  recovery = false,
): Promise<AuthResult<PasswordPolicy & { external?: boolean }>> {
  const result = await request(recovery ? 'recovery/validate' : 'activate/validate', signal, {
    token,
  })
  if (result.kind !== 'ok') return result
  const parsed = await readJson(result.data, signal)
  if (parsed.kind !== 'ok') return parsed

  const body = parsed.data
  if (
    !isObject(body) ||
    Object.keys(body).length !== (recovery ? 2 : 1) ||
    (recovery && typeof body.external !== 'boolean')
  )
    return { kind: 'unexpected_response', status: 200 }
  const policy = body.passwordPolicy
  if (isObject(policy) && Object.keys(policy).length === 3) {
    const { minLength, maxLength, maxBytes } = policy
    if (
      typeof minLength === 'number' &&
      Number.isInteger(minLength) &&
      minLength >= 8 &&
      typeof maxLength === 'number' &&
      Number.isInteger(maxLength) &&
      minLength <= maxLength &&
      maxLength <= 128 &&
      maxBytes === 512
    )
      return {
        kind: 'ok',
        data: {
          minLength,
          maxLength,
          maxBytes,
          ...(recovery ? { external: body.external === true } : {}),
        },
      }
  }
  return { kind: 'unexpected_response', status: result.data.status }
}
