import { Fragment, useState } from 'react'
import type { ReactNode } from 'react'
import { checks } from './client.js'
import type { Permission, Projection, RoleDetail } from './client.js'
import { Query } from './Controls.tsx'
import type { Confirm } from './Controls.tsx'
import { button, card, input, link, path, useLabels } from './navigation.js'
import type { LabelKey } from './navigation.js'
import { Link } from 'react-router'

// Role detail also works with just the assigned IDs, without reading the catalog.
type ListedPermission = { id: string; description?: string; principalOnly?: boolean }
// Preserve descriptions supplied by an application, including overrides of built-ins.
const defaults = new Map<string, [string, LabelKey]>([
  ['users.read', ['Consultar cuentas', 'nativeUsersRead']],
  ['users.register', ['Registrar cuentas', 'nativeUsersRegister']],
  ['users.disable', ['Deshabilitar cuentas', 'nativeUsersDisable']],
  ['users.reactivate', ['Reactivar cuentas', 'nativeUsersReactivate']],
  ['activation.regenerate', ['Regenerar activaciones', 'nativeActivationRegenerate']],
  ['activation.revoke', ['Revocar activaciones', 'nativeActivationRevoke']],
  ['permissions.read', ['Consultar el catálogo', 'nativePermissionsRead']],
  ['roles.read', ['Consultar roles y asignaciones', 'nativeRolesRead']],
  ['roles.create', ['Crear roles', 'nativeRolesCreate']],
  ['roles.rename', ['Renombrar roles', 'nativeRolesRename']],
  ['roles.delete', ['Eliminar roles', 'nativeRolesDelete']],
  ['roles.assign', ['Asignar roles ordinarios', 'nativeRolesAssign']],
  ['roles.revoke', ['Retirar roles ordinarios', 'nativeRolesRevoke']],
  ['roles.grant-permission', ['Añadir permisos operativos', 'nativeRolesGrantPermission']],
  ['roles.revoke-permission', ['Retirar permisos operativos', 'nativeRolesRevokePermission']],
  ['roles.manage-delegation', ['Configurar ámbitos delegables', 'nativeRolesManageDelegation']],
  ['roles.manage-admin', ['Administrar autoridad administrativa', 'nativeRolesManageAdmin']],
  ['swagger.read', ['Consultar Swagger', 'nativeSwaggerRead']],
])
function useLocalized<T extends ListedPermission>(items: T[]) {
  const t = useLabels()
  return items.map((item) => {
    const original = defaults.get(item.id)
    return original && item.description === original[0]
      ? { ...item, description: t(original[1]) }
      : item
  })
}

function groups<T extends ListedPermission>(items: T[], search: string) {
  const query = search.trim().toLowerCase()
  const result = new Map<string, T[]>()
  for (const item of items) {
    if (!(item.id + ' ' + (item.description ?? '')).toLowerCase().includes(query)) continue
    const category = item.id.split('.')[0]
    if (!result.has(category)) result.set(category, [])
    result.get(category)?.push(item)
  }
  return [...result]
}

function Label({ item }: { item: ListedPermission }) {
  const t = useLabels()
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 text-left text-sm [overflow-wrap:anywhere]">
      <div className="min-w-0 flex-1 basis-28">
        {item.description && <strong>{item.description}</strong>}
        <code className="mt-1 block text-xs text-muted">{item.id}</code>
      </div>
      {item.principalOnly && (
        <span className="ml-auto rounded-md bg-hero px-2 py-1 text-xs text-accent">
          {t('reserved')}
        </span>
      )}
    </div>
  )
}
const groupClass = 'bg-canvas px-5 py-3 text-left text-[13px] font-semibold text-muted'
function Category({ name }: { name: string }) {
  const t = useLabels()
  if (
    name === 'users' ||
    name === 'roles' ||
    name === 'activation' ||
    name === 'permissions' ||
    name === 'swagger'
  )
    return t(name)
  return name
}

export function Catalog() {
  const t = useLabels()
  return (
    <>
      <h1 className="m-0 text-3xl tracking-tight">{t('permissions')}</h1>
      <p className="mt-1 mb-6 text-muted">{t('catalogHelp')}</p>
      <Query resource="permissions" check={checks.permissions}>
        {(items) => <PermissionList items={items} heading="h2" />}
      </Query>
    </>
  )
}

export function PermissionList<T extends ListedPermission>({
  items,
  control,
  heading: Heading = 'h3',
}: {
  heading?: 'h2' | 'h3'
  items: T[]
  control?: (item: T) => ReactNode
}) {
  const t = useLabels()
  const [search, setSearch] = useState('')
  const sections = groups(useLocalized(items), search)
  return (
    <section className={card + ' overflow-hidden p-0!'}>
      <div className="p-5">
        <input
          type="search"
          className={input + ' max-w-[420px]'}
          placeholder={t('findPermission')}
          aria-label={t('findPermission')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {!sections.length && (
        <p role="status" className="p-5 text-center">
          {t(search ? 'noMatch' : 'empty')}
        </p>
      )}
      {sections.map(([name, rows]) => (
        <div key={name}>
          <Heading className={groupClass + ' m-0'}>
            <Category name={name} />
          </Heading>
          {rows.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-4 border-0 border-t border-solid border-line px-5 py-4"
            >
              <Label item={item} />
              {control?.(item)}
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}

export function PermissionToggle({
  role,
  item,
  context,
  confirm,
}: {
  role: Projection
  item: Permission
  context?: RoleDetail
  confirm: Confirm
}) {
  const t = useLabels()
  const checked = role.permissions.includes(item.id)
  const allowed =
    !role.isPrincipal &&
    !item.principalOnly &&
    context?.id === role.id &&
    (checked ? context.actions.revoke : context.actions.grant).includes(item.id)
  return (
    <input
      type="checkbox"
      className="m-0 size-6 shrink-0 cursor-pointer pointer-coarse:size-8 align-middle accent-brand disabled:cursor-default"
      aria-label={item.description + ' · ' + role.name}
      title={allowed ? t(checked ? 'withdraw' : 'grant') : t('locked')}
      checked={checked}
      disabled={!allowed}
      onChange={() => {
        if (allowed)
          confirm(
            { action: checked ? 'withdraw' : 'grant', roleId: role.id, permissionId: item.id },
            role.name + ' · ' + item.description + ' (' + item.id + ')',
          )
      }}
    />
  )
}

export function Matrix({
  roles,
  search = '',
  items,
  confirm,
  canEdit,
  context,
  select,
}: {
  roles: Projection[]
  search?: string
  items: Permission[]
  confirm: Confirm
  canEdit: boolean
  context?: RoleDetail
  select: (id: string) => void
}) {
  const t = useLabels()
  const sections = groups(useLocalized(items), search)
  return (
    <>
      <div
        className="max-h-[70dvh] overflow-auto scroll-pt-40 scroll-pl-36 focus-visible:-outline-offset-2 sm:scroll-pl-84"
        tabIndex={0}
        role="region"
        aria-label={t('matrix')}
      >
        <table
          className="w-full border-collapse text-center [&_:focus-visible]:scroll-m-2"
          onFocus={({ target }) => {
            if (target.matches(':focus-visible'))
              target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
          }}
        >
          <thead className="sticky top-0 z-20 bg-canvas text-sm">
            <tr>
              <th
                className="sticky left-0 z-10 w-32 min-w-28 bg-canvas px-2 py-4 text-left sm:min-w-80"
                scope="col"
              >
                {t('permission')}
              </th>
              {roles.map((role) => (
                <th key={role.id} scope="col" className="min-w-32 p-3 align-bottom">
                  <Link className={link + ' mx-auto block max-w-48'} to={path('roles', role.id)}>
                    {role.isPrincipal ? t('principal') : role.name}
                  </Link>
                  <div className="mt-2 flex min-h-10 items-center justify-center">
                    {role.isPrincipal ? (
                      <span className="text-xs text-muted">{t('protectedRole')}</span>
                    ) : (
                      canEdit && (
                        <button
                          className={button + ' min-h-9! aria-pressed:bg-hero'}
                          aria-label={t(context?.id === role.id ? 'done' : 'edit') + ' · ' + role.name}
                          aria-pressed={context?.id === role.id}
                          onClick={() => select(context?.id === role.id ? '' : role.id)}
                        >
                          {t(context?.id === role.id ? 'done' : 'edit')}
                        </button>
                      )
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map(([name, rows]) => (
              <Fragment key={name}>
                <tr>
                  <th colSpan={roles.length + 1} className={groupClass}>
                    <Category name={name} />
                  </th>
                </tr>
                {rows.map((item) => (
                  <tr className="border-0 border-t border-solid border-line" key={item.id}>
                    <th scope="row" className="sticky left-0 bg-panel px-2 py-4 font-normal">
                      <Label item={item} />
                    </th>
                    {roles.map((role) => (
                      <td key={role.id}>
                        <PermissionToggle
                          role={role}
                          context={context}
                          item={item}
                          confirm={confirm}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {!sections.length && (
        <p className="p-4 text-center" role="status">
          {t('noMatch')}
        </p>
      )}
    </>
  )
}
