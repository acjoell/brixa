import { navigation } from '../../navigation.tsx'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router'
import { useAppContent } from '../../useAppContent.tsx'
import { AuthForm, PasswordField } from './AuthForm.tsx'
import { useSession } from './sessionContext.js'
import messages from './messages.json'

export function PasswordView() {
  const { t } = useAppContent()
  const label = (key: keyof typeof messages) => t(`auth.${key}`, messages[key])
  const { updatePassword } = useSession()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<keyof typeof messages>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const fields = new globalThis.FormData(form)
    const currentPassword = fields.get('currentPassword')
    const newPassword = fields.get('newPassword')
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') return
    if (newPassword !== fields.get('confirmation')) {
      setError('passwordMismatch')
      form.querySelector<HTMLInputElement>('[name=confirmation]')?.focus()
      return
    }
    setError(undefined)
    setPending(true)
    form.reset()
    try {
      const result = await updatePassword({ currentPassword, newPassword })
      if (result.kind === 'http') {
        if (result.status === 401) setError('passwordRejected')
        else if (result.status === 400) setError('passwordPolicyRejected')
        else if (result.status === 429) setError('rateLimited')
        else if (result.status === 503) setError('serviceUnavailable')
        else setError('changeUnknown')
      } else if (result.kind !== 'ok') setError('changeUnknown')
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthForm
      title={label('changePassword')}
      description={label('changeIntro')}
      action={label(pending ? 'operationPending' : 'changePassword')}
      pending={pending}
      onSubmit={submit}
      notice={
        error
          ? { error: true, text: label(error === 'passwordMismatch' ? 'formError' : error) }
          : undefined
      }
    >
      {navigation.passwordHint}
      <fieldset disabled={pending} className="m-0 grid min-w-0 gap-4 border-0 p-0">
        <PasswordField
          name="currentPassword"
          autoComplete="current-password"
          label={label('currentPassword')}
          showLabel={label('showPassword')}
          hideLabel={label('hidePassword')}
        />
        <PasswordField
          name="newPassword"
          autoComplete="new-password"
          label={label('newPasswordLabel')}
          showLabel={label('showNewPassword')}
          hideLabel={label('hideNewPassword')}
        />
        <PasswordField
          name="confirmation"
          autoComplete="new-password"
          label={label('confirmPasswordLabel')}
          showLabel={label('showConfirmation')}
          hideLabel={label('hideConfirmation')}
          error={error === 'passwordMismatch' ? label(error) : undefined}
        />
      </fieldset>
      {!pending && (
        <Link to="/app/account" className="text-sm font-semibold text-accent hover:underline">
          {label('cancel')}
        </Link>
      )}
    </AuthForm>
  )
}
