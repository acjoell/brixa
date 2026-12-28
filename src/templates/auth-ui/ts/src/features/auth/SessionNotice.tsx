import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useAppContent } from '../../useAppContent.tsx'
import { useSession } from './sessionContext.js'
import messages from './messages.json'

export function SessionPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto box-border w-full max-w-2xl flex-1 px-4 py-6 sm:py-12">
      <section
        aria-labelledby="route-heading"
        className="rounded-2xl border border-solid border-line bg-panel p-4 sm:p-8"
      >
        <h1
          id="route-heading"
          tabIndex={-1}
          className="outline-none m-0 text-2xl sm:text-3xl leading-tight font-semibold tracking-tight"
        >
          {title}
        </h1>
        {children}
      </section>
    </main>
  )
}

export function SessionNotice({
  titleKey,
}: {
  titleKey: 'loginTitle' | 'appTitle' | 'sessionTitle'
}) {
  const { state, retry } = useSession()
  const { t } = useAppContent()
  const title = t(`auth.${titleKey}`, messages[titleKey])

  if (state.status !== 'error') return <Checking title={title} />

  const { failure } = state
  let messageKey: 'sessionError' | 'rateLimited' | 'serviceUnavailable' | 'communicationError' =
    'sessionError'
  if (failure.kind === 'communication') messageKey = 'communicationError'
  if (failure.kind === 'http' && failure.status === 429) messageKey = 'rateLimited'
  if (failure.kind === 'http' && failure.status === 503) messageKey = 'serviceUnavailable'

  return (
    <SessionPanel title={title}>
      <p role="alert" className="text-sm text-muted">
        {t(`auth.${messageKey}`, messages[messageKey])}
      </p>
      <button
        type="button"
        onClick={() => void retry()}
        className="min-h-11 cursor-pointer rounded-lg border border-solid border-control bg-transparent px-4 text-sm font-semibold text-accent [font-family:inherit]"
      >
        {t('auth.sessionRetry', messages.sessionRetry)}
      </button>
    </SessionPanel>
  )
}

function Checking({ title }: { title: string }) {
  const [visible, setVisible] = useState(false)
  const { t } = useAppContent()
  useEffect(() => {
    const timer = globalThis.setTimeout(() => setVisible(true), 250)
    return () => globalThis.clearTimeout(timer)
  }, [])
  return (
    <main className="mx-auto box-border w-full max-w-2xl flex-1 px-5 py-12">
      <h1 id="route-heading" tabIndex={-1} className="outline-none sr-only">
        {title}
      </h1>
      <p role="status" className="text-sm text-muted">
        {visible && t('auth.sessionChecking', messages.sessionChecking)}
      </p>
    </main>
  )
}
