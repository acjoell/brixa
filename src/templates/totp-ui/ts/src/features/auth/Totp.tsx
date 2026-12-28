import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useLocation } from 'react-router'
import { apiRequest, readJson } from '../../http.js'
import { useAppContent } from '../../useAppContent.tsx'
import { PasswordField } from './AuthForm.tsx'
import { SessionPanel } from './SessionNotice.tsx'
import messages from './totp.json'

const endpoint = '/api/auth/totp'
const button =
  'min-h-11 cursor-pointer rounded-lg border border-solid border-control bg-canvas px-3 py-2 text-heading disabled:opacity-60'
const input =
  'mt-1 block box-border min-h-12 w-full rounded-lg border border-solid border-control bg-canvas px-3 text-base text-heading'
type Action =
  'setup' | 'replace' | 'disable' | 'regenerate' | 'confirm' | 'verify' | 'restore' | 'emergency'
type Props = { local: boolean; reauthenticate?: () => Promise<boolean> }
function useLabels() {
  const { t } = useAppContent()
  return (key: keyof typeof messages) => t(('auth.totp.' + key) as `auth.${string}`, messages[key])
}
function useStatus() {
  const [state, set] = useState<'enabled' | 'disabled' | 'error'>()
  useEffect(() => {
    const c = new globalThis.AbortController()
    async function load() {
      const res = await apiRequest(endpoint, 'GET', [200], c.signal)
      const json = res.kind === 'ok' ? await readJson(res.data, c.signal) : res
      if (c.signal.aborted) return
      const data = json.kind === 'ok' && json.data
      set(
        data && typeof data === 'object' && 'enabled' in data && typeof data.enabled === 'boolean'
          ? data.enabled
            ? 'enabled'
            : 'disabled'
          : 'error',
      )
    }
    void load()
    return () => c.abort()
  }, [])
  return state
}

function Code() {
  const label = useLabels()
  return (
    <label>
      {label('code')}
      <input
        name="code"
        className={input}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        required
        maxLength={6}
      />
    </label>
  )
}

export function RecoveryCode() {
  const status = useStatus()
  return status === 'enabled' ? <Code /> : null
}

function Codes({ values }: { values: string[] }) {
  const label = useLabels()
  const ref = useRef<HTMLDialogElement>(null)
  const [notice, set] = useState<'copied' | 'manual'>()
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const text = values.join('\n')
  const leave = () => globalThis.location.replace('/login')
  return (
    <dialog
      ref={ref}
      aria-labelledby="codes-title"
      className="box-border w-full max-w-sm rounded-xl border border-line bg-panel p-5 text-heading backdrop:bg-black/60"
      onCancel={(e) => e.preventDefault()}
    >
      <h2 id="codes-title">{label('codes')}</h2>
      <p>{label('store')}</p>
      <textarea
        aria-label={label('codes')}
        readOnly
        className={input + ' font-mono text-sm'}
        rows={10}
        value={text}
        onFocus={(e) => e.target.select()}
      />
      <div className="mt-3 grid gap-3">
        <button
          type="button"
          className={button}
          onClick={async () => {
            try {
              await globalThis.navigator.clipboard.writeText(text)
              set('copied')
            } catch {
              set('manual')
            }
          }}
        >
          {label('copy')}
        </button>
        {notice && <span role="status">{label(notice)}</span>}
        <button type="button" className={button} onClick={leave}>
          {label('saved')}
        </button>
      </div>
    </dialog>
  )
}

export function TotpSettings(props: Props) {
  const status = useStatus(),
    label = useLabels()
  return (
    <section aria-labelledby="totp-heading" className="grid gap-3 border-t border-line pt-4">
      <h2 id="totp-heading" className="m-0 text-lg">
        {label('title')}
      </h2>
      <p role="status" className="m-0 text-muted">
        {label(status ?? 'busy')}
      </p>
      {(status === 'enabled' || status === 'disabled') && (
        <Flow {...props} enabled={status === 'enabled'} />
      )}
    </section>
  )
}
export function TotpChallenge() {
  const label = useLabels()
  return (
    <SessionPanel title={label('title')}>
      <div className="mt-4">
        <Flow local={false} />
      </div>
    </SessionPanel>
  )
}

function Flow({ enabled, local, reauthenticate }: Props & { enabled?: boolean }) {
  const label = useLabels(),
    { search } = useLocation()
  const settings = enabled !== undefined
  const [action, setAction] = useState<Action | undefined>(
    settings ? undefined : search === '?enroll' ? 'emergency' : 'verify',
  )
  const [seed, setSeed] = useState('')
  const [uri, setUri] = useState('')
  const [codes, setCodes] = useState<string[]>()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false)
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    if (!seed) return
    const timer = globalThis.setTimeout(() => {
      setSeed('')
      setUri('')
      setExpired(true)
    }, 300000)
    return () => globalThis.clearTimeout(timer)
  }, [seed])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const data = new globalThis.FormData(e.currentTarget)
    e.currentTarget.reset()
    setBusy(true)
    setError(false)
    const result = await apiRequest(endpoint, 'POST', [200, 202, 204], undefined, {
      action,
      ...Object.fromEntries(data),
      ...(settings && action !== 'confirm' ? { confirmed: true } : {}),
    })
    if (result.kind === 'ok') {
      if (result.data.status === 204)
        return globalThis.location.replace(action === 'verify' ? '/app' : '/login')
      const json = await readJson(result.data)
      const payload = json.kind === 'ok' && json.data
      if (payload && typeof payload === 'object') {
        if (
          'codes' in payload &&
          Array.isArray(payload.codes) &&
          payload.codes.length === 10 &&
          payload.codes.every((x) => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x))
        ) {
          setSeed('')
          setUri('')
          setCodes(payload.codes)
          return
        }
        if (
          'seed' in payload &&
          typeof payload.seed === 'string' &&
          /^[A-Z2-7]{32}$/.test(payload.seed)
        ) {
          setAction('confirm')
          setSeed(payload.seed)
          if (
            'uri' in payload &&
            typeof payload.uri === 'string' &&
            payload.uri.startsWith('otpauth://totp/')
          )
            setUri(payload.uri)
          setBusy(false)
          return
        }
      }
    }
    setBusy(false)
    setError(true)
  }
  async function cancel() {
    if (!settings || seed)
      await apiRequest(endpoint, 'POST', [204], undefined, { action: 'cancel' })
    globalThis.location.replace(settings ? '/app/account' : '/login')
  }
  if (codes) return <Codes values={codes} />
  if (expired)
    return (
      <button type="button" className={button} onClick={() => void cancel()}>
        {label('expired')}
      </button>
    )
  if (!action) {
    if (!local && search !== '?totp=verified' && reauthenticate)
      return (
        <>
          <button
            className={button}
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              if (!(await reauthenticate())) {
                setBusy(false)
                setError(true)
              }
            }}
          >
            {label('google')}
          </button>
          {error && <p role="alert">{label('error')}</p>}
        </>
      )
    const actions: Action[] = enabled ? ['replace', 'regenerate', 'disable'] : ['setup']
    return (
      <>
        {actions.map((a) => (
          <button className={button} key={a} type="button" onClick={() => setAction(a)}>
            {label(a)}
          </button>
        ))}
      </>
    )
  }
  return (
    <form
      key={action}
      method="post"
      className="grid gap-3"
      aria-label={label(action)}
      onSubmit={(e) => void submit(e)}
    >
      {seed && (
        <>
          {uri && (
            <>
              <p className="m-0">{label('instructions')}</p>
              <QRCodeSVG
                value={uri}
                size={256}
                marginSize={4}
                level="M"
                bgColor="#ffffff"
                fgColor="#000000"
                title={label('qr')}
                className="mx-auto block h-auto max-w-full forced-color-adjust-none"
              />
            </>
          )}
          <details open={!uri} className="min-w-0 rounded-lg border border-line px-3">
            <summary className="cursor-pointer py-3 font-semibold">{label('manualSetup')}</summary>
            <p className="mt-0">{label('manualInstructions')}</p>
            <code className="mb-3 block select-all break-all rounded bg-canvas p-3">{seed}</code>
            {uri && (
              <details>
                <summary className="cursor-pointer py-2">{label('uri')}</summary>
                <code className="select-all break-all">{uri}</code>
              </details>
            )}
          </details>
        </>
      )}
      {settings && !seed && local && (
        <PasswordField
          label={label('password')}
          name="password"
          autoComplete="current-password"
          showLabel={label('show')}
          hideLabel={label('hide')}
        />
      )}
      {(seed || action === 'verify' || (settings && enabled)) && <Code />}
      {action === 'restore' && (
        <label>
          {label('backup')}
          <input
            className={input}
            name="code"
            autoComplete="off"
            required
            pattern="[0-9a-f]{32}"
            maxLength={32}
          />
        </label>
      )}
      {settings && !seed && (
        <label>
          <input type="checkbox" required /> {label('warning')}
        </label>
      )}
      <button
        type="submit"
        disabled={busy}
        className="min-h-12 rounded-lg bg-brand px-3 font-semibold text-white disabled:opacity-60"
      >
        {label(busy ? 'busy' : action)}
      </button>
      {error && <p role="alert">{label('error')}</p>}
      {action === 'verify' && (
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => {
            setError(false)
            setAction('restore')
          }}
        >
          {label('lost')}
        </button>
      )}
      <button type="button" className={button} disabled={busy} onClick={() => void cancel()}>
        {label('cancel')}
      </button>
    </form>
  )
}
