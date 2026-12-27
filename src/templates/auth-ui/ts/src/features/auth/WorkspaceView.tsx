import { useState, useEffect } from 'react'
import { apiRequest, readJson } from '../../http.js'
import { navigation } from '../../navigation.tsx'
import { PasswordView } from './PasswordView.tsx'
import { Link, Navigate } from 'react-router'
import type { ReactNode } from 'react'
import { useAppContent } from '../../useAppContent.tsx'
import { SessionPanel } from './SessionNotice.tsx'
import { useSession } from './sessionContext.js'
import messages from './messages.json'

function useCredentialStatus() {
  const [status, setStatus] = useState<{ local: boolean; canIssue: boolean } | null>()
  useEffect(() => {
    const controller = new globalThis.AbortController()
    const { signal } = controller
    async function check() {
      const response = await apiRequest('/api/auth/recovery/status', 'GET', [200], signal)
      if (response.kind !== 'ok') {
        if (!signal.aborted) setStatus(null)
        return
      }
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
      else if (!signal.aborted) setStatus(null)
    }
    void check()
    return () => controller.abort()
  }, [])
  return status
}

export function WorkspaceView({ children }: { children?: ReactNode }) {
  const { logout } = useSession()
  const { t } = useAppContent()

  return (
    <SessionPanel title={t('auth.appTitle', messages.appTitle)}>
      <p className="text-sm leading-relaxed text-muted">
        {t('auth.appWelcome', messages.appWelcome)}
      </p>
      {children}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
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

export function AccountView({ changePassword = false }: { changePassword?: boolean }) {
  const methods = useCredentialStatus()
  const { t } = useAppContent()
  const label = (key: keyof typeof messages) => t(`auth.${key}`, messages[key])
  if (changePassword && (!navigation.accountMethods || methods?.local)) return <PasswordView />
  if (changePassword && methods && !methods.local) return <Navigate to="/app/account" replace />
  return (
    <SessionPanel title={label('accountSettings')}>
      <div className="mt-5 grid gap-4 text-sm">
        {methods ? (
          <>
            <p className="m-0 text-muted">
              {label(methods.local ? 'passwordEnabled' : 'passwordDisabled')}
            </p>
            {methods.local && (
              <Link className="py-2 font-semibold text-accent hover:underline" to="/app/password">
                {label('changePassword')}
              </Link>
            )}
          </>
        ) : (
          <p role="status">{label(methods === null ? 'communicationError' : 'operationPending')}</p>
        )}
        {!changePassword && navigation.accountMethods}
        {!changePassword && methods && navigation.security && (
          <navigation.security local={methods.local} reauthenticate={navigation.reauthenticate} />
        )}
        {methods?.canIssue && navigation.recoveryAction}
        <Link
          className="border-t border-line py-3 font-semibold text-accent hover:underline"
          to="/app"
        >
          {label('workspaceAction')}
        </Link>
      </div>
    </SessionPanel>
  )
}
