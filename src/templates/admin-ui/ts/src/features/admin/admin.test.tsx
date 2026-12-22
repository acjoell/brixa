import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { SessionContext } from '../auth/sessionContext.js'
import { AdminRoutes, EntryLink } from './AdminPanel.tsx'
import { AccountView } from './Account.tsx'
import { Failure } from './Controls.tsx'
import { Notice, Modal } from './Overlays.tsx'
import { Rows } from './Directory.tsx'
import { change, checks, load, directoryResource } from './client.js'
import { adminRoot, path } from './navigation.js'
import messages from './messages.json'
// @@INSERT:imports@@

const id = '1f6e9b98-ec57-4720-b986-b2b816488ca9'
const roleId = 'e714c6e0-42fa-4610-9ef7-9ef492fb6108'
const user = { id, email: 'member@example.test', status: 'active' as const }
const role = { id: roleId, name: 'Reader', isPrincipal: false }
const fetch = vi.fn<typeof globalThis.fetch>()
afterEach(() => {
  vi.unstubAllGlobals()
  fetch.mockReset()
})

function page(route: string, grants: string[]) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[route]}>
      <EntryLink grants={grants} />
      <Routes>
        <Route path={adminRoot + '/*'} element={<AdminRoutes grants={grants} />} />
      </Routes>
    </MemoryRouter>,
  )
}

it('separa las consultas y bloquea el acceso directo antes de pedir datos', () => {
  const denied = page(path('users', id), [])
  expect(denied).toContain(messages.denied)
  expect(denied).toContain(messages.deniedTitle)
  expect(denied.match(/href="[^"]*"/g)).toEqual(['href="/app"'])
  expect(denied).toContain(messages.back)
  expect(page(path('users', id), ['users.register'])).toContain(messages.denied)
  const list = page(path('users'), ['users.read'])
  expect(list).toContain('href="' + path('users') + '"')
  expect(list).toContain(messages.search)
  expect(list).not.toContain(messages.register)
  expect(list).not.toContain(path('roles'))
  const account = page(path('users', id), ['users.read', 'roles.read'])
  expect(account).toContain(messages.trail)
  expect(account).not.toContain(path('roles'))
  expect(page(path('permissions'), ['permissions.read'])).not.toContain(path('users'))
})

it('enlaza por correo sin consultar una cuenta por fila', () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <Rows grants={['users.read']} items={[user]} confirm={vi.fn()} />
    </MemoryRouter>,
  )
  expect(html).toContain('href="' + path('users', id) + '"')
  expect(html).toContain(user.email)
  expect(html).not.toContain(messages.disable)
  expect(html).not.toContain(messages.copy)
  expect(html).not.toContain('popover')
  const menu = renderToStaticMarkup(
    <MemoryRouter>
      <Rows grants={['users.disable']} items={[user]} confirm={vi.fn()} />
    </MemoryRouter>,
  )
  expect(menu).toContain('popover="auto"')
  expect(menu).toContain('aria-expanded="false"')
  expect(menu).toContain('popoverTargetAction="toggle"')
  expect(menu).not.toContain('Open account')
  expect(menu).not.toContain(messages.copy)
})

function account(actions: string[], principal = false, pending = false) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SessionContext
        value={{
          state: { status: 'authenticated', identity: { userId: 'actor' } },
          retry: vi.fn(),
          login: vi.fn(),
          updatePassword: vi.fn(),
          logout: vi.fn(),
        }}
      >
        <AccountView
          user={{
            ...user,
            actions,
            ...(pending
              ? {
                  status: 'pending_activation' as const,
                  activation: { valid: true, expiresAt: null },
                }
              : {}),
          }}
          roles={[{ ...role, isPrincipal: principal }]}
          grants={['roles.assign', 'roles.revoke']}
          confirm={vi.fn()}
        />
      </SessionContext>
    </MemoryRouter>,
  )
}

it('usa acciones contextuales, protege al principal y conserva el origen del rol', () => {
  const html = account(['users.disable'])
  const technical = html.match(/<details class="[^"]*">([\s\S]*?)<\/details>/)?.[1]
  expect(technical).toContain(messages.technical)
  expect(technical).toContain(id)
  expect(technical).toContain(messages.copy)
  expect(html).toContain(messages.disable)
  expect(html).toContain(path('roles', roleId) + '?from=' + id)
  expect(html).toContain(messages.assign)
  expect(html).not.toContain(messages.regenerate)
  const protectedAccount = account([], true)
  expect(protectedAccount).toContain(messages.protected)
  for (const key of ['disable', 'assign', 'reviewRemoval'] as const)
    expect(protectedAccount).not.toContain(messages[key])
  const pending = account(['activation.regenerate'], false, true)
  expect(pending).toContain(messages.regenerate)
  expect(pending).not.toContain(messages.revoke)
  expect(pending).not.toContain(messages.assign)
})

it('consume el cursor real y conserva las opciones de transporte', async () => {
  vi.stubGlobal('fetch', fetch)
  const response = globalThis.Response.json({ items: [user], next: id })
  fetch.mockResolvedValue(response)
  const resource = directoryResource('member+test', 'active', roleId)
  const page = await load(resource, checks.page, new globalThis.AbortController().signal)
  expect(page.next).toBe(id)
  expect(resource).toBe('users?limit=7&q=member%2Btest&status=active&roleId=' + roleId)
  expect(directoryResource('member+test', 'active', roleId, page.next)).toBe(
    resource + '&after=' + id,
  )
  expect(directoryResource('', '', '')).toBe('users?limit=7')
  expect(response.bodyUsed).toBe(true)
  expect(fetch).toHaveBeenCalledWith(
    '/api/rbac/' + resource,
    expect.objectContaining({ credentials: 'same-origin', cache: 'no-store', method: 'GET' }),
  )
})

it.each([
  ['disable', 'POST', 'auth/users/disable'],
  ['reactivate', 'POST', 'auth/users/reactivate'],
  ['revoke', 'POST', 'auth/activation/revoke'],
  ['assign', 'PUT', 'rbac/users/' + id + '/roles/' + roleId],
  ['remove', 'DELETE', 'rbac/users/' + id + '/roles/' + roleId],
] as const)('aplica %s sin enviar campos adicionales', async (action, method, url) => {
  vi.stubGlobal('fetch', fetch)
  fetch.mockResolvedValue(new globalThis.Response(null, { status: 204 }))
  expect(
    await change(
      action === 'assign' || action === 'remove'
        ? { action, userId: id, roleId }
        : { action, userId: id },
    ),
  ).toBe('saved')
  const [target, options] = fetch.mock.calls[0]
  expect(target).toBe('/api/' + url)
  expect(options).toMatchObject({
    method,
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'same-origin',
  })
  expect(options?.body).toBe(method === 'POST' ? JSON.stringify({ userId: id }) : undefined)
})

it('solo entrega el enlace emitido en el alta o la regeneración', async () => {
  vi.stubGlobal('fetch', fetch)
  const issued = {
    activationUrl: 'https://example.test/activate#token=' + 'A'.repeat(43),
    expiresAt: '2030-01-01T00:00:00Z',
  }
  const register = { action: 'register' as const, email: user.email }
  fetch
    .mockResolvedValueOnce(
      globalThis.Response.json({ created: true, userId: id, ...issued }, { status: 201 }),
    )
    .mockResolvedValueOnce(globalThis.Response.json({ created: false, userId: id }))
    .mockResolvedValueOnce(globalThis.Response.json(issued))
  expect(await change(register)).toEqual(issued)
  expect(await change(register)).toBe('existing')
  expect(await change({ action: 'regenerate', userId: id })).toEqual(issued)
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/auth/register',
    '/api/auth/register',
    '/api/auth/activation/regenerate',
  ])
})

it.each([
  [401, 'expired'],
  [403, 'denied'],
  [404, 'missing'],
  [409, 'conflict'],
  [429, 'limited'],
  [503, 'failed'],
] as const)('informa el error %i sin repetir la mutación', async (status, key) => {
  vi.stubGlobal('fetch', fetch)
  fetch.mockResolvedValue(
    new globalThis.Response(null, {
      status,
      headers: status === 429 ? { 'Retry-After': '12' } : {},
    }),
  )
  const error = await change({ action: 'disable', userId: id }).catch((reason: unknown) => reason)
  expect(error).toMatchObject({ status, retryAfter: status === 429 ? '12' : null })
  const markup = renderToStaticMarkup(
    <SessionContext
      value={{
        state: { status: 'authenticated', identity: { userId: roleId } },
        retry: vi.fn(),
        login: vi.fn(),
        updatePassword: vi.fn(),
        logout: vi.fn(),
      }}
    >
      <Failure error={error} retry={vi.fn()} />
    </SessionContext>,
  )
  expect(markup).toContain(messages[key])
  expect(markup.includes('disabled=""')).toBe(status === 429)
  expect(markup.includes(messages.reload)).toBe(status !== 401)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('anuncia resultados flotantes y etiqueta el diálogo sin desplazar el contenido', () => {
  const dialog = renderToStaticMarkup(
    <Modal title={messages.addTarget} close={vi.fn()}>
      <select aria-label={messages.target} />
    </Modal>,
  )
  expect(dialog).toMatch(/<dialog aria-labelledby="([^"]+)"[^>]*><h2[^>]*id="\1"/)
  for (const error of [false, true]) {
    const html = renderToStaticMarkup(
      <Notice error={error} close={vi.fn()}>
        {error ? messages.failed : messages.saved}
      </Notice>,
    )
    expect(html).toContain(error ? 'role="alert"' : 'role="status"')
    expect(html).toContain('fixed')
    expect(html).toContain(messages.dismiss)
  }
})

it('distinguishes unassigned accounts from withheld memberships', () => {
  const page = { items: [{ ...user, roles: [role] }], next: null }
  expect(checks.pageWithRoles(page)).toBe(true)
  expect(checks.pageWithRoles({ items: [user], next: null })).toBe(false)
  expect(checks.pageWithRoles({ items: [{ ...user, roles: [{}] }], next: null })).toBe(false)
  expect(directoryResource('member', 'active', roleId, id, true)).toBe(
    'users?limit=7&include=roles&q=member&status=active&roleId=' + roleId + '&after=' + id,
  )
  const table = (grants: string[], roles: (typeof role)[]) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <Rows grants={grants} items={[{ ...user, roles }]} confirm={vi.fn()} />
      </MemoryRouter>,
    )
  const grants = ['users.read', 'roles.read']
  expect(table(grants, [role])).toContain(role.name)
  expect(table(grants, [])).toContain(messages.none)
  expect(table(['users.read'], [role])).not.toContain(role.name)
  expect(table(['users.read'], [])).not.toContain(messages.none)
})
