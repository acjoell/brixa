import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useLocation } from 'react-router'
import { apiRequest, readJson } from '../../http.js'
import { useAppContent } from '../../useAppContent.tsx'
import { AuthIcon, MethodRow, PasswordField } from './AuthForm.tsx'
import { SessionPanel } from './SessionNotice.tsx'
import messages from './totp.json'

const endpoint = '/api/auth/totp'
const button =
  'min-h-11 w-fit cursor-pointer rounded-lg border-0 bg-hero px-3 py-2 text-sm font-semibold text-accent hover:underline disabled:opacity-60'
const primary =
  'min-h-12 cursor-pointer rounded-lg border-0 bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-hover disabled:opacity-60'
const shield = 'M12 2 3 6v5c0 5 4 9 9 11 5-2 9-6 9-11V6L12 2Z M8 12l3 3 5-6'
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
    <label className="block min-w-0 text-sm font-medium text-heading [container-type:inline-size]">
      {label('code')}
      <span
        className="mt-2 block w-[12em] overflow-clip rounded-lg bg-canvas ring-1 ring-control focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-accent"
        style={{
          fontSize: 'min(8cqw, 20px)',
          backgroundImage:
            'repeating-linear-gradient(to right, transparent 0 calc(2em - 1px), var(--color-control) calc(2em - 1px) 2em)',
        }}
      >
        <input
          name="code"
          className="block h-12 w-[13em] box-border border-0 bg-transparent font-mono text-heading focus-visible:outline-none"
          style={{
            fontSize: 'inherit',
            letterSpacing: 'calc(2em - 1ch)',
            paddingInline: 'calc(1em - .5ch) 0',
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          required
          maxLength={6}
        />
      </span>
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
      className="box-border w-[calc(100%-2rem)] max-w-2xl rounded-xl border border-solid border-line bg-panel p-5 text-heading backdrop:bg-black/60"
      onCancel={(e) => e.preventDefault()}
    >
      <h2 className="m-0 text-xl" id="codes-title">
        {label('codes')}
      </h2>
      <p>{label('store')}</p>
      <p className="rounded-lg bg-hero p-3 text-sm font-medium">{label('once')}</p>
      <ul
        aria-label={label('codes')}
        className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2"
      >
        {values.map((value, i) => (
          <li
            key={i}
            className="rounded-md bg-canvas px-2 py-2 text-center font-mono text-sm select-all break-all"
          >
            {value}
          </li>
        ))}
      </ul>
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
        <button type="button" className={primary} onClick={leave}>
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
    <section aria-labelledby="totp-heading" className="grid min-w-0 grid-cols-1 pt-2">
      <h2 id="totp-heading" className="m-0 text-lg font-semibold text-accent">
        {label('security')}
      </h2>
      {(!status || status === 'error') && (
        <p role="status" className="text-muted">
          {label(status ?? 'busy')}
        </p>
      )}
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
      <div className="mx-auto mt-5 max-w-sm">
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
    settings
      ? !local && !enabled && search === '?totp=verified'
        ? 'setup'
        : undefined
      : search === '?enroll'
        ? 'emergency'
        : 'verify',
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
  const proofButton = useRef<HTMLButtonElement>(null)
  const step = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (action && action !== 'verify') {
      proofButton.current?.focus()
      step.current?.focus()
    }
  }, [action])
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
    const choose = (next: Action) => (
      <button type="button" className={button} onClick={() => setAction(next)}>
        {label(next === 'regenerate' ? 'renew' : next)}
      </button>
    )
    return (
      <>
        {!local && search === '?totp=verified' && <p role="status">{label('resume')}</p>}
        <MethodRow
          title={label('title')}
          status={label(enabled ? 'enabled' : 'disabled')}
          icon={<AuthIcon path={shield} />}
        >
          {enabled ? (
            <>
              {choose('replace')}
              {choose('disable')}
            </>
          ) : (
            choose('setup')
          )}
        </MethodRow>
        {enabled && (
          <MethodRow
            title={label('codes')}
            status={label('singleUse')}
            icon={<AuthIcon path="M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h4" />}
          >
            {choose('regenerate')}
          </MethodRow>
        )}
      </>
    )
  }
  const needsGoogle = settings && !local && !seed && search !== '?totp=verified'
  if (needsGoogle && reauthenticate)
    return (
      <div className="mt-4 grid gap-3">
        <h3 className="m-0">{label(action)}</h3>
        <p className="m-0 text-muted">{label('proof')}</p>
        <button
          type="button"
          ref={proofButton}
          className={primary}
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            if (!(await reauthenticate())) {
              setBusy(false)
              setError(true)
            }
          }}
        >
          {label(busy ? 'busy' : 'google')}
        </button>
        {error && <p role="alert">{label('error')}</p>}
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => {
            setAction(undefined)
            setError(false)
          }}
        >
          {label('cancel')}
        </button>
      </div>
    )
  return (
    <form
      key={action}
      ref={step}
      tabIndex={-1}
      method="post"
      className="mt-4 grid grid-cols-1 gap-4 text-sm leading-relaxed"
      aria-label={label(action)}
      onSubmit={(e) => void submit(e)}
    >
      {action === 'verify' && (
        <div className="flex items-center gap-3 text-accent">
          <AuthIcon path={shield} />
          <span className="flex-1 text-muted">{label('check')}</span>
        </div>
      )}
      {action === 'restore' && <p className="m-0 text-muted">{label('restoreHelp')}</p>}
      {settings && !seed && (
        <>
          <h3 className="m-0 text-base">{label(action)}</h3>
          {local && <p className="m-0 text-muted">{label('proof')}</p>}
        </>
      )}
      {seed && (
        <>
          <h3 className="m-0 text-base">{label('scan')}</h3>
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
          <details open={!uri} className="min-w-0 rounded-lg border border-solid border-line px-3">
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
      <button type="submit" disabled={busy} className={primary}>
        {label(busy ? 'busy' : action)}
      </button>
      {error && <p role="alert">{label('error')}</p>}
      {action === 'restore' && (
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => {
            setError(false)
            setAction('verify')
          }}
        >
          {label('back')}
        </button>
      )}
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
      <button
        type="button"
        className="w-fit cursor-pointer border-0 bg-transparent py-3 text-sm font-semibold text-muted hover:underline"
        disabled={busy}
        onClick={() => void cancel()}
      >
        {label('cancel')}
      </button>
    </form>
  )
}
