import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { checks, uuid } from './client.js'
import type { Role, RoleDetail, Projection } from './client.js'
import { Operations, Query } from './Controls.tsx'
import type { Confirm } from './Controls.tsx'
import { Matrix, PermissionList, PermissionToggle } from './Permissions.tsx'
import { Actions, Modal, Denied } from './Overlays.tsx'
import { Authority } from './Authority.tsx'
import { button, card, input, link, path, primary, useLabels } from './navigation.js'

const badge = 'inline-block rounded-md bg-hero px-2 py-1 text-xs text-accent'
const row = 'border-0 border-t border-solid border-line'
const actionLink = 'flex items-center gap-4 p-5 hover:bg-hero'
const title = 'm-0 text-3xl tracking-tight [overflow-wrap:anywhere]'

export function Roles({ grants }: { grants: string[] }) {
  const t = useLabels()
  const [search, setSearch] = useState('')
  const [permissionSearch, setPermissionSearch] = useState('')
  const [matrix, setMatrix] = useState(false)
  const [selected, select] = useState('')
  const canRead = grants.includes('permissions.read')
  const canEdit =
    grants.includes('roles.grant-permission') || grants.includes('roles.revoke-permission')
  function filter<T extends Role>(roles: T[]) {
    return roles.filter((r) =>
      (r.isPrincipal ? t('principal') : r.name).toLowerCase().includes(search.trim().toLowerCase()),
    )
  }
  return (
    <Operations>
      {(confirm) => (
        <>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className={title}>{t('roles')}</h1>
              <p className="mt-1 mb-0 text-muted">{t('rolesHelp')}</p>
            </div>
            {grants.includes('roles.create') && (
              <button
                className={primary}
                onClick={() => confirm({ action: 'create', name: '' }, '')}
              >
                ＋ {t('create')}
              </button>
            )}
          </div>
          <section className={card + ' overflow-hidden p-0!'}>
            <div className="flex flex-wrap items-center gap-3 p-5">
              <input
                type="search"
                placeholder={t('findRole')}
                aria-label={t('findRole')}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  select('')
                }}
                className={input + ' max-w-[420px] flex-1 basis-48'}
              />
              {canRead && (
                <div
                  role="group"
                  aria-label={t('view')}
                  className="flex flex-wrap gap-1 rounded-lg bg-hero p-1"
                >
                  {(['list', 'matrix'] as const).map((mode) => (
                    <button
                      key={mode}
                      aria-pressed={matrix === (mode === 'matrix')}
                      className={
                        button + ' border-transparent! aria-[pressed=false]:bg-transparent!'
                      }
                      onClick={() => {
                        setMatrix(mode === 'matrix')
                        select('')
                      }}
                    >
                      {t(mode)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {matrix && (
              <div className="flex flex-wrap items-center gap-3 px-5 pb-4 text-sm text-muted">
                <input
                  className={input + ' max-w-[420px]'}
                  type="search"
                  placeholder={t('findPermission')}
                  aria-label={t('findPermission')}
                  value={permissionSearch}
                  onChange={(e) => setPermissionSearch(e.target.value)}
                />
                {t(canEdit ? 'matrixHelp' : 'readOnly')}
              </div>
            )}
            {canRead ? (
              <Query resource="roles?include=permissions" check={checks.projection}>
                {(all) => {
                  const roles = filter(all)
                  if (!roles.length)
                    return (
                      <p role="status" className="p-5 text-center">
                        {t('noMatch')}
                      </p>
                    )
                  if (!matrix) return <RoleTable roles={roles} grants={grants} confirm={confirm} />
                  return (
                    <Query resource="permissions" check={checks.permissions}>
                      {(items) => {
                        const draw = (context?: RoleDetail) => (
                          <Matrix
                            roles={roles}
                            search={permissionSearch}
                            items={items}
                            confirm={confirm}
                            context={context}
                            canEdit={canEdit}
                            select={select}
                          />
                        )
                        return (
                          <Query
                            keepFallback
                            resource={selected ? 'roles/' + selected + '?context=true' : ''}
                            check={checks.role}
                            fallback={draw()}
                          >
                            {draw}
                          </Query>
                        )
                      }}
                    </Query>
                  )
                }}
              </Query>
            ) : (
              <Query resource="roles" check={checks.roles}>
                {(items) => <RoleTable roles={filter(items)} grants={grants} confirm={confirm} />}
              </Query>
            )}
          </section>
        </>
      )}
    </Operations>
  )
}

export function RoleTable({
  roles,
  grants,
  confirm,
}: {
  roles: (Role | Projection)[]
  grants: string[]
  confirm: Confirm
}) {
  const t = useLabels()
  const [blocked, setBlocked] = useState<RoleDetail>()
  const counts = grants.includes('permissions.read')
  const management = grants.some((g) =>
    ['roles.rename', 'roles.delete', 'roles.manage-delegation'].includes(g),
  )
  if (!roles.length)
    return (
      <p role="status" className="p-5 text-center">
        {t('noMatch')}
      </p>
    )
  return (
    <div className="overflow-x-auto focus-visible:-outline-offset-2" tabIndex={0} role="region" aria-label={t('roles')}>
      <table className="w-full min-w-[540px] border-collapse text-left">
        <thead className="bg-canvas text-xs text-muted">
          <tr>
            <th scope="col" className="px-5 py-3">
              {t('roleName')}
            </th>
            {counts && <th scope="col">{t('assignedPermissions')}</th>}
            <th scope="col" className="px-5 text-right">
              {t('actions')}
            </th>
          </tr>
        </thead>
        <tbody>
          {roles.map((role) => (
            <tr key={role.id} className={row}>
              <td className="p-5">
                <div className="flex items-center gap-3">
                  <span
                    className="grid size-9 shrink-0 place-items-center rounded-lg bg-hero text-lg text-accent"
                    aria-hidden="true"
                  >
                    {role.isPrincipal ? '◆' : '◇'}
                  </span>
                  <div>
                    <Link className={link + ' block text-heading!'} to={path('roles', role.id)}>
                      {role.isPrincipal ? t('principal') : role.name}
                    </Link>
                    {role.isPrincipal && <span className={badge}>{t('protectedRole')}</span>}
                  </div>
                </div>
              </td>
              {counts && <td>{'permissions' in role && role.permissions.length}</td>}
              <td className="px-5 py-3 text-right">
                <Link className={button} to={path('roles', role.id)}>
                  {t('permissions')}
                </Link>
                {(management || grants.includes('users.read')) && !role.isPrincipal && (
                  <Actions name={role.name}>
                    {!management ? (
                      <Link className={link} to={path('users') + '?roleId=' + role.id}>
                        {t('holders')}
                      </Link>
                    ) : (
                      <Query resource={'roles/' + role.id + '?context=true'} check={checks.role}>
                        {(context) => (
                          <RoleActions
                            role={context}
                            grants={grants}
                            confirm={confirm}
                            list
                            explain={() => setBlocked(context)}
                          />
                        )}
                      </Query>
                    )}
                  </Actions>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {blocked && <Blockers role={blocked} grants={grants} close={() => setBlocked(undefined)} />}
    </div>
  )
}

export function RoleActions({
  role,
  grants,
  confirm,
  list = false,
  explain,
}: {
  role: RoleDetail
  grants: string[]
  confirm: Confirm
  list?: boolean
  explain?: () => void
}) {
  const t = useLabels()

  if (role.isPrincipal) return null
  const { actions, name, id } = role
  const blocked = actions.blockers ?? []
  const holders = grants.includes('users.read')
  const authority = actions.delegationTargets && grants.includes('roles.manage-delegation')
  return (
    <div className="grid gap-1 text-left text-sm">
      {actions.rename && (
        <button
          className={button}
          onClick={() => confirm({ action: 'rename', roleId: id, name }, name)}
        >
          {t('rename')}
        </button>
      )}
      {list && holders && (
        <Link className={link} to={path('users') + '?roleId=' + id}>
          {t('holders')}
        </Link>
      )}
      {list && authority && (
        <Link className={link} to={path('roles', id) + '/authority'}>
          {t('authority')}
        </Link>
      )}
      {blocked.length > 0 ? (
        <button className={button} onClick={explain}>
          {t('whyBlocked')}
        </button>
      ) : (
        actions.delete && (
          <button
            className={button}
            onClick={() => confirm({ action: 'deleteRole', roleId: id }, name)}
          >
            {t('deleteRole')}
          </button>
        )
      )}
      {list && !holders && !authority && !actions.rename && !actions.delete && !blocked.length && (
        <span data-unavailable="" />
      )}
    </div>
  )
}
function Blockers({
  role,
  grants,
  close,
}: {
  role: RoleDetail
  grants: string[]
  close: () => void
}) {
  const t = useLabels()
  const { id, actions } = role
  const holders = grants.includes('users.read')
  const blocked = actions.blockers ?? []
  return (
    <Modal title={t('whyBlocked')} close={close}>
      <strong className="[overflow-wrap:anywhere]">{role.name}</strong>
      {blocked.includes('assignments') && (
        <p>
          {t('hasUsers')}{' '}
          {holders && (
            <Link className={link + ' mt-2 block w-fit'} to={path('users') + '?roleId=' + id}>
              {t('holders')}
            </Link>
          )}
        </p>
      )}
      {blocked.includes('delegation') && <p>{t('hasScopes')}</p>}
      {blocked.includes('delegation') &&
        actions.delegationTargets &&
        grants.includes('roles.manage-delegation') && (
          <Link className={link} to={path('roles', id) + '/authority'}>
            {t('authority')}
          </Link>
        )}
    </Modal>
  )
}

export function RolePage({ grants, authority = false }: { grants: string[]; authority?: boolean }) {
  const { id } = useParams()
  const [params] = useSearchParams()
  const origin = params.get('from')
  const from = grants.includes('users.read') && uuid(origin) ? origin : undefined
  const t = useLabels()
  const navigate = useNavigate()
  if (!uuid(id)) return <p role="alert">{t('missing')}</p>
  return (
    <Operations onDeleted={() => void navigate(path('roles'), { replace: true })}>
      {(confirm) => (
        <Query resource={'roles/' + id + '?context=true'} check={checks.role}>
          {(role) => (
            <RoleView
              role={role}
              grants={grants}
              authority={authority}
              from={from}
              confirm={confirm}
            />
          )}
        </Query>
      )}
    </Operations>
  )
}

export function RoleView({
  role,
  grants,
  authority,
  from,
  confirm,
}: {
  role: RoleDetail
  grants: string[]
  authority: boolean
  from?: string
  confirm: Confirm
}) {
  const t = useLabels()
  const [explain, setExplain] = useState(false)
  const { id, actions } = role
  const suffix = from ? '?from=' + from : ''
  const name = role.isPrincipal ? t('principal') : role.name
  const users = grants.includes('users.read')
  const manage =
    !role.isPrincipal && actions.delegationTargets && grants.includes('roles.manage-delegation')
  if (authority && !manage) return <Denied />
  return (
    <>
      <nav
        aria-label={t('trail')}
        className="mb-6 flex flex-wrap items-center gap-2 text-sm text-muted"
      >
        {t('admin')} ›{' '}
        <Link className={link} to={path('roles')}>
          {t('roles')}
        </Link>{' '}
        ›
        {authority && (
          <>
            <Link className={link} to={path('roles', id) + suffix}>
              {name}
            </Link>{' '}
            ›
          </>
        )}
        <strong className="text-heading [overflow-wrap:anywhere]" aria-current="page">
          {authority ? t('authority') : name}
        </strong>
      </nav>
      {users && from && (
        <Link className={link + ' mb-5 inline-block'} to={path('users', from)}>
          ← {t('returnAccount')}
        </Link>
      )}
      {authority ? (
        <Authority role={role} grants={grants} confirm={confirm} />
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className={title}>
                {name} {role.isPrincipal && <span className={badge}>{t('protectedRole')}</span>}
              </h1>
              <p className="mt-1 mb-0 text-muted">
                {t(role.isPrincipal ? 'principalHelp' : 'global')}
              </p>
            </div>
            {!role.isPrincipal &&
              (actions.rename || actions.delete || !!actions.blockers?.length) && (
                <>
                  <Actions name={name}>
                    <RoleActions
                      role={role}
                      grants={grants}
                      confirm={confirm}
                      explain={() => setExplain(true)}
                    />
                  </Actions>
                  {explain && (
                    <Blockers role={role} grants={grants} close={() => setExplain(false)} />
                  )}
                </>
              )}
          </div>
          {(users || manage) && (
            <section className={card + ' mb-7 overflow-hidden p-0!'}>
              {users && (
                <Link className={actionLink} to={path('users') + '?roleId=' + id}>
                  <span aria-hidden="true" className={badge}>
                    ◎
                  </span>
                  <span>
                    <strong>{t('holders')}</strong>
                    <small className="block text-muted">{t('holdersHelp')}</small>
                  </span>
                  <span className="ml-auto">›</span>
                </Link>
              )}
              {manage && (
                <Link
                  className={actionLink + ' ' + row}
                  to={path('roles', id) + '/authority' + suffix}
                >
                  <span aria-hidden="true" className={badge}>
                    ◇
                  </span>
                  <span>
                    <strong>{t('authority')}</strong>
                    <small className="block text-muted">{t('authorityIntro')}</small>
                  </span>
                  <span className="ml-auto">›</span>
                </Link>
              )}
            </section>
          )}
          <h2 className="text-xl">{t('rolePermissions')}</h2>
          {grants.includes('permissions.read') ? (
            <Query resource="permissions" check={checks.permissions}>
              {(items) => (
                <PermissionList
                  items={items}
                  control={(item) => (
                    <PermissionToggle item={item} role={role} context={role} confirm={confirm} />
                  )}
                />
              )}
            </Query>
          ) : (
            <PermissionList items={role.permissions.map((id) => ({ id }))} />
          )}
        </>
      )}
    </>
  )
}
