import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { apiRequest, readJson } from '../../http.js'
import { useAppContent } from '../../useAppContent.tsx'
import { PasswordField } from './AuthForm.tsx'
import messages from './google.json'

const root = '/api/auth/google/'
const button =
  'min-h-12 cursor-pointer rounded-lg border border-control bg-canvas px-4 text-sm font-semibold text-heading disabled:opacity-70'

function useLabels() {
  const { t } = useAppContent()
  return (key: keyof typeof messages) => t(`auth.google.${key}`, messages[key])
}

export function PasswordHint() {
  const label = useLabels()
  return <p className="text-sm text-muted">{label('hint')}</p>
}

async function start(body: object, endpoint = 'start') {
  const res = await apiRequest(root + endpoint, 'POST', [200], undefined, body)
  if (res.kind !== 'ok') return false
  const result = await readJson(res.data)
  if (result.kind !== 'ok') return false
  const data = result.data
  if (
    !data ||
    typeof data !== 'object' ||
    !('url' in data) ||
    typeof data.url !== 'string' ||
    !data.url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?')
  )
    return false
  globalThis.location.assign(data.url)
  return true
}

export function GoogleEnrollment({ token, recovery }: { token: string; recovery: boolean }) {
  const label = useLabels()
  const [state, setState] = useState<'pending' | 'error'>()
  async function proceed() {
    setState('pending')
    if (!(await start({ purpose: recovery ? 'recovery' : 'activation', token }))) setState('error')
  }
  return (
    <>
      <button
        type="button"
        className={button}
        disabled={state === 'pending'}
        onClick={() => void proceed()}
      >
        {label(recovery ? 'reenroll' : 'activate')}
      </button>
      {state && <span role="status">{label(state)}</span>}
    </>
  )
}
export function GoogleLogin({ endpoint }: { endpoint?: string }) {
  const label = useLabels()
  const result = new globalThis.URLSearchParams(useLocation().search).get('signin')
  const [state, setState] = useState<'pending' | 'error'>()
  const notice =
    state ??
    (endpoint
      ? undefined
      : result === 'ready'
        ? 'ready'
        : result === 'linked' || result === 'removed'
          ? 'again'
          : result === 'cancelled' || result === 'error'
            ? result
            : undefined)
  async function login() {
    setState('pending')
    if (!(await start({ purpose: endpoint ?? 'login' }, endpoint))) setState('error')
  }
  return (
    <>
      <button
        type="button"
        disabled={state === 'pending'}
        className={button}
        onClick={() => void login()}
      >
        {label(endpoint ? (endpoint as keyof typeof messages) : 'login')}
      </button>
      {notice && <span role={notice === 'error' ? 'alert' : 'status'}>{label(notice)}</span>}
    </>
  )
}

export function GoogleSettings() {
  const label = useLabels()
  const { search } = useLocation()
  const notice =
    search === '?signin=cancelled' ? 'cancelled' : search === '?signin=error' ? 'error' : undefined
  const [mode, setMode] = useState<
    'first' | 'newPassword' | 'link' | 'remove' | 'unavailable' | 'error'
  >()
  const [state, setState] = useState<'pending' | 'error'>()
  useEffect(() => {
    const controller = new globalThis.AbortController()
    const { signal } = controller
    async function check() {
      const res = await apiRequest(root + 'status', 'GET', [200], signal)
      const json = res.kind === 'ok' ? await readJson(res.data, signal) : res
      if (signal.aborted) return
      const data = json.kind === 'ok' && json.data
      if (
        !data ||
        typeof data !== 'object' ||
        !('available' in data) ||
        !('linked' in data) ||
        typeof data.linked !== 'boolean'
      )
        return setMode('error')
      setMode(
        data.available === true
          ? 'local' in data && !data.local
            ? search === '?signin=first'
              ? 'newPassword'
              : 'first'
            : data.linked
              ? 'remove'
              : 'link'
          : 'unavailable',
      )
    }
    void check()
    return () => controller.abort()
  }, [search])
  async function submit(password: string) {
    setState('pending')
    if (mode === 'newPassword') {
      const res = await apiRequest(root + 'first-password', 'POST', [204], undefined, { password })
      if (res.kind === 'ok') return globalThis.location.replace('/login?signin=ready')
    } else if (mode === 'link') {
      if (await start({ purpose: 'link', password })) return
    } else if (mode === 'remove') {
      const res = await apiRequest(root + 'remove', 'POST', [204], undefined, { password })
      if (res.kind === 'ok') return globalThis.location.replace('/login?signin=removed')
    }
    setState('error')
  }
  if (mode === 'first')
    return (
      <>
        <button
          className={button}
          disabled={state === 'pending'}
          type="button"
          onClick={() => {
            setState('pending')
            void start({ purpose: 'first' }).then((ok) => {
              if (!ok) setState('error')
            })
          }}
        >
          {label('first')}
        </button>
        {(state || notice) && <p role="status">{label(state ?? notice ?? 'pending')}</p>}
      </>
    )
  if (mode === 'unavailable') return null
  if (!mode || mode === 'error') return <p role="status">{label(mode ?? notice ?? 'pending')}</p>
  return (
    <form
      method="post"
      className="mt-5 grid gap-3 border-t border-line pt-4"
      aria-label={label(mode)}
      onSubmit={(event) => {
        event.preventDefault()
        if (state === 'pending') return
        const input = event.currentTarget.elements.namedItem('password')
        if (input instanceof globalThis.HTMLInputElement) {
          void submit(input.value)
          input.value = ''
        }
      }}
    >
      {notice && !state && <p role="status">{label(notice)}</p>}
      <p className="text-sm text-muted">
        {label(mode === 'newPassword' ? 'firstHint' : 'warning')}
      </p>
      <PasswordField
        name="password"
        autoComplete={mode === 'newPassword' ? 'new-password' : 'current-password'}
        label={label(mode === 'newPassword' ? 'newPassword' : 'password')}
        showLabel={label('show')}
        hideLabel={label('hide')}
      />
      <button type="submit" disabled={state === 'pending'} className={button}>
        {label(mode)}
      </button>
      {state && <span role={state === 'error' ? 'alert' : 'status'}>{label(state)}</span>}
    </form>
  )
}
