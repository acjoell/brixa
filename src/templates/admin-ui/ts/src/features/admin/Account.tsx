import { RecoveryIssue } from '../auth/RecoveryIssue.tsx'
import { useContext, useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '../auth/sessionContext.js'
import { checks } from './client.js'
import type { Detail, Role } from './client.js'
import { AccountActions, Avatar, Copy, Operations, Query, Status } from './Controls.tsx'
import type { Confirm } from './Controls.tsx'
import { button, card, input, link, path, primary, revisions, useLabels } from './navigation.js'

export function Account({ id, grants }: { id: string; grants: string[] }) {
  const resource = 'users/' + id
  return (
    <Operations>
      {(confirm) => (
        <Query resource={resource} check={checks.detail}>
          {(user) =>
            grants.includes('roles.read') ? (
              <Query
                resource={resource + '/roles'}
                check={checks.roles}
                fallback={<AccountView user={user} grants={grants} confirm={confirm} />}
              >
                {(roles) => (
                  <AccountView user={user} roles={roles} grants={grants} confirm={confirm} />
                )}
              </Query>
            ) : (
              <AccountView user={user} grants={grants} confirm={confirm} />
            )
          }
        </Query>
      )}
    </Operations>
  )
}

const row =
  'flex items-start justify-between gap-3 border-0 border-t border-solid border-line py-3 text-sm text-muted'
const value = 'm-0 max-w-2/3 text-right font-semibold text-heading [overflow-wrap:anywhere]'
const heading = 'm-0 text-xl tracking-tight'
const notice = 'mb-0 rounded-lg bg-hero p-4 text-sm text-muted'

export function AccountView({
  user,
  roles,
  grants,
  confirm,
}: {
  user: Detail
  roles?: Role[]
  grants: string[]
  confirm: Confirm
}) {
  const t = useLabels()
  const { refreshUsers } = useContext(revisions)
  const principal = roles?.some((role) => role.isPrincipal)
  const { activation } = user
  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar email={user.email} large />
          <div className="min-w-0">
            <h1 className="mt-0 mb-1 text-2xl tracking-tight [overflow-wrap:anywhere] sm:text-[28px]">
              {user.email}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <Status status={user.status} />
              {principal && (
                <strong className="rounded-md bg-hero px-2 py-1 text-xs text-accent">
                  {t('principalAccount')}
                </strong>
              )}
            </div>
          </div>
        </div>
        <AccountActions user={user} confirm={confirm} />
      </div>
      <div
        className={
          roles ? 'grid items-start gap-5 min-[850px]:grid-cols-[0.9fr_1.3fr]' : 'max-w-xl'
        }
      >
        <div className="grid min-w-0 gap-5">
          <section className={card}>
            <h2 className={heading}>{t('account')}</h2>
            <dl className="mb-1">
              <div className={row + ' border-0!'}>
                <dt>{t('email')}</dt>
                <dd className={value}>{user.email}</dd>
              </div>
              <div className={row}>
                <dt>{t('status')}</dt>
                <dd className="m-0">
                  <Status status={user.status} />
                </dd>
              </div>
            </dl>
            <details className="border-t border-line">
              <summary className="cursor-pointer py-3 text-sm font-medium text-accent">
                {t('technical')}
              </summary>
              <dl className="mt-0 text-sm">
                <dt className="text-muted">{t('identifier')}</dt>
                <dd className="m-0 mt-2 font-mono [overflow-wrap:anywhere]">{user.id}</dd>
              </dl>
              <Copy value={user.id} />
            </details>
            {principal && <p className={notice}>{t('protected')}</p>}
          </section>
          {user.actions.includes('users.recover') && (
            <RecoveryIssue key={user.id} target={user.id} onIssued={refreshUsers} />
          )}
          {activation && user.status === 'pending_activation' && (
            <section className={card}>
              <h2 className={heading}>{t('activation')}</h2>
              <p className={row}>
                {t('status')} <strong>{t(activation.valid ? 'valid' : 'notValid')}</strong>
              </p>
              {activation.expiresAt && (
                <p className={row}>
                  {t('expires')} <strong>{new Date(activation.expiresAt).toLocaleString()}</strong>
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {user.actions.includes('activation.regenerate') && (
                  <button
                    className={primary}
                    onClick={() => confirm({ action: 'regenerate', userId: user.id }, user.email)}
                  >
                    {t('regenerate')}
                  </button>
                )}
                {user.actions.includes('activation.revoke') && (
                  <button
                    className={button}
                    onClick={() => confirm({ action: 'revoke', userId: user.id }, user.email)}
                  >
                    {t('revoke')}
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
        {roles && <Assignments user={user} roles={roles} grants={grants} confirm={confirm} />}
      </div>
    </>
  )
}

function Assignments({
  user,
  roles,
  grants,
  confirm,
}: {
  user: Detail
  roles: Role[]
  grants: string[]
  confirm: Confirm
}) {
  const t = useLabels()
  const { state } = useSession()
  const [adding, setAdding] = useState(false)
  const [selected, select] = useState('')
  // Only one role context is requested, even when the account has many roles.
  const [review, setReview] = useState(roles.length === 1 ? roles[0].id : '')
  if (selected && roles.some((r) => r.id === selected)) select('')
  if (review && !roles.some((r) => r.id === review)) setReview('')
  const editable =
    state.status === 'authenticated' &&
    state.identity.userId !== user.id &&
    !roles.some((r) => r.isPrincipal)
  return (
    <section className={card}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={heading}>{t('assigned')}</h2>
          <p className="mt-1 mb-0 text-[13px] text-muted">{t('assignedHelp')}</p>
        </div>
        {editable && user.status === 'active' && grants.includes('roles.assign') && (
          <button
            className={primary}
            aria-expanded={adding}
            onClick={() => {
              setAdding(!adding)
              select('')
            }}
          >
            {adding ? t('cancel') : '＋ ' + t('assign')}
          </button>
        )}
      </div>
      {adding && (
        <Query resource="roles" check={checks.roles}>
          {(catalog) => {
            const candidates = catalog.filter(
              (r) => !r.isPrincipal && !roles.some((current) => current.id === r.id),
            )
            const role = candidates.find((r) => r.id === selected)
            return candidates.length ? (
              <div className="mb-4 grid gap-3">
                <label>
                  {t('choose')}
                  <select
                    className={input}
                    value={selected}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="">—</option>
                    {candidates.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                {role && <RoleAction user={user} role={role} action="assign" confirm={confirm} />}
              </div>
            ) : (
              <p>{t('empty')}</p>
            )
          }}
        </Query>
      )}
      {user.status !== 'active' && (
        <p className={notice}>
          {t(
            user.status === 'disabled'
              ? 'disabledHelp'
              : user.status === 'pending_recovery'
                ? 'pendingRecoveryHelp'
                : 'pendingHelp',
          )}
        </p>
      )}
      {!roles.length && <p className="text-muted">{t('none')}</p>}
      {roles.map((role) => (
        <div key={role.id} className={row + ' items-center! flex-wrap'}>
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-hero text-lg text-accent"
            >
              {role.isPrincipal ? '◆' : '◇'}
            </span>
            <div>
              <Link
                className={link + ' text-heading!'}
                title={t('global')}
                to={path('roles', role.id) + '?from=' + user.id}
              >
                {role.isPrincipal ? t('principal') : role.name}{' '}
                <span className="text-accent" aria-hidden="true">
                  ↗︎
                </span>
                <span className="sr-only">{t('global')}</span>
              </Link>
              {role.isPrincipal && <div>{t('permanent')}</div>}
            </div>
          </div>
          {editable && grants.includes('roles.revoke') ? (
            review === role.id ? (
              <RoleAction user={user} role={role} action="remove" confirm={confirm} />
            ) : (
              <button className={button} onClick={() => setReview(role.id)}>
                {t('reviewRemoval')}
              </button>
            )
          ) : (
            <span>{t('locked')}</span>
          )}
        </div>
      ))}
    </section>
  )
}

function RoleAction({
  user,
  role,
  action,
  confirm,
}: {
  user: Detail
  role: Role
  action: 'assign' | 'remove'
  confirm: Confirm
}) {
  const t = useLabels()
  return (
    <Query
      key={user.status}
      resource={'users/' + user.id + '?roleId=' + role.id}
      check={checks.detail}
    >
      {(context) =>
        context.actions.includes(action === 'assign' ? 'roles.assign' : 'roles.revoke') ? (
          <button
            className={
              action === 'assign'
                ? primary
                : button + ' text-rose-300! [:root[data-theme=light]_&]:text-rose-800!'
            }
            onClick={() =>
              confirm({ action, userId: user.id, roleId: role.id }, user.email + ' · ' + role.name)
            }
          >
            {t(action)}
          </button>
        ) : (
          <span role="status">{t('locked')}</span>
        )
      }
    </Query>
  )
}
