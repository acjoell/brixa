import { navigation } from '../../navigation.tsx'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { apiRequest, readJson } from '../../http.js'
import { useAppContent } from '../../useAppContent.tsx'
import { PasswordField } from './AuthForm.tsx'
import { userIdPattern } from './authClient.js'
import messages from './messages.json'

const root = '/api/auth/recovery/'
export function RecoveryIssue({ target, onIssued }: { target?: string; onIssued?: () => void }) {
  const { t } = useAppContent()
  const label = (key: keyof typeof messages) => t(`auth.${key}`, messages[key])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!url) return
    const timer = globalThis.setTimeout(() => setUrl(''), 900000)
    return () => globalThis.clearTimeout(timer)
  }, [url])
  const [copy, setCopy] = useState<'copyDone' | 'copyManual'>()
  async function copyLink() {
    try {
      await globalThis.navigator.clipboard.writeText(url)
      setCopy('copyDone')
    } catch {
      setCopy('copyManual')
    }
  }
  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget,
      data = new globalThis.FormData(form)
    const userId = target ?? String(data.get('userId')).trim()
    if (!userIdPattern.test(userId)) {
      setError(true)
      return
    }
    setBusy(true)
    setError(false)
    const details = form.closest('details')
    form.reset()
    const response = await apiRequest(root + 'issue', 'POST', [200], undefined, {
      userId,
      password: data.get('password'),
      ...(data.has('code') ? { code: data.get('code') } : {}),
      verified: data.has('verified'),
      confirmed: data.has('confirmed'),
    })
    const parsed = response.kind === 'ok' ? await readJson(response.data) : response
    const result = parsed.kind === 'ok' && parsed.data
    setBusy(false)
    if (response.kind === 'ok') onIssued?.()
    setCopy(undefined)
    if (
      details?.open &&
      result &&
      typeof result === 'object' &&
      'url' in result &&
      typeof result.url === 'string' &&
      result.url.startsWith(globalThis.location.origin + '/') &&
      /#recovery=[a-zA-Z0-9_-]{43}$/.test(result.url)
    )
      setUrl(result.url)
    else setError(true)
  }
  return (
    <details
      className="my-4 min-w-0 rounded-lg border border-solid border-line bg-canvas p-3"
      onToggle={(event) => {
        if (!event.currentTarget.open) setUrl('')
      }}
    >
      <summary className="cursor-pointer py-2 font-semibold text-accent">
        {label('issueRecovery')}
      </summary>
      {url ? (
        <div className="grid min-w-0 grid-cols-1 gap-2 text-sm">
          <p>{label('deliver')}</p>
          <textarea
            className="box-border w-full min-w-0 rounded-lg border border-solid border-control bg-panel p-3 text-base text-heading"
            aria-label={label('issueRecovery')}
            readOnly
            value={url}
          />
          <button
            type="button"
            className="min-h-11 cursor-pointer rounded-lg border border-solid border-control bg-canvas px-4 font-semibold text-accent"
            onClick={() => void copyLink()}
          >
            {label('copyRecovery')}
          </button>
          <span role="status">{copy && label(copy)}</span>
          <button
            type="button"
            className="min-h-11 w-fit cursor-pointer border-0 bg-transparent text-accent hover:underline"
            onClick={() => setUrl('')}
          >
            {label('dismissRecovery')}
          </button>
        </div>
      ) : (
        <form
          method="post"
          className="grid grid-cols-1 gap-4 pt-3 text-sm leading-relaxed"
          onSubmit={(event) => void issue(event)}
        >
          {!target && (
            <label>
              {label('targetId')}
              <input
                name="userId"
                required
                className="block min-h-11 box-border w-full min-w-0 rounded-lg border border-solid border-control bg-panel p-3 text-base text-heading"
              />
            </label>
          )}
          <PasswordField
            label={label('adminPassword')}
            hint={label('adminHint')}
            name="password"
            autoComplete="current-password"
            showLabel={label('showPassword')}
            hideLabel={label('hidePassword')}
          />
          {navigation.recoveryCode && <navigation.recoveryCode />}
          <label>
            <input type="checkbox" required name="verified" /> {label('verifiedOwner')}
          </label>
          <label className="rounded-lg bg-hero p-3 font-medium">
            <input type="checkbox" required name="confirmed" /> {label('confirmRecovery')}
          </label>
          <button
            disabled={busy}
            className="min-h-11 cursor-pointer rounded-lg border-0 bg-brand px-3 font-semibold text-white disabled:opacity-60"
          >
            {label(busy ? 'operationPending' : 'issueRecovery')}
          </button>
          {error && <p role="alert">{label('issueFailed')}</p>}
        </form>
      )}
    </details>
  )
}
