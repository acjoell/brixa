import { createContext } from 'react'
import { useAppContent } from '../../useAppContent.jsx'
import messages from './messages.json'

export const adminRoot = '/admin'
export const sections = ['users', 'roles', 'permissions'] as const
export type Section = (typeof sections)[number]

export function available(grants: string[]) {
  return sections.filter(
    (section) =>
      grants.includes(section + '.read') ||
      (section === 'users' && grants.includes('users.register')),
  )
}

export function path(section: Section, id?: string) {
  return adminRoot + '/' + section + (id ? '/' + id : '')
}

export type LabelKey = keyof typeof messages
export function useLabels() {
  const { t } = useAppContent()
  return (key: LabelKey) => t(`auth.admin.${key}`, messages[key])
}

export const button =
  'inline-flex min-h-11 box-border items-center justify-center rounded-lg border border-solid border-control bg-panel px-3 text-sm font-semibold text-heading hover:bg-hero cursor-pointer disabled:opacity-60 disabled:cursor-default [font-family:inherit]'
export const primary = button + ' border-transparent! bg-brand! text-white! hover:bg-brand-hover!'
export const input =
  'focus-visible:outline-offset-2 [label_&]:mt-3 block min-w-0 w-full min-h-11 box-border rounded-lg border border-solid border-control bg-panel px-3 text-base sm:text-sm text-heading [font-family:inherit]'
export const card = 'min-w-0 rounded-2xl border border-solid border-line bg-panel p-4 sm:p-6'
export const link =
  'font-semibold text-accent hover:underline underline-offset-4 [overflow-wrap:anywhere]'
export const revisions = createContext({ role: 0, scope: 0, user: 0 })
