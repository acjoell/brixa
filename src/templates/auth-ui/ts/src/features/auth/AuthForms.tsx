import { navigation } from '../../navigation.tsx'
import { useRef, useState } from 'react'
import type { FormEvent, FormEventHandler, ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { useAppContent } from '../../useAppContent.tsx'
import { AuthForm, EmailField, PasswordField } from './AuthForm.tsx'
import type { PasswordPolicy } from './authClient.js'
import { useSession } from './sessionContext.js'
import { SessionNotice } from './SessionNotice.tsx'
import messages from './messages.json'

type LoginFeedback =
  | 'loginRejected'
  | 'loginHttpRejected'
  | 'loginSessionMissing'
  | 'loginPending'
  | 'activationSuccess'
  | 'recovered'
  | 'changed'
  | 'rateLimited'
  | 'serviceUnavailable'
  | 'communicationError'
  | 'loginUnconfirmed'

type LoginErrors = { email?: 'emailRequired' | 'emailInvalid'; password?: 'passwordRequired' }

function retryDelay(value: string | null) {
  if (!value) return undefined
  const seconds = /^\d+$/.test(value)
    ? Number(value)
    : Math.ceil((Date.parse(value) - Date.now()) / 1000)
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined
}

export function LoginForm({
  additionalLogin,
  feedback,
  fieldErrors,
  retryAfter,
  onSubmit,
}: {
  additionalLogin?: ReactNode
  feedback?: LoginFeedback
  fieldErrors?: LoginErrors
  retryAfter?: number
  onSubmit?: FormEventHandler<HTMLFormElement>
}) {
  const { t } = useAppContent()
  const translate = (key: keyof typeof messages) => t(`auth.${key}`, messages[key])
  const pending = feedback === 'loginPending'
  const exclusive = navigation.externalOnly
  const divider = additionalLogin && (
    <div className="flex items-center gap-3 text-sm font-medium text-muted">
      <span className="h-px flex-1 bg-line" />
      {translate(exclusive ? 'adminAccess' : 'methodOr')}
      <span className="h-px flex-1 bg-line" />
    </div>
  )
  return (
    <AuthForm
      title={translate('loginTitle')}
      description={exclusive ? undefined : translate('loginIntro')}
      afterAction={
        <>
          {!exclusive && additionalLogin && (
            <>
              {divider}
              {additionalLogin}
            </>
          )}
          {additionalLogin && navigation.alternateEntry && (
            <Link
              to={navigation.alternateEntry.path}
              className="border-0 border-t border-solid border-line pt-4 pb-1 text-center text-sm font-semibold text-accent hover:underline"
            >
              {navigation.alternateEntry.link(t)}
            </Link>
          )}
        </>
      }
      action={translate(pending ? 'loginPending' : 'loginAction')}
      onSubmit={onSubmit}
      pending={pending}
      noValidate
      notice={
        feedback && !pending
          ? {
              text: retryAfter
                ? `${translate(feedback)} ${translate('retryAfter').replace('{seconds}', String(retryAfter))}`
                : translate(feedback),
              error:
                feedback !== 'activationSuccess' &&
                feedback !== 'recovered' &&
                feedback !== 'changed',
              title:
                feedback === 'changed'
                  ? translate('changedTitle')
                  : feedback === 'recovered'
                    ? translate('recoveredTitle')
                    : feedback === 'activationSuccess'
                      ? translate('activationSuccessTitle')
                      : undefined,
            }
          : undefined
      }
    >
      {exclusive && (
        <>
          {additionalLogin}
          {divider}
          <p className="m-0 text-sm leading-relaxed text-muted">{translate('principalIntro')}</p>
        </>
      )}
      <EmailField
        label={translate('emailLabel')}
        error={fieldErrors?.email && translate(fieldErrors.email)}
      />
      <PasswordField
        label={translate('passwordLabel')}
        name="password"
        showLabel={translate('showPassword')}
        hideLabel={translate('hidePassword')}
        autoComplete="current-password"
        error={fieldErrors?.password && translate(fieldErrors.password)}
      />
      {pending && (
        <span className="sr-only" role="status">
          {translate('loginPending')}
        </span>
      )}
    </AuthForm>
  )
}

export function LoginView({ alternate = false }: { alternate?: boolean }) {
  const { t } = useAppContent()
  const { state, login } = useSession()
  const { state: navigationState, search } = useLocation()
  const [feedback, setFeedback] = useState<LoginFeedback>()
  const [fieldErrors, setFieldErrors] = useState<LoginErrors>()
  const [retryAfter, setRetryAfter] = useState<number>()
  const submitting = useRef(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || state.status !== 'unauthenticated') return

    const email = event.currentTarget.elements.namedItem('email')
    const password = event.currentTarget.elements.namedItem('password')
    if (
      !(email instanceof globalThis.HTMLInputElement) ||
      !(password instanceof globalThis.HTMLInputElement)
    )
      return

    const input = { email: email.value.trim(), password: password.value }
    const errors: LoginErrors = {
      email: !input.email
        ? 'emailRequired'
        : email.validity.typeMismatch || input.email.length > 254
          ? 'emailInvalid'
          : undefined,
      password: !input.password ? 'passwordRequired' : undefined,
    }
    setFieldErrors(errors)
    setRetryAfter(undefined)
    if (errors.email || errors.password) {
      setFeedback(undefined)
      if (errors.email) email.focus()
      else password.focus()
      return
    }

    submitting.current = true
    setFeedback('loginPending')
    password.value = ''

    try {
      const result = await login(input)
      if (result.kind === 'http') {
        if (result.unauthorized === 'invalid_credentials') setFeedback('loginRejected')
        else if (result.unauthorized === 'no_session') setFeedback('loginSessionMissing')
        else if (result.status === 429 || result.status === 503) {
          setRetryAfter(retryDelay(result.retryAfter))
          setFeedback(result.status === 429 ? 'rateLimited' : 'serviceUnavailable')
        } else setFeedback('loginHttpRejected')
      } else if (result.kind === 'communication') {
        setFeedback('communicationError')
      } else if (result.kind === 'unexpected_response' || result.kind === 'aborted') {
        setFeedback('loginUnconfirmed')
      } else {
        setFeedback(undefined)
      }
    } finally {
      submitting.current = false
    }
  }

  if (state.status === 'authenticated') {
    const notice =
      navigation.accountMethods && (search === '?signin=cancelled' || search === '?signin=error')
        ? search
        : ''
    return <Navigate to={notice ? '/app/account' + notice : '/app'} replace />
  }
  if (state.status === 'error' || (state.status === 'checking' && feedback !== 'loginPending')) {
    return <SessionNotice titleKey="loginTitle" />
  }
  if (alternate && navigation.alternateEntry) {
    return (
      <AuthForm title={navigation.alternateEntry.title(t)}>
        {navigation.alternateEntry.action}
        <Link
          className="border-0 border-t border-solid border-line pt-4 pb-1 text-center text-sm font-semibold text-accent hover:underline"
          to="/login"
        >
          {t('auth.loginAction', messages.loginAction)}
        </Link>
      </AuthForm>
    )
  }
  return (
    <LoginForm
      additionalLogin={navigation.additionalLogin}
      onSubmit={(event) => void submit(event)}
      fieldErrors={fieldErrors}
      retryAfter={retryAfter}
      feedback={
        feedback ??
        (state.status === 'unauthenticated' && state.passwordChanged
          ? 'changed'
          : navigationState?.recovered === true
            ? 'recovered'
            : navigationState?.accountActivated === true
              ? 'activationSuccess'
              : undefined)
      }
    />
  )
}

export type ActivationFeedback =
  | 'activationMissing'
  | 'activationChecking'
  | 'activationValidationError'
  | 'activationInvalid'
  | 'activationUnconfirmed'
  | 'operationPending'
  | 'passwordMismatch'
  | 'passwordLimits'
  | 'passwordPolicyRejected'
  | 'rateLimited'
  | 'serviceUnavailable'

export function ActivationForm({
  alternative,
  recovery,
  feedback,
  onSubmit,
  onRetry,
  retryDisabled,
  submitDisabled,
  passwordPolicy,
}: {
  alternative?: ReactNode
  recovery?: boolean
  feedback?: ActivationFeedback
  onSubmit?: FormEventHandler<HTMLFormElement>
  onRetry?: () => void
  retryDisabled?: boolean
  submitDisabled?: boolean
  passwordPolicy?: PasswordPolicy
}) {
  const { t } = useAppContent()
  const translate = (key: keyof typeof messages) => t(`auth.${key}`, messages[key])
  const passwordError = feedback === 'passwordLimits' || feedback === 'passwordPolicyRejected'
  const fieldError = feedback === 'passwordMismatch' || passwordError
  const passwordHint =
    passwordPolicy &&
    translate('passwordRequirements').replace(
      /\{(minLength|maxLength)\}/g,
      (_, key: keyof PasswordPolicy) => String(passwordPolicy[key]),
    )

  return (
    <AuthForm
      title={translate(recovery ? 'recoverTitle' : 'activationTitle')}
      description={
        onSubmit
          ? translate(alternative ? 'chooseMethod' : recovery ? 'recoverIntro' : 'activationIntro')
          : undefined
      }
      action={onSubmit ? translate(recovery ? 'recoverAction' : 'activationAction') : undefined}
      onSubmit={onSubmit}
      pending={feedback === 'operationPending'}
      submitDisabled={submitDisabled}
      notice={
        feedback
          ? {
              text: translate(
                fieldError
                  ? 'formError'
                  : recovery && feedback === 'activationUnconfirmed'
                    ? 'recoverFailed'
                    : feedback,
              ),
              error: feedback !== 'operationPending' && feedback !== 'activationChecking',
            }
          : undefined
      }
    >
      {alternative}
      {alternative && onSubmit && (
        <div className="text-center text-sm text-muted">{translate('methodOr')}</div>
      )}
      {feedback === 'activationInvalid' && (
        <Link
          to="/login"
          className="inline-flex min-h-11 w-fit items-center rounded-lg border border-solid border-control bg-panel px-4 text-sm font-semibold text-accent hover:bg-canvas hover:text-heading"
        >
          {translate('loginAction')}
        </Link>
      )}
      {onRetry && (
        <button
          type="button"
          disabled={retryDisabled}
          onClick={onRetry}
          className="min-h-11 w-fit rounded-lg border border-solid border-control bg-transparent px-4 text-sm font-semibold text-accent disabled:opacity-60"
        >
          {translate('sessionRetry')}
        </button>
      )}
      {onSubmit && (
        <>
          <PasswordField
            label={translate('newPasswordLabel')}
            name="password"
            showLabel={translate('showNewPassword')}
            hideLabel={translate('hideNewPassword')}
            autoComplete="new-password"
            error={passwordError ? translate(feedback) : undefined}
            hint={passwordHint}
          />
          <PasswordField
            label={translate('confirmPasswordLabel')}
            name="confirmation"
            showLabel={translate('showConfirmation')}
            hideLabel={translate('hideConfirmation')}
            autoComplete="new-password"
            error={feedback === 'passwordMismatch' ? translate(feedback) : undefined}
          />
        </>
      )}
    </AuthForm>
  )
}
