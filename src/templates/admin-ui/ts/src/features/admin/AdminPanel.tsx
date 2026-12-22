import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router'
import { Denied } from './Overlays.tsx'
import { Roles, RolePage } from './Roles.tsx'
import { Catalog } from './Permissions.tsx'
import { Account } from './Account.tsx'
import { Directory } from './Directory.tsx'
import { Query } from './Controls.tsx'
import { checks, uuid } from './client.js'
import { available, button, link, path, useLabels } from './navigation.js'
import type { Section } from './navigation.js'

export function AdminEntry() {
  return (
    <Query resource="me/permissions" check={checks.grants}>
      {(grants) => <EntryLink grants={grants} />}
    </Query>
  )
}
function firstSection(grants: string[]) {
  const tabs = available(grants)
  return tabs.find((tab) => grants.includes(tab + '.read')) ?? tabs[0]
}
export function EntryLink({ grants }: { grants: string[] }) {
  const t = useLabels()
  const first = firstSection(grants)
  return first ? (
    <Link className={button + ' mr-3 mb-2'} to={path(first)}>
      {t('admin')}
    </Link>
  ) : null
}

export function AdminPanel() {
  const location = useLocation()
  return (
    <main
      id="route-heading"
      tabIndex={-1}
      className="outline-none mx-auto box-border w-full min-w-0 max-w-[1280px] flex-1 px-4 py-6 text-[15px] leading-normal sm:px-8 sm:py-10"
    >
      <Query key={location.pathname} resource="me/permissions" check={checks.grants}>
        {(grants) => <AdminRoutes grants={grants} />}
      </Query>
    </main>
  )
}

export function AdminRoutes({ grants }: { grants: string[] }) {
  const t = useLabels()
  const tabs = available(grants)
  const first = firstSection(grants)
  const denied = <Denied />
  return (
    <Routes>
      <Route index element={first ? <Navigate replace to={path(first)} /> : denied} />
      {tabs.map((section) => (
        <Route
          key={section}
          path={section}
          element={
            <>
              <div className="mb-3 text-lg font-bold">{t('admin')}</div>
              <nav
                aria-label={t('admin')}
                className="mb-7 flex flex-wrap gap-x-6 border-0 border-b border-solid border-line sm:mb-9 sm:gap-x-8"
              >
                {tabs.map((tab) => (
                  <Link
                    key={tab}
                    to={path(tab)}
                    aria-current={section === tab ? 'page' : undefined}
                    className="border-0 border-b-3 border-solid border-transparent py-3 font-semibold text-muted hover:text-accent aria-[current=page]:border-brand aria-[current=page]:text-accent"
                  >
                    {t(tab)}
                  </Link>
                ))}
              </nav>
              {section === 'users' ? (
                <Directory grants={grants} />
              ) : section === 'roles' ? (
                <Roles grants={grants} />
              ) : (
                <Catalog />
              )}
            </>
          }
        />
      ))}
      <Route
        path="users/:id"
        element={grants.includes('users.read') ? <UserPage grants={grants} /> : denied}
      />
      <Route
        path="roles/:id"
        element={grants.includes('roles.read') ? <RolePage grants={grants} /> : denied}
      />
      <Route
        path="roles/:id/authority"
        element={
          grants.includes('roles.read') && grants.includes('roles.manage-delegation') ? (
            <RolePage grants={grants} authority />
          ) : (
            denied
          )
        }
      />
      <Route path="*" element={denied} />
    </Routes>
  )
}

function Crumbs({ section, name }: { section: Section; name: string }) {
  const t = useLabels()
  return (
    <nav
      aria-label={t('trail')}
      className="mb-6 flex flex-wrap items-center gap-2 text-sm text-muted"
    >
      {t('admin')} <span aria-hidden="true">›</span>{' '}
      <Link className={link} to={path(section)}>
        {t(section)}
      </Link>
      <span aria-hidden="true">›</span>{' '}
      <strong className="text-heading [overflow-wrap:anywhere]" aria-current="page">
        {name}
      </strong>
    </nav>
  )
}
function UserPage({ grants }: { grants: string[] }) {
  const { id } = useParams()
  const t = useLabels()
  return (
    <>
      <Crumbs section="users" name={t('account')} />
      {uuid(id) ? <Account key={id} id={id} grants={grants} /> : <p role="alert">{t('missing')}</p>}
    </>
  )
}
