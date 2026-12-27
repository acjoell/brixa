import { apiRequest, readJson } from '../../http.js'
import { userIdPattern } from '../auth/authClient.js'
import { readActivationToken } from '../auth/activation.js'

export const statuses = ['active', 'pending_activation', 'pending_recovery', 'disabled'] as const
export type User = { id: string; email: string; status: (typeof statuses)[number] }
export type Detail = User & {
  actions: string[]
  activation?: { valid: boolean; expiresAt: string | null }
}
export type Role = { id: string; name: string; isPrincipal: boolean }
export type DirectoryUser = User & { roles?: Role[] }
type Page = { items: DirectoryUser[]; next: string | null }
export type Permission = { id: string; description: string; principalOnly: boolean }
export type Projection = Role & { permissions: string[] }
export type RoleDetail = Projection & {
  actions: {
    rename: boolean
    delete: boolean
    blockers?: string[]
    grant: string[]
    revoke: string[]
    delegationTargets?: string[]
    delegable?: string[]
  }
}
export type Scope = { targetRoleId: string; permissions: string[] }
type RoleChange =
  | { action: 'create'; name: string }
  | { action: 'rename'; roleId: string; name: string }
  | { action: 'deleteRole'; roleId: string }
  | { action: 'grant' | 'withdraw'; roleId: string; permissionId: string }
  | { action: 'addTarget' | 'dropTarget'; roleId: string; targetRoleId: string }
  | { action: 'extend' | 'reduce'; roleId: string; targetRoleId: string; permissionId: string }
export type Change =
  | RoleChange
  | { action: 'register'; email: string }
  | { action: 'disable' | 'reactivate' | 'regenerate' | 'revoke'; userId: string }
  | { action: 'assign' | 'remove'; userId: string; roleId: string }
export type Receipt = { activationUrl: string; expiresAt: string } | 'existing' | 'saved'

export function uuid(value: unknown): value is string {
  return typeof value === 'string' && userIdPattern.test(value)
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}
function user(value: unknown): value is User {
  return (
    record(value) &&
    uuid(value.id) &&
    typeof value.email === 'string' &&
    statuses.some((status) => status === value.status)
  )
}
function date(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}
function isRole(value: unknown): value is Role {
  return (
    record(value) &&
    uuid(value.id) &&
    typeof value.name === 'string' &&
    typeof value.isPrincipal === 'boolean'
  )
}
function isProjection(value: unknown): value is Projection {
  return record(value) && strings(value.permissions) && isRole(value)
}

export const checks = {
  grants: strings,
  page(value: unknown): value is Page {
    return (
      record(value) &&
      Array.isArray(value.items) &&
      value.items.every(user) &&
      (value.next === null || uuid(value.next))
    )
  },
  pageWithRoles(value: unknown): value is Page {
    return checks.page(value) && value.items.every((row) => checks.roles(row.roles))
  },
  detail(value: unknown): value is Detail {
    if (!record(value) || !strings(value.actions)) return false
    const a = value.activation
    if (!user(value)) return false
    return (
      a === undefined ||
      (record(a) && typeof a.valid === 'boolean' && (a.expiresAt === null || date(a.expiresAt)))
    )
  },
  roles(value: unknown): value is Role[] {
    return Array.isArray(value) && value.every(isRole)
  },
  projection(value: unknown): value is Projection[] {
    return Array.isArray(value) && value.every(isProjection)
  },
  role(value: unknown): value is RoleDetail {
    if (!record(value)) return false
    const a = value.actions
    return (
      isProjection(value) &&
      record(a) &&
      typeof a.rename === 'boolean' &&
      typeof a.delete === 'boolean' &&
      strings(a.grant) &&
      strings(a.revoke) &&
      (a.blockers === undefined || strings(a.blockers)) &&
      (a.delegationTargets === undefined ||
        (Array.isArray(a.delegationTargets) && a.delegationTargets.every(uuid))) &&
      (a.delegable === undefined || strings(a.delegable))
    )
  },
  scopes(value: unknown): value is Scope[] {
    return (
      Array.isArray(value) &&
      value.every((s) => record(s) && uuid(s.targetRoleId) && strings(s.permissions))
    )
  },
  permissions(value: unknown): value is Permission[] {
    return (
      Array.isArray(value) &&
      value.every(
        (p) =>
          record(p) &&
          typeof p.id === 'string' &&
          /^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.id) &&
          typeof p.description === 'string' &&
          typeof p.principalOnly === 'boolean',
      )
    )
  },
}

export function directoryResource(
  q: string,
  status: string,
  roleId: string,
  after?: string | null,
  includeRoles = false,
) {
  const query = new globalThis.URLSearchParams({ limit: '7' })
  if (includeRoles) query.set('include', 'roles')
  if (q) query.set('q', q)
  if (status) query.set('status', status)
  if (roleId) query.set('roleId', roleId)
  if (after) query.set('after', after)
  return 'users?' + query
}

export async function load<T>(
  resource: string,
  check: (v: unknown) => v is T,
  signal: AbortSignal,
) {
  const result = await apiRequest('/api/rbac/' + resource, 'GET', [200], signal)
  if (result.kind !== 'ok') throw result
  const parsed = await readJson(result.data, signal)
  if (parsed.kind !== 'ok' || !check(parsed.data)) throw new Error('Invalid response')
  return parsed.data
}

const endpoints = {
  register: 'register',
  regenerate: 'activation/regenerate',
  revoke: 'activation/revoke',
  disable: 'users/disable',
  reactivate: 'users/reactivate',
}

async function changeRole(command: RoleChange): Promise<Receipt> {
  const base = '/api/rbac/roles'
  if ('name' in command) {
    const create = command.action === 'create'
    const result = await apiRequest(
      create ? base : base + '/' + command.roleId,
      create ? 'POST' : 'PATCH',
      [create ? 201 : 200],
      undefined,
      { name: command.name },
    )
    if (result.kind !== 'ok') throw result
    const parsed = await readJson(result.data)
    if (
      parsed.kind !== 'ok' ||
      !record(parsed.data) ||
      !uuid(parsed.data.id) ||
      parsed.data.name !== command.name ||
      (!create && parsed.data.id !== command.roleId)
    )
      throw new Error('Invalid role')
    return 'saved'
  }
  let url = base + '/' + command.roleId
  if ('targetRoleId' in command) url += '/delegation/' + command.targetRoleId
  if ('permissionId' in command) url += '/permissions/' + encodeURIComponent(command.permissionId)
  const add = ['grant', 'addTarget', 'extend'].includes(command.action)
  const result = await apiRequest(url, add ? 'PUT' : 'DELETE', [204])
  if (result.kind !== 'ok') throw result
  return 'saved'
}

export async function change(command: Change): Promise<Receipt> {
  if (!('email' in command) && !('userId' in command)) return changeRole(command)
  const { action } = command
  const issue = action === 'register' || action === 'regenerate'
  const result =
    'roleId' in command
      ? await apiRequest(
          `/api/rbac/users/${command.userId}/roles/${command.roleId}`,
          action === 'assign' ? 'PUT' : 'DELETE',
          [204],
        )
      : await apiRequest(
          '/api/auth/' + endpoints[command.action],
          'POST',
          action === 'register' ? [200, 201] : issue ? [200] : [204],
          undefined,
          'email' in command ? { email: command.email } : { userId: command.userId },
        )
  if (result.kind !== 'ok') throw result
  if (!issue) return 'saved'
  const parsed = await readJson(result.data)
  if (parsed.kind !== 'ok' || !record(parsed.data)) throw new Error('Invalid response')
  const { created, userId, activationUrl, expiresAt } = parsed.data
  if (action === 'register') {
    if (result.data.status === 200 && created === false && uuid(userId)) return 'existing'
    if (result.data.status !== 201 || created !== true || !uuid(userId))
      throw new Error('Invalid registration')
  }
  if (typeof activationUrl !== 'string' || !date(expiresAt)) throw new Error('Invalid activation')
  const url = new globalThis.URL(activationUrl)
  if (!['http:', 'https:'].includes(url.protocol) || !readActivationToken(url.hash))
    throw new Error('Invalid activation')
  return { activationUrl, expiresAt }
}
