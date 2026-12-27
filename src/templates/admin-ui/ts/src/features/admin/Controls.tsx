import { Notice, Denied } from './Overlays.tsx'
import { useContext, useCallback, useEffect, useState, useRef } from 'react'
import type { ReactNode } from 'react'
import { useSession } from '../auth/sessionContext.js'
import { activationRetryAt } from '../auth/activation.js'
import { change, load } from './client.js'
import type { Change, Receipt, User, Detail } from './client.js'
import { button, primary, input, card, useLabels, revisions } from './navigation.js'

export function Status({ status }: { status: User['status'] }) {
  const t = useLabels()
  const color =
    status === 'active'
      ? 'bg-emerald-500/15 text-emerald-200 [:root[data-theme=light]_&]:text-emerald-800'
      : status === 'disabled'
        ? 'bg-canvas text-muted'
        : 'bg-amber-500/15 text-amber-200 [:root[data-theme=light]_&]:text-amber-900'
  return (
    <span
      className={
        'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold ' + color
      }
    >
      <span
        aria-hidden="true"
        className={
          'size-2 rounded-full ' +
          (status === 'active'
            ? 'bg-emerald-500'
            : status === 'disabled'
              ? 'bg-control'
              : 'bg-amber-500')
        }
      />
      {t(status)}
    </span>
  )
}

export function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useLabels()
  const { retry: verify } = useSession()
  const failure = error as { status?: number; retryAfter?: string }
  const status = failure?.status
  const [until] = useState(() => activationRetryAt(failure?.retryAfter ?? null))
  const [limited, setLimited] = useState(!!until)
  useEffect(() => {
    if (!until) return
    const timer = globalThis.setTimeout(() => setLimited(false), until - Date.now())
    return () => globalThis.clearTimeout(timer)
  }, [until])
  useEffect(() => {
    if (status === 401) void verify()
  }, [status, verify])
  const messages = {
    401: 'expired',
    403: 'denied',
    404: 'missing',
    409: 'conflict',
    429: 'limited',
    400: 'invalid',
  } as const
  const key =
    status && Object.hasOwn(messages, status) ? messages[status as keyof typeof messages] : 'failed'
  return (
    <div role="alert" className="my-4">
      <p>
        {t(key)} {limited && until && new Date(until).toLocaleTimeString()}
      </p>
      {status !== 401 && (
        <button className={button} disabled={limited} onClick={retry}>
          {t('reload')}
        </button>
      )}
    </div>
  )
}

type QueryProps<T> = {
  resource: string
  check: (value: unknown) => value is T
  fallback?: ReactNode
  keepFallback?: boolean
  children: (data: T) => ReactNode
}
export function Query<T>(props: QueryProps<T>) {
  const { resource, check, children, fallback } = props
  const t = useLabels()
  const [attempt, retry] = useState(0)
  const revision = useContext(revisions)
  // Role-specific account checks disappear with their assignment or remount on status changes.
  const version = resource.includes('?roleId=')
    ? 0
    : resource.endsWith('/delegation')
      ? revision.scope
      : resource === 'permissions'
        ? 0
        : resource.startsWith('users')
          ? revision.user
          : revision.role
  const key = resource + ':' + attempt
  const [response, setResult] = useState<{ key: string } & ({ data: T } | { error: unknown })>()
  // Refresh the same resource in place, but never display another resource's data.
  if (response && response.key !== key) setResult(undefined)
  const result = response?.key === key ? response : undefined
  useEffect(() => {
    if (!resource) return
    const controller = new globalThis.AbortController()
    const { signal } = controller
    void load(resource, check, signal).then(
      (data) => {
        if (!signal.aborted) setResult({ key, data })
      },
      (error) => {
        if (!signal.aborted) setResult({ key, error })
      },
    )
    return () => controller.abort()
  }, [resource, check, version, key])
  if (props.keepFallback) {
    return (
      <>
        {result && 'data' in result ? children(result.data) : fallback}
        {result && 'error' in result && (
          <Failure error={result.error} retry={() => retry(attempt + 1)} />
        )}
        {resource && !result && (
          <span className="sr-only" role="status">
            {t('loading')}
          </span>
        )}
      </>
    )
  }
  if (!result)
    return (
      <p role="status" className="text-muted">
        {t('loading')}
      </p>
    )
  if ('error' in result && (result.error as { status?: number })?.status === 403 && !fallback)
    return <Denied />
  if ('error' in result)
    return (
      <>
        {fallback}
        <Failure error={result.error} retry={() => retry(attempt + 1)} />
      </>
    )
  return children(result.data)
}

export type Confirm = (command: Change, target: string) => void
export function Operations({
  children,
  onDeleted,
}: {
  children: (confirm: Confirm) => ReactNode
  onDeleted?: () => void
}) {
  const t = useLabels()
  const [revision, refresh] = useState({ role: 0, scope: 0, user: 0 })
  function invalidate(command: Change) {
    const group =
      'targetRoleId' in command
        ? 'scope'
        : 'userId' in command || 'email' in command
          ? 'user'
          : 'role'
    refresh((old) => ({ ...old, [group]: old[group] + 1 }))
  }
  const [request, setRequest] = useState<{ command: Change; target: string }>()
  const [receipt, setReceipt] = useState<Receipt>()
  const dismiss = useCallback(() => setReceipt(undefined), [])
  const [error, setError] = useState<{ reason: unknown; command: Change }>()
  const [field, setField] = useState('')
  const [pending, setPending] = useState(false)
  const sending = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (request || typeof receipt === 'object') dialog.current?.showModal()
  }, [request, receipt])
  async function submit() {
    if (!request || sending.current) return
    sending.current = true
    setPending(true)
    try {
      setReceipt(
        await change(
          request.command.action === 'register'
            ? { action: 'register', email: field.trim() }
            : 'name' in request.command
              ? { ...request.command, name: field.trim() }
              : request.command,
        ),
      )
      if (request.command.action === 'deleteRole') onDeleted?.()
      invalidate(request.command)
    } catch (reason) {
      setError({ reason, command: request.command })
    } finally {
      sending.current = false
      setPending(false)
      dialog.current?.close()
      setRequest(undefined)
    }
  }
  return (
    <>
      {typeof receipt === 'string' && <Notice close={dismiss}>{t(receipt)}</Notice>}
      {error && (
        <Notice error close={() => setError(undefined)}>
          <Failure
            error={error.reason}
            retry={() => {
              invalidate(error.command)
              setError(undefined)
            }}
          />
        </Notice>
      )}
      <div className="contents" inert={!!error}>
        <revisions.Provider
          value={{
            ...revision,
            refreshUsers: () => refresh((old) => ({ ...old, user: old.user + 1 })),
          }}
        >
          {children((command, target) => {
            if (error) return
            setReceipt(undefined)
            setField('name' in command ? command.name : '')
            setRequest({ command, target })
          })}
        </revisions.Provider>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="confirm-action"
        className={
          card + ' box-border w-[calc(100%-2rem)] max-w-md text-heading backdrop:bg-black/60'
        }
        onCancel={(e) => {
          if (sending.current) e.preventDefault()
          else {
            setRequest(undefined)
            setReceipt(undefined)
          }
        }}
      >
        {typeof receipt === 'object' && (
          <>
            <h2 id="confirm-action" className="mt-0">
              {t('activation')}
            </h2>
            <p>{t('issued')}</p>
            <p>
              {t('expires')} {new Date(receipt.expiresAt).toLocaleString()}
            </p>
            <code className="mb-4 block break-all">{receipt.activationUrl}</code>
            <div className="flex flex-wrap justify-end gap-3">
              <Copy value={receipt.activationUrl} secret />
              <button
                className={primary}
                onClick={() => {
                  dialog.current?.close()
                  setReceipt(undefined)
                }}
              >
                {t('dismiss')}
              </button>
            </div>
          </>
        )}
        {request && (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <h2 id="confirm-action" className="mt-0">
              {t(request.command.action)}
            </h2>
            <strong className="break-all">{request.target}</strong>
            <p>{t(confirmation[request.command.action])}</p>
            {(request.command.action === 'register' || 'name' in request.command) && (
              <label className="mb-5 block">
                {t(request.command.action === 'register' ? 'email' : 'roleName')}
                <input
                  className={input}
                  required
                  type={request.command.action === 'register' ? 'email' : 'text'}
                  autoComplete="off"
                  maxLength={request.command.action === 'register' ? 254 : undefined}
                  value={field}
                  onChange={(e) => setField(e.target.value)}
                />
              </label>
            )}
            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                className={button}
                disabled={pending}
                onClick={() => {
                  dialog.current?.close()
                  setRequest(undefined)
                }}
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className={primary}
                disabled={pending || ('name' in request.command && !field.trim())}
              >
                {pending ? t('saving') : t(request.command.action)}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  )
}
const confirmation = {
  create: 'createHelp',
  rename: 'renameHelp',
  deleteRole: 'deleteHelp',
  grant: 'grantHelp',
  withdraw: 'withdrawHelp',
  addTarget: 'addTargetHelp',
  dropTarget: 'dropTargetHelp',
  extend: 'extendHelp',
  reduce: 'reduceHelp',
  register: 'registerHelp',
  regenerate: 'regenerateHelp',
  revoke: 'revokeHelp',
  disable: 'disableHelp',
  reactivate: 'reactivateHelp',
  assign: 'assignHelp',
  remove: 'removeHelp',
} as const

export function Avatar({ email, large = false }: { email: string; large?: boolean }) {
  const initials = email
    .split('@')[0]
    .split(/[._-]/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  return (
    <span
      aria-hidden="true"
      className={
        'grid shrink-0 place-items-center rounded-full border border-solid border-line bg-hero font-bold text-accent ' +
        (large ? 'size-12 text-lg' : 'size-9 text-xs')
      }
    >
      {initials}
    </span>
  )
}

export function Copy({ value, secret = false }: { value: string; secret?: boolean }) {
  const t = useLabels()
  const [message, setMessage] = useState<'copied' | 'manual'>()
  const dismiss = useCallback(() => setMessage(undefined), [])
  async function copy() {
    try {
      await globalThis.navigator.clipboard.writeText(value)
      setMessage('copied')
    } catch {
      setMessage('manual')
    }
  }
  return (
    <span>
      <button className={button} onClick={() => void copy()}>
        {t(secret ? 'copyLink' : 'copy')}
      </button>
      {message && (
        <Notice close={dismiss} error={message === 'manual'}>
          {t(message)}
        </Notice>
      )}
    </span>
  )
}

export function AccountActions({ user, confirm }: { user: Detail; confirm: Confirm }) {
  const t = useLabels()
  return (
    <>
      {(['disable', 'reactivate'] as const).map(
        (action) =>
          user.actions.includes('users.' + action) && (
            <button
              key={action}
              className={
                action === 'disable'
                  ? button + ' text-rose-300! [:root[data-theme=light]_&]:text-rose-800!'
                  : primary
              }
              onClick={() => confirm({ action, userId: user.id }, user.email)}
            >
              {t(action)}
            </button>
          ),
      )}
    </>
  )
}
