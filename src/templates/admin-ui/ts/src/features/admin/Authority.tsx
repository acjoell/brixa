import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { checks } from './client.js'
import type { Permission, Role, RoleDetail, Scope } from './client.js'
import { Query } from './Controls.tsx'
import type { Confirm } from './Controls.tsx'
import { Actions, Modal } from './Overlays.tsx'
import { PermissionList } from './Permissions.tsx'
import { button, card, input, primary, link, useLabels } from './navigation.js'

type Props = { role: RoleDetail; grants: string[]; confirm: Confirm }
export function Authority(props: Props) {
  return (
    <Query resource="roles" check={checks.roles}>
      {(roles) => (
        <Query resource={'roles/' + props.role.id + '/delegation'} check={checks.scopes}>
          {(scopes) => <Targets {...props} roles={roles} scopes={scopes} />}
        </Query>
      )}
    </Query>
  )
}

function Targets({
  role,
  grants,
  confirm,
  roles,
  scopes,
}: Props & { roles: Role[]; scopes: Scope[] }) {
  const t = useLabels()
  const [params] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const [selected, setSelected] = useState('')
  const canRead = grants.includes('permissions.read')
  const targets = roles.filter(
    (r) => !r.isPrincipal && role.actions.delegationTargets?.includes(r.id),
  )
  const candidates = targets.filter((r) => !scopes.some((s) => s.targetRoleId === r.id))
  const target = candidates.find((r) => r.id === selected)
  const current = params.get('target')
  useEffect(() => {
    document.getElementById('route-heading')?.focus()
  }, [current])
  const scope = scopes.find((s) => s.targetRoleId === current)
  const destination = targets.find((r) => r.id === current)
  function location(id?: string) {
    const next = new globalThis.URLSearchParams(params)
    if (id) next.set('target', id)
    else next.delete('target')
    return { search: next.toString() }
  }
  if (current)
    return (
      <>
        <Link className={link} to={location()}>
          ← {t('backTargets')}
        </Link>
        {canRead && scope && destination ? (
          <div className="mt-5">
            <h1 className="text-3xl tracking-tight">{t('coverageTitle')}</h1>
            <p className="[overflow-wrap:anywhere]">
              {t('source')} <strong>{role.name}</strong> → {t('target')}{' '}
              <strong>{destination.name}</strong>
            </p>
            <p className="text-sm text-muted">
              {t('authorityHelp')} {t('coverageHelp')}
            </p>
            <Query resource="permissions" check={checks.permissions}>
              {(items) => (
                <Coverage
                  role={role}
                  scope={scope}
                  target={destination}
                  items={items}
                  confirm={confirm}
                />
              )}
            </Query>
          </div>
        ) : (
          <p role="alert">{t('missing')}</p>
        )}
      </>
    )
  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-3xl tracking-tight">{t('authority')}</h1>
          <p className="mt-1 text-muted [overflow-wrap:anywhere]">
            {t('source')} <strong>{role.name}</strong>
          </p>
        </div>
        {candidates.length ? (
          <button
            className={primary}
            onClick={() => {
              setSelected('')
              setAdding(true)
            }}
          >
            ＋ {t('addTarget')}
          </button>
        ) : (
          <p>{t('noTargets')}</p>
        )}
      </div>
      <p className="mb-6 rounded-lg bg-hero p-4 text-sm text-muted">{t('authorityHelp')}</p>
      {adding && (
        <Modal title={t('addTarget')} close={() => setAdding(false)}>
          <label className="block">
            {t('target')}
            <select
              className={input}
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">—</option>
              {candidates.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className={primary + ' mt-4 w-full'}
            disabled={!target}
            onClick={() => {
              if (!target) return
              setAdding(false)
              confirm(
                { action: 'addTarget', roleId: role.id, targetRoleId: target.id },
                role.name + ' → ' + target.name,
              )
            }}
          >
            {t('addTarget')}
          </button>
        </Modal>
      )}
      <section className={card}>
        <h2 className="mt-0 text-xl">{t('targets')}</h2>
        {!scopes.length && <p className="text-muted">{t('noScopes')}</p>}
        {scopes.map((s) => {
          const dest = targets.find((r) => r.id === s.targetRoleId)
          if (!dest)
            return (
              <p key={s.targetRoleId} role="alert">
                {t('conflict')}
              </p>
            )
          return (
            <div
              key={dest.id}
              className="flex flex-wrap items-center gap-3 border-0 border-t border-solid border-line py-4"
            >
              <div className="mr-auto min-w-0">
                <strong className="[overflow-wrap:anywhere]">{dest.name}</strong>
                <small className="block text-muted">
                  {t('coverage')} · {s.permissions.length}
                </small>
              </div>
              {canRead ? (
                <Link className={button} to={location(dest.id)}>
                  {t('configure')}
                </Link>
              ) : (
                s.permissions.map((id) => <code key={id}>{id}</code>)
              )}
              <Actions name={dest.name}>
                <button
                  className={button}
                  onClick={() =>
                    confirm(
                      { action: 'dropTarget', roleId: role.id, targetRoleId: dest.id },
                      role.name + ' → ' + dest.name,
                    )
                  }
                >
                  {t('dropTarget')}
                </button>
              </Actions>
            </div>
          )
        })}
      </section>
    </>
  )
}

export function Coverage({
  role,
  target,
  scope,
  items,
  confirm,
}: {
  role: RoleDetail
  target: Role
  scope: Scope
  items: Permission[]
  confirm: Confirm
}) {
  const t = useLabels()
  const eligible = items.filter((p) => !p.principalOnly && role.actions.delegable?.includes(p.id))
  return (
    <PermissionList
      items={eligible}
      control={(item) => {
        const checked = scope.permissions.includes(item.id)
        const action = checked ? 'reduce' : 'extend'
        return (
          <input
            type="checkbox"
            className="size-6 shrink-0 cursor-pointer pointer-coarse:size-8 accent-brand"
            checked={checked}
            aria-label={t(action) + ' · ' + target.name + ' · ' + item.description}
            onChange={() =>
              confirm(
                { action, roleId: role.id, targetRoleId: target.id, permissionId: item.id },
                role.name + ' → ' + target.name + ' · ' + item.id,
              )
            }
          />
        )
      }}
    />
  )
}
