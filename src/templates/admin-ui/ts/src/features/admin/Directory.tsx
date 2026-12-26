import { SessionContext } from '../auth/sessionContext.js'
import { useContext, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { checks, directoryResource, statuses, uuid } from './client.js'
import type { User, DirectoryUser } from './client.js'
import { Actions } from './Overlays.tsx'
import { AccountActions, Avatar, Operations, Query, Status } from './Controls.tsx'
import type { Confirm } from './Controls.tsx'
import { button, card, input, link, path, primary, useLabels } from './navigation.js'

export function Directory({ grants }: { grants: string[] }) {
  const t = useLabels()
  const [params] = useSearchParams()
  const filter = params.get('roleId')
  const roles = grants.includes('roles.read')
  return (
    <Operations>
      {(confirm) => (
        <>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="m-0 text-3xl tracking-tight sm:text-[34px]">{t('users')}</h1>
              <p className="mt-1 mb-0 text-muted">{t('intro')}</p>
            </div>
            {grants.includes('users.register') && (
              <button
                className={primary}
                onClick={() => confirm({ action: 'register', email: '' }, '')}
              >
                ＋ {t('register')}
              </button>
            )}
          </div>
          {grants.includes('users.read') && (
            <Results
              key={params.toString()}
              grants={grants}
              roles={roles}
              initialRole={roles && uuid(filter) ? filter : ''}
              confirm={confirm}
            />
          )}
        </>
      )}
    </Operations>
  )
}

function Results({
  roles,
  initialRole,
  grants,
  confirm,
}: {
  roles: boolean
  initialRole: string
  grants: string[]
  confirm: Confirm
}) {
  const t = useLabels()
  const [search, setSearch] = useState('')
  const [q, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [roleId, setRole] = useState(initialRole)
  const [history, setHistory] = useState<string[]>([])
  const after = history.at(-1)
  useEffect(() => {
    if (q === search.trim()) return
    const timer = globalThis.setTimeout(() => {
      setHistory([])
      setQuery(search.trim())
    }, 300)
    return () => globalThis.clearTimeout(timer)
  }, [search, q])
  return (
    <section className={card + ' p-0! overflow-hidden'}>
      <div className="flex flex-wrap items-center gap-3 p-4 sm:px-5">
        <input
          className={input + ' flex-auto basis-full sm:max-w-[420px] sm:basis-48'}
          type="search"
          maxLength={254}
          placeholder={t('search')}
          aria-label={t('search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          className={input + ' w-auto! max-w-full'}
          aria-label={t('status')}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value)
            setHistory([])
          }}
        >
          <option value="">{t('allStates')}</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {t(s)}
            </option>
          ))}
        </select>
        {roles && (
          <Query resource="roles" check={checks.roles}>
            {(items) => (
              <select
                className={input + ' w-auto! max-w-full'}
                aria-label={t('roles')}
                value={roleId}
                onChange={(event) => {
                  setRole(event.target.value)
                  setHistory([])
                }}
              >
                <option value="">{t('allRoles')}</option>
                {items.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.isPrincipal ? t('principal') : r.name}
                  </option>
                ))}
              </select>
            )}
          </Query>
        )}
      </div>
      <Query
        resource={directoryResource(q, status, roleId, after, roles)}
        check={roles ? checks.pageWithRoles : checks.page}
      >
        {({ items, next }) => (
          <>
            {items.length ? (
              <Rows grants={grants} items={items} confirm={confirm} />
            ) : (
              <div className="p-8 text-center" role="status">
                <p>{t(q || status || roleId ? 'noMatch' : 'empty')}</p>
                {(q || status || roleId) && (
                  <button
                    className={button}
                    onClick={() => {
                      setSearch('')
                      setQuery('')
                      setStatus('')
                      setRole('')
                      setHistory([])
                    }}
                  >
                    {t('clear')}
                  </button>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-line px-5 py-3">
              <span className="text-sm text-muted" role="status">
                {t('page')} {history.length + 1}
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  className={button}
                  disabled={!after}
                  onClick={() => setHistory(history.slice(0, -1))}
                >
                  ← {t('prev')}
                </button>
                <button
                  className={button}
                  disabled={!next}
                  onClick={() => next && setHistory([...history, next])}
                >
                  {t('next')} →
                </button>
              </div>
            </div>
          </>
        )}
      </Query>
    </section>
  )
}

export function Rows({
  items,
  confirm,
  grants,
}: {
  grants: string[]
  items: DirectoryUser[]
  confirm: Confirm
}) {
  const t = useLabels()
  const state = useContext(SessionContext)?.state
  const canAct = (user: User) =>
    state?.status === 'authenticated' && user.id === state.identity.userId
      ? false
      : user.status === 'active'
        ? grants.includes('users.disable')
        : user.status === 'disabled' && grants.includes('users.reactivate')
  const menu = items.some(canAct)
  const showRoles = grants.includes('roles.read')
  return (
    <div className="overflow-x-auto focus-visible:-outline-offset-2" tabIndex={0} role="region" aria-label={t('users')}>
      <table className="w-full border-collapse text-left max-sm:[&_tr]:grid max-sm:[&_tr]:grid-cols-[1fr_auto] max-sm:[&_td]:min-w-0 max-sm:[&_td]:px-4 max-sm:[&_td]:py-2 max-sm:[&_tbody_tr]:py-2">
        <thead className="bg-canvas text-xs text-muted max-sm:sr-only">
          <tr>
            <th className="px-5 py-3" scope="col">
              {t('user')}
            </th>
            <th scope="col">{t('status')}</th>
            {showRoles && (
              <th className="px-3" scope="col">
                {t('roles')}
              </th>
            )}
            {menu && (
              <th className="px-5 text-right" scope="col">
                {t('actions')}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((user) => (
            <tr
              className="border-0 border-t border-solid border-line hover:bg-hero/30"
              key={user.id}
            >
              <td className="px-5 py-4">
                <div className="flex items-center gap-3">
                  <Avatar email={user.email} />
                  <Link
                    className={link + ' text-heading! hover:text-accent!'}
                    to={path('users', user.id)}
                  >
                    {user.email}
                  </Link>
                </div>
              </td>
              <td className="max-sm:col-span-2">
                <Status status={user.status} />
              </td>
              {showRoles && (
                <td className="px-3 py-3 max-sm:col-span-2">
                  <span className="sr-only">{t('roles')} </span>
                  <div className="flex flex-wrap gap-1.5">
                    {user.roles?.length === 0 && (
                      <span className="text-sm text-muted">{t('none')}</span>
                    )}
                    {user.roles?.map((role) => (
                      <span
                        key={role.id}
                        className="rounded-md bg-hero px-2 py-1 text-xs font-medium text-accent [overflow-wrap:anywhere]"
                      >
                        {role.isPrincipal ? t('principal') : role.name}
                      </span>
                    ))}
                  </div>
                </td>
              )}
              {menu && (
                <td className="px-5 text-right max-sm:col-start-2 max-sm:row-start-1">
                  {canAct(user) && (
                    <Actions name={user.email}>
                      <Query resource={'users/' + user.id} check={checks.detail}>
                        {(detail) =>
                          detail.actions.some(
                            (a) => a === 'users.disable' || a === 'users.reactivate',
                          ) ? (
                            <AccountActions user={detail} confirm={confirm} />
                          ) : (
                            <span data-unavailable="" />
                          )
                        }
                      </Query>
                    </Actions>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
