import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { MemoryRouter, Routes, Route } from 'react-router'
import { afterEach, it, expect, vi } from 'vitest'
import { AdminRoutes } from './AdminPanel.tsx'
import { RoleActions, RoleView } from './Roles.tsx'
import { Matrix, PermissionList } from './Permissions.tsx'
import { Coverage } from './Authority.tsx'
import { checks, change, load } from './client.js'
import type { Change } from './client.js'
import { adminRoot, path } from './navigation.js'
import messages from './messages.json'
// @@INSERT:imports@@

const id = '1f6e9b98-ec57-4720-b986-b2b816488ca9'
const targetRoleId = 'e714c6e0-42fa-4610-9ef7-9ef492fb6108'
const items = [
  { id: 'users.read', description: 'Read accounts', principalOnly: false },
  { id: 'roles.create', description: 'Create', principalOnly: true },
  { id: 'roles.assign', description: 'Assign', principalOnly: false },
]
const role = {
  id,
  name: 'Operator',
  isPrincipal: false,
  permissions: ['users.read'],
  actions: {
    grant: ['roles.assign'],
    revoke: ['users.read'],
    rename: true,
    delete: false,
    blockers: ['assignments', 'delegation'],
    delegationTargets: [targetRoleId],
    delegable: ['users.read'],
  },
}
const target = { id: targetRoleId, name: 'Reader', isPrincipal: false, permissions: [] }
const grants = ['roles.read', 'users.read', 'permissions.read', 'roles.manage-delegation']
const fetch = vi.fn<typeof globalThis.fetch>()
afterEach(() => {
  vi.unstubAllGlobals()
  fetch.mockReset()
})
function render(child: ReactNode, route = path('roles')) {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[route]}>{child}</MemoryRouter>)
}

it('mantiene separadas la matriz, el alta y la administración de otros roles', () => {
  const routes = (permissions: string[], url?: string) =>
    render(
      <Routes>
        <Route path={adminRoot + '/*'} element={<AdminRoutes grants={permissions} />} />
      </Routes>,
      url,
    )
  const read = routes(['roles.read'])
  const detail = render(
    <RoleView
      role={{ ...role, actions: { rename: false, delete: false, grant: [], revoke: [] } }}
      grants={['roles.read']}
      authority={false}
      confirm={vi.fn()}
    />,
  )
  expect(detail).toContain(messages.findPermission)
  expect(detail).toContain('users.read')
  expect(detail).not.toMatch(/checkbox|Read accounts/)
  expect(read).not.toContain(messages.matrix)
  expect(read).not.toContain(messages.create)
  expect(routes([...grants, 'roles.create'])).toContain(messages.create)
  expect(routes(grants)).toContain(messages.matrix)
  expect(routes(['roles.read'], path('roles', id) + '/authority')).toContain(messages.denied)
})

it('ordena los accesos globales y preserva la cuenta en la navegación', () => {
  const view = render(
    <RoleView
      role={role}
      from={targetRoleId}
      authority={false}
      grants={grants}
      confirm={vi.fn()}
    />,
  )
  expect(view).toContain(path('users', targetRoleId))
  expect(view).toContain(path('users') + '?roleId=' + id)
  expect(view).toContain(path('roles', id) + '/authority?from=' + targetRoleId)
  expect(view.indexOf(messages.holders)).toBeLessThan(view.indexOf(messages.authority))
  expect(view.indexOf(messages.authority)).toBeLessThan(view.indexOf(messages.rolePermissions))
  const own = { ...role, actions: { ...role.actions, delegationTargets: undefined } }
  expect(render(<RoleView role={own} authority grants={grants} confirm={vi.fn()} />)).toContain(
    messages.denied,
  )
})

it('ofrece explicación en lugar de eliminar con impedimentos y protege al Principal', () => {
  const actions = (r: typeof role) =>
    render(<RoleActions role={r} grants={grants} confirm={vi.fn()} />)
  expect(actions(role)).toContain(messages.whyBlocked)
  expect(actions(role)).not.toContain(messages.deleteRole)
  expect(actions({ ...role, actions: { ...role.actions, delete: true, blockers: [] } })).toContain(
    messages.deleteRole,
  )
  expect(actions({ ...role, isPrincipal: true })).toBe('')
})

it('proyecta la matriz con una lectura y solo habilita la columna y permisos autorizados', async () => {
  vi.stubGlobal('fetch', fetch)
  const response = globalThis.Response.json([
    role,
    target,
    { ...role, id: 'f414c6e0-42fa-4610-9ef7-9ef492fb6108', isPrincipal: true },
  ])
  fetch.mockResolvedValue(response)
  const roles = await load(
    'roles?include=permissions',
    checks.projection,
    new globalThis.AbortController().signal,
  )
  expect(response.bodyUsed).toBe(true)
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    '/api/rbac/roles?include=permissions',
    expect.objectContaining({ method: 'GET' }),
  )
  const markup = render(
    <Matrix
      roles={roles}
      items={items}
      canEdit
      context={role}
      select={vi.fn()}
      confirm={vi.fn()}
    />,
  )
  const boxes = markup.match(/<input type="checkbox"[^>]*>/g) ?? []
  expect(boxes).toHaveLength(9)
  expect(boxes.filter((el) => !el.includes(' disabled=""'))).toHaveLength(2)
  expect(boxes[0]).toContain('checked')
  expect(markup).toContain(messages.protectedRole)
  expect(checks.role({ ...role, actions: {} })).toBe(false)
})

it('el catálogo es consultivo y la cobertura incluye solo los identificadores delegables', () => {
  const list = render(<PermissionList items={items} />)
  expect(checks.permissions([{ ...items[0], id: '..' }])).toBe(false)
  expect(list).toContain(messages.reserved)
  expect(list).not.toMatch(/checkbox|<button/)
  const scope = render(
    <Coverage
      role={role}
      target={target}
      items={items}
      scope={{ targetRoleId, permissions: ['users.read'] }}
      confirm={vi.fn()}
    />,
  )
  expect(scope).toContain('checked')
  expect(scope).not.toMatch(/roles.create|roles.assign/)
})

const base = '/api/rbac/roles'
const resource = base + '/' + id
const scope = resource + '/delegation/' + targetRoleId
const permissionId = 'users.read'
const suffix = '/permissions/' + permissionId
const roleId = id
const name = 'Reader'
it.each([
  [{ action: 'create', name }, 'POST', base, 201],
  [{ action: 'rename', name, roleId }, 'PATCH', resource, 200],
  [{ action: 'deleteRole', roleId }, 'DELETE', resource, 204],
  [{ action: 'grant', roleId, permissionId }, 'PUT', resource + suffix, 204],
  [{ action: 'withdraw', roleId, permissionId }, 'DELETE', resource + suffix, 204],
  [{ action: 'addTarget', roleId, targetRoleId }, 'PUT', scope, 204],
  [{ action: 'dropTarget', roleId, targetRoleId }, 'DELETE', scope, 204],
  [{ action: 'extend', roleId, targetRoleId, permissionId }, 'PUT', scope + suffix, 204],
  [{ action: 'reduce', roleId, targetRoleId, permissionId }, 'DELETE', scope + suffix, 204],
] satisfies [Change, string, string, number][])(
  'envía una operación individual %j',
  async (command, method, url, status) => {
    vi.stubGlobal('fetch', fetch)
    const response =
      status === 204
        ? new globalThis.Response(null, { status })
        : globalThis.Response.json({ id, name }, { status })
    fetch.mockResolvedValue(response)
    expect(await change(command)).toBe('saved')
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      url,
      expect.objectContaining({
        method,
        credentials: 'same-origin',
        headers: expect.objectContaining({ 'X-Requested-With': 'XMLHttpRequest' }),
      }),
    )
    expect(fetch.mock.calls[0][1]?.body).toBe(status === 204 ? undefined : JSON.stringify({ name }))
    if (response.body) expect(response.bodyUsed).toBe(true)
  },
)

it('localizes only unmodified built-ins and keeps the matrix scrollable', () => {
  const permissions = [
    { ...items[0], description: 'Consultar cuentas' },
    { ...items[1], description: 'Custom role policy' },
    { ...items[0], id: 'orders.read', description: 'Consultar cuentas' },
  ]
  const html = render(<PermissionList items={permissions} />)
  expect(html).toContain(messages.nativeUsersRead)
  expect(html).toContain('Custom role policy')
  expect(html.match(/Consultar cuentas/g)).toHaveLength(1)
  const matrix = render(
    <Matrix
      roles={[role, target]}
      items={permissions}
      canEdit={false}
      select={vi.fn()}
      confirm={vi.fn()}
    />,
  )
  expect(matrix).toContain('sticky top-0')
  expect(matrix).toContain('overflow-auto')
  expect(matrix).toContain(messages.nativeUsersRead)
  expect(matrix).not.toContain('aria-pressed')
})
