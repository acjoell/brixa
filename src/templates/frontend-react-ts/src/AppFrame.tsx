import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { ThemeSelector } from './ThemeSelector.tsx'
import { useAppContent } from './useAppContent.tsx'

const brandPath = `${import.meta.env.BASE_URL}brand/`
const repository = 'https://github.com/acjoell/brixa'

export function BrandMark({ alt = '' }: { alt?: string }) {
  return (
    <img
      src={`${brandPath}logo.png`}
      width="848"
      height="939"
      alt={alt}
      className="h-auto w-8 shrink-0 rounded-md"
    />
  )
}

export function AppFrame({
  projectName = '',
  pageTitle,
  landing = true,
  initialThemePreference,
  navigation,
  brand,
  preferencesLabel,
  compact = false,
  children,
}: {
  projectName?: string
  pageTitle?: string
  landing?: boolean
  initialThemePreference?: string
  navigation?: ReactNode
  brand?: ReactNode
  preferencesLabel?: string
  compact?: boolean
  children: ReactNode
}) {
  const { LanguageSelector, t } = useAppContent()
  const title = pageTitle ?? t('home.title')
  const description = landing ? t('home.subtitle') : title

  useEffect(() => {
    document.title = projectName ? `${title} · ${projectName}` : title
    const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    if (meta) meta.content = description
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    const publicTags = Array.from(document.head.querySelectorAll('[data-landing]'))
    if (!publicTags.length || !robots) return
    if (!landing || document.location.pathname !== '/') {
      robots.content = 'noindex, nofollow'
      publicTags.forEach(tag => tag.remove())
      return () => {
        document.head.append(...publicTags)
      }
    }
    robots.content = 'index, follow'
    const ogTitle = document.querySelector<HTMLMetaElement>('meta[data-landing][property="og:title"]')
    const ogDescription = document.querySelector<HTMLMetaElement>('meta[data-landing][property="og:description"]')
    if (ogTitle) ogTitle.content = document.title
    if (ogDescription) ogDescription.content = description
  }, [title, projectName, description, landing])

  return (
    <div className="flex min-h-svh flex-col [overflow-wrap:anywhere]">
      <header className={compact ? undefined : 'border-b border-line'}>
        <div
          className={
            compact && !brand
              ? 'flex justify-end px-5 py-3 sm:px-8'
              : 'mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-4 sm:px-8'
          }
        >
          {brand ??
            (!compact && (
              <div className="flex min-w-0 items-center gap-3">
                <BrandMark />
                <div className="min-w-0">
                  <p className="m-0 text-sm font-semibold text-heading">Brixa</p>
                  <p className="m-0 text-xs text-muted [overflow-wrap:anywhere]">{projectName}</p>
                </div>
              </div>
            ))}
          <nav
            aria-label={t('nav.label')}
            className={
              compact
                ? 'flex flex-wrap items-center justify-end gap-3 text-sm text-muted [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center'
                : 'flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-muted [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center'
            }
          >
            {navigation ??
              (!compact && (
                <>
                  <a className="hover:text-heading" href={`${repository}#readme`}>
                    {t('nav.docs')}
                  </a>
                  <a className="hover:text-heading" href={repository}>
                    GitHub
                  </a>
                </>
              ))}
            <div
              role={preferencesLabel ? 'group' : undefined}
              aria-label={preferencesLabel}
              className="flex flex-wrap items-center gap-2"
            >
              <LanguageSelector />
              <ThemeSelector t={t} initialPreference={initialThemePreference} />
            </div>
          </nav>
        </div>
      </header>

      {children}

      {!compact && (
        <footer className="border-t border-line">
          <p className="m-0 mx-auto max-w-6xl px-5 py-5 text-sm text-muted sm:px-8">
            {t('footer.tagline')}
          </p>
        </footer>
      )}
    </div>
  )
}
