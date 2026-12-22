import { changePassword, getSession, login, logout, renewSession } from './authClient.js'
import type { AuthResult } from './authClient.js'

type Identity = { userId: string }
type Failure = Exclude<AuthResult, { kind: 'ok' | 'aborted' }>

export type SessionState =
  | { status: 'checking' }
  | { status: 'authenticated'; identity: Identity; warningUntil?: number }
  | { status: 'unauthenticated'; passwordChanged?: boolean }
  | { status: 'error'; failure: Failure }

type OperationResult<T = undefined> = AuthResult<T> | { kind: 'busy' }

type PendingRequest = {
  controller: AbortController
  mutation: boolean
  previous: SessionState
}

function rejectedBeforeSessionChange(
  result: AuthResult,
): result is Extract<Failure, { kind: 'http' }> {
  return result.kind === 'http' && [400, 401, 403, 429, 503].includes(result.status)
}

export function createSessionActions(onState: (state: SessionState, required: boolean) => void) {
  let state: SessionState = { status: 'checking' }
  let active: PendingRequest | undefined
  let started = false
  let required = false
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined

  function cancelCheck() {
    globalThis.clearTimeout(timer)
    timer = undefined
  }

  function schedule(remainingMs: number, renewable: boolean) {
    if (!started || !required) return
    const warn = renewable && remainingMs <= 120_000
    const delay = renewable && !warn ? remainingMs - 120_000 : remainingMs
    // Passive checks at the warning boundary and at expiry also see activity in other tabs.
    timer = globalThis.setTimeout(
      () => {
        if (!required || state.status !== 'authenticated' || active) return
        const check = begin(false, true)
        if (check.kind === 'started') void verify(check.request)
      },
      Math.min(delay, 2_147_483_647),
    )
    return warn ? Date.now() + remainingMs : undefined
  }

  function publish(next: SessionState) {
    state = next
    if (started) onState(next, required)
  }

  function begin(mutation: boolean, background = false) {
    if (!started) return { kind: 'aborted' } as const
    // A cancelled POST may already have reached the server. Do not overlap cookie mutations.
    if (
      active?.mutation ||
      (mutation && (state.status === 'checking' || state.status === 'error'))
    ) {
      return { kind: 'busy' } as const
    }

    const superseded = active
    const request = {
      controller: new globalThis.AbortController(),
      mutation,
      previous: superseded?.previous ?? state,
    }
    active = request
    superseded?.controller.abort()
    cancelCheck()
    if (!background) publish({ status: 'checking' })
    return { kind: 'started', request } as const
  }

  function finish(next: SessionState) {
    active = undefined
    publish(next)
  }

  async function verify(
    request: PendingRequest,
    logoutFailure?: Failure,
    renew = false,
  ): Promise<AuthResult<Identity>> {
    const result = await (renew ? renewSession : getSession)(request.controller.signal)
    if (request !== active) return { kind: 'aborted' }

    if (result.kind === 'ok') {
      const { userId, remainingMs, renewable } = result.data
      const identity = { userId }
      if (logoutFailure) finish({ status: 'error', failure: logoutFailure })
      else {
        const warningUntil = schedule(remainingMs, renewable)
        finish({ status: 'authenticated', identity, ...(warningUntil ? { warningUntil } : {}) })
      }
      return { kind: 'ok', data: identity }
    } else if (result.kind === 'http' && result.unauthorized === 'no_session') {
      finish({ status: 'unauthenticated' })
    } else if (result.kind === 'aborted') {
      finish(request.previous)
    } else {
      finish({ status: 'error', failure: result })
    }
    return result
  }

  async function retry(): Promise<OperationResult<Identity>> {
    const operation = begin(false)
    return operation.kind === 'started' ? verify(operation.request) : operation
  }

  async function signIn(input: Parameters<typeof login>[0]): Promise<OperationResult<Identity>> {
    const operation = begin(true)
    if (operation.kind !== 'started') return operation

    const { request } = operation
    const result = await login(input, request.controller.signal)
    if (request !== active) return { kind: 'aborted' }
    if (result.kind === 'ok') return verify(request)

    if (rejectedBeforeSessionChange(result)) {
      finish(request.previous)
    } else {
      // A lost or unexpected response cannot tell us whether the cookie changed.
      await verify(request)
    }
    return result
  }

  async function signOut(): Promise<OperationResult> {
    const operation = begin(true)
    if (operation.kind !== 'started') return operation

    const { request } = operation
    const result = await logout(request.controller.signal)
    if (request !== active) return { kind: 'aborted' }
    if (result.kind === 'ok' || (result.kind === 'http' && result.unauthorized === 'no_session')) {
      finish({ status: 'unauthenticated' })
      return { kind: 'ok', data: undefined }
    }
    if (rejectedBeforeSessionChange(result)) {
      finish({ status: 'error', failure: result })
    } else {
      await verify(request, result.kind === 'aborted' ? { kind: 'communication' } : result)
    }
    return result
  }

  async function updatePassword(
    input: Parameters<typeof changePassword>[0],
  ): Promise<OperationResult> {
    if (!required || state.status !== 'authenticated') return { kind: 'busy' }
    const operation = begin(true, true)
    if (operation.kind !== 'started') return operation
    const { request } = operation
    const result = await changePassword(input, request.controller.signal)
    if (result.kind === 'ok') {
      finish({ status: 'unauthenticated', passwordChanged: true })
    } else {
      // A 401 can mean an incorrect password or an invalid session. Never replay the POST.
      await verify(request)
    }
    return result
  }

  async function renew(): Promise<OperationResult<Identity>> {
    if (!required || state.status !== 'authenticated' || !state.warningUntil || active)
      return { kind: 'busy' }
    const operation = begin(true, true)
    return operation.kind === 'started' ? verify(operation.request, undefined, true) : operation
  }

  function suspend() {
    cancelCheck()
    const pending = active
    if (!pending || pending.mutation) return
    active = undefined
    pending.controller.abort()
    state = pending.previous
  }

  return {
    start() {
      started = true
    },
    stop() {
      started = false
      suspend()
    },
    setRequired(next: boolean) {
      required = next
      if (next && !active?.mutation) return retry()
      if (!next) suspend()
      publish(state)
    },
    retry,
    renew,
    updatePassword,
    login: signIn,
    logout: signOut,
  }
}
