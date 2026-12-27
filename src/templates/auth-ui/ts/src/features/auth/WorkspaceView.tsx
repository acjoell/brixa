import { useState, useEffect } from 'react'
import { apiRequest, readJson } from '../../http.js'
import { navigation } from '../../navigation.tsx'
import { Link } from 'react-router'
import type { ReactNode } from 'react'
import { useAppContent } from '../../useAppContent.tsx'
import { SessionPanel } from './SessionNotice.tsx'
import { useSession } from './sessionContext.js'
import messages from './messages.json'

function useCredentialStatus() {
  const [status, setStatus] = useState<{ local: boolean; canIssue: boolean }>()
  useEffect(() => {
    const controller = new globalThis.AbortController()
    const { signal } = controller
    async function check() {
      const response = await apiRequest('/api/auth/recovery/status', 'GET', [200], signal)
      if (response.kind !== 'ok') return
      const parsed = await readJson(response.data, signal)
      const data = parsed.kind === 'ok' && parsed.data
      if (
        !signal.aborted &&
        data &&
        typeof data === 'object' &&
        'local' in data &&
        'canIssue' in data
      )
        setStatus({ local: data.local === true, canIssue: data.canIssue === true })
    }
    void check()
    return () => controller.abort()
  }, [])
  return status
}

export function WorkspaceView({ children }: { children?: ReactNode }) {
  const methods = useCredentialStatus()
  const { logout } = useSession()
  const { t } = useAppContent()

  return (
    <SessionPanel title={t('auth.appTitle', messages.appTitle)}>
      <p className="text-sm leading-relaxed text-muted">
        {t('auth.appWelcome', messages.appWelcome)}
      </p>
      {children}
      {methods?.canIssue && navigation.recoveryAction}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        {methods?.local !== false && (
          <Link
            className="py-3 text-sm font-semibold text-accent hover:underline"
            to="/app/password"
          >
            {t('auth.changePassword', messages.changePassword)}
          </Link>
        )}
        <button
          type="button"
          onClick={() => void logout()}
          className="min-h-11 cursor-pointer rounded-lg border border-solid border-control bg-canvas px-4 text-sm font-semibold text-heading [font-family:inherit]"
        >
          {t('auth.logoutAction', messages.logoutAction)}
        </button>
      </div>
    </SessionPanel>
  )
}
