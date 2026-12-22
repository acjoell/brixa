import { useEffect, useRef, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createSessionActions } from './session.js'
import type { SessionState } from './session.js'
import { useAppContent } from '../../useAppContent.tsx'
import messages from './messages.json'
import { SessionContext } from './sessionContext.js'

export function SessionProvider({
  required,
  children,
}: {
  required: boolean
  children: ReactNode
}) {
  const [snapshot, setSnapshot] = useState<{ state: SessionState; required: boolean }>({
    state: { status: 'checking' },
    required: false,
  })
  const [actions] = useState(() =>
    createSessionActions((state, required) => setSnapshot({ state, required })),
  )

  useLayoutEffect(() => {
    actions.start()
    return actions.stop
  }, [actions])

  useLayoutEffect(() => {
    void actions.setRequired(required)
  }, [actions, required])

  return (
    <SessionContext
      value={{
        state: required && !snapshot.required ? { status: 'checking' } : snapshot.state,
        retry: actions.retry,
        login: actions.login,
        logout: actions.logout,
        updatePassword: actions.updatePassword,
      }}
    >
      {children}
      {required &&
        snapshot.required &&
        snapshot.state.status === 'authenticated' &&
        snapshot.state.warningUntil && (
          <ExpiryWarning
            key={snapshot.state.warningUntil}
            until={snapshot.state.warningUntil}
            actions={actions}
          />
        )}
    </SessionContext>
  )
}

function ExpiryWarning({
  until,
  actions,
}: {
  until: number
  actions: ReturnType<typeof createSessionActions>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { t } = useAppContent()
  const [busy, setBusy] = useState(false)
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)))
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    const timer = globalThis.setInterval(
      () => setSeconds(Math.max(0, Math.ceil((until - Date.now()) / 1000))),
      1000,
    )
    return () => {
      globalThis.clearInterval(timer)
      node?.close()
    }
  }, [until])
  async function choose(action: 'renew' | 'logout') {
    if (busy) return
    setBusy(true)
    try {
      await actions[action]()
    } finally {
      setBusy(false)
    }
  }
  const button =
    'min-h-11 rounded-lg border border-solid border-control px-4 text-sm font-semibold [font-family:inherit] enabled:cursor-pointer disabled:opacity-60'
  return (
    <dialog
      ref={dialog}
      aria-labelledby="expiry-title"
      aria-describedby="expiry-detail"
      className="box-border w-[calc(100%-2rem)] max-w-md rounded-2xl border border-solid border-line bg-panel p-6 text-heading backdrop:bg-black/60"
    >
      <h2 className="mt-0 text-xl" id="expiry-title">
        {t('auth.expiryTitle', messages.expiryTitle)}
      </h2>
      <p id="expiry-detail" className="text-sm text-muted">
        {t('auth.expiryDetail', messages.expiryDetail)}{' '}
        <strong role="timer" className="text-heading tabular-nums">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </strong>
      </p>
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button
          className={button + ' border-transparent! bg-brand text-white hover:bg-brand-hover'}
          disabled={busy || seconds === 0}
          onClick={() => void choose('renew')}
        >
          {t('auth.stay', messages.stay)}
        </button>
        <button
          className={button + ' bg-canvas text-heading hover:bg-hero'}
          disabled={busy}
          onClick={() => void choose('logout')}
        >
          {t('auth.logoutAction', messages.logoutAction)}
        </button>
      </div>
    </dialog>
  )
}
