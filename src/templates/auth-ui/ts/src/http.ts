export type HttpResult<T, Detail = unknown> =
  | { kind: 'ok'; data: T }
  | ({
      kind: 'http'
      status: number
      retryAfter: string | null
    } & Detail)
  | { kind: 'communication' }
  | { kind: 'unexpected_response'; status: number }
  | { kind: 'aborted' }

export async function apiRequest(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  expected: number[],
  signal?: AbortSignal,
  body?: object,
): Promise<HttpResult<Response>> {
  if (signal?.aborted) return { kind: 'aborted' }

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (method !== 'GET') headers['X-Requested-With'] = 'XMLHttpRequest'
  if (body) headers['Content-Type'] = 'application/json'

  let response: Response
  try {
    response = await globalThis.fetch(path, {
      method,
      mode: 'same-origin',
      referrerPolicy: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers,
      signal,
      ...(body && { body: JSON.stringify(body) }),
    })
  } catch {
    return { kind: signal?.aborted ? 'aborted' : 'communication' }
  }

  const { status } = response
  if (expected.includes(status)) return { kind: 'ok', data: response }
  if (status < 400 || status > 599) return { kind: 'unexpected_response', status }

  return { kind: 'http', status, retryAfter: response.headers.get('Retry-After') }
}

export async function readJson(
  response: Response,
  signal?: AbortSignal,
): Promise<HttpResult<unknown>> {
  const unexpected = { kind: 'unexpected_response', status: response.status } as const
  if (
    response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  ) {
    return unexpected
  }

  try {
    const payload: unknown = await response.json()
    return signal?.aborted ? { kind: 'aborted' } : { kind: 'ok', data: payload }
  } catch (error) {
    if (signal?.aborted) return { kind: 'aborted' }
    return error instanceof SyntaxError ? unexpected : { kind: 'communication' }
  }
}
