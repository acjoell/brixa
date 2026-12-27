import { useEffect } from 'react'
import { navigation } from '../../navigation.tsx'
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  createRoutesFromElements,
  matchRoutes,
  useLocation,
  useRoutes,
} from 'react-router'
import { AppFrame, BrandMark } from '../../AppFrame.tsx'
import { useAppContent } from '../../useAppContent.tsx'
import { ActivationView } from './ActivationView.tsx'
import { LoginView } from './AuthForms.tsx'
import { ProtectedRoute } from './ProtectedRoute.tsx'
import { SessionNotice } from './SessionNotice.tsx'
import { AccountView, WorkspaceView } from './WorkspaceView.tsx'
import { SessionProvider } from './SessionProvider.tsx'
import { useSession } from './sessionContext.js'
import messages from './messages.json'

type AppProps = {
  projectName?: string
  initialThemePreference?: string
}

function NotFound() {
  const { t } = useAppContent()
  return (
    <main className="mx-auto box-border w-full max-w-2xl flex-1 px-5 py-12">
      <h1 id="route-heading" tabIndex={-1} className="outline-none text-3xl font-semibold">
        {t('auth.notFoundTitle', messages.notFoundTitle)}
      </h1>
      <p className="text-muted">{t('auth.notFoundDetail', messages.notFoundDetail)}</p>
      <Link to="/" className="font-semibold text-accent underline underline-offset-4">
        {t('auth.notFoundBack', messages.notFoundBack)}
      </Link>
    </main>
  )
}

function PrivateEntry() {
  const { state } = useSession()
  if (state.status === 'authenticated') return <Navigate to="/app" replace />
  if (state.status === 'unauthenticated') return <Navigate to="/login" replace />
  return <SessionNotice titleKey="sessionTitle" />
}

function PublicLanding({ Welcome }: { Welcome: NonNullable<typeof navigation.Welcome> }) {
  const { state } = useSession()
  const { t } = useAppContent()
  const authenticated = state.status === 'authenticated'
  return (
    <Welcome
      loginLink={
        <Link
          className="inline-flex box-border min-h-11 items-center rounded-lg border border-solid border-control bg-panel px-5 py-2.5 text-sm font-semibold text-accent hover:bg-canvas hover:text-heading"
          to={authenticated ? '/app' : '/login'}
        >
          {authenticated
            ? t('auth.workspaceAction', messages.workspaceAction)
            : t('auth.loginAction', messages.loginAction)}
        </Link>
      }
    />
  )
}

const routes = createRoutesFromElements(
  <>
    {navigation.Welcome && (
      <Route path="/" element={<PublicLanding Welcome={navigation.Welcome} />} />
    )}
    <Route id="session-required">
      {!navigation.Welcome && <Route path="/" element={<PrivateEntry />} />}
      <Route path="/login" element={<LoginView />} />
      {navigation.alternateEntry && (
        <Route path={navigation.alternateEntry.path} element={<LoginView alternate />} />
      )}
      {navigation.challenge && (
        <Route path={navigation.challenge.path} element={navigation.challenge.element} />
      )}
      <Route element={<ProtectedRoute />}>
        <Route path="/app" element={<WorkspaceView>{navigation.workspaceLinks}</WorkspaceView>} />
        <Route path="/app/account" element={<AccountView />} />
        <Route path="/app/password" element={<AccountView changePassword />} />
        {navigation.protectedRoutes}
      </Route>
    </Route>
    <Route path="/activate" element={<ActivationView />} />
    <Route path="*" element={<NotFound />} />
  </>,
)

function requiresSession(pathname: string) {
  return (
    matchRoutes(routes, pathname)?.some(({ route }) => route.id === 'session-required') ?? false
  )
}

export function AuthRoutes({ projectName, initialThemePreference }: AppProps) {
  const { pathname } = useLocation()
  const { state } = useSession()
  const { t } = useAppContent()
  const content = useRoutes(routes)
  const translate = (key: keyof typeof messages) => t(`auth.${key}`, messages[key])
  const { Welcome } = navigation
  const home = Welcome || state.status !== 'authenticated' ? '/' : '/app'
  const login = translate('loginTitle')
  const app = translate('appTitle')
  const activation = translate('activationTitle')
  const notFound = translate('notFoundTitle')
  const titles = {
    '/': Welcome ? t('home.title') : translate('sessionTitle'),
    '/login': login,
    '/app': app,
    '/app/account': translate('accountSettings'),
    ...(navigation.challenge && { [navigation.challenge.path]: navigation.challenge.title(t) }),
    ...(navigation.alternateEntry && {
      [navigation.alternateEntry.path]: navigation.alternateEntry.title(t),
    }),
    '/app/password': translate('changePassword'),
    '/activate': activation,
  }
  const path = (pathname.replace(/\/+$/, '') || '/').toLowerCase()
  const sessionRequired = requiresSession(pathname)
  const title = Object.hasOwn(titles, path)
    ? titles[path as keyof typeof titles]
    : sessionRequired
      ? (navigation.pageTitle?.(path, t) ?? app)
      : notFound

  useEffect(() => {
    const heading =
      document.getElementById('route-heading') ?? document.getElementById('welcome-title')
    heading?.focus()
  }, [pathname])

  const guardedStatus = sessionRequired ? state.status : undefined
  useEffect(() => {
    if (guardedStatus && document.activeElement === document.body) {
      document.getElementById('route-heading')?.focus()
    }
  }, [guardedStatus])

  return (
    <AppFrame
      pageTitle={title}
      landing={!!Welcome && path === '/'}
      compact={
        path === navigation.challenge?.path ||
        path === navigation.alternateEntry?.path ||
        path === '/login' ||
        path === '/activate'
      }
      projectName={projectName}
      initialThemePreference={initialThemePreference}
      preferencesLabel={translate('preferences')}
      brand={
        <Link
          to={home}
          className="flex min-w-0 items-center gap-3 text-sm font-semibold text-heading [overflow-wrap:anywhere]"
        >
          <BrandMark alt="Brixa" />
          {projectName}
        </Link>
      }
      navigation={
        <>
          <Link to={home} className="hover:text-heading">
            {translate('home')}
          </Link>
          {state.status === 'authenticated' && path !== '/app/account' && (
            <Link to="/app/account" className="hover:text-heading">
              {translate('accountSettings')}
            </Link>
          )}
          {Welcome && state.status === 'authenticated' && path !== '/app' && (
            <Link to="/app" className="hover:text-heading">
              {app}
            </Link>
          )}
        </>
      }
    >
      <p className="sr-only" role="status">
        {title}
      </p>
      {content}
    </AppFrame>
  )
}

function SessionRouter(props: AppProps) {
  const { pathname } = useLocation()
  return (
    <SessionProvider required={requiresSession(pathname)}>
      <AuthRoutes {...props} />
    </SessionProvider>
  )
}

export default function AuthApp(props: AppProps) {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <SessionRouter {...props} />
    </BrowserRouter>
  )
}
