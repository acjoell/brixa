import type { ComponentType, ReactNode } from 'react'
import type { AppContent } from './appContent.types'
// @@INSERT:imports@@

// Las rutas privadas se montan dentro de ProtectedRoute.
export const navigation: {
  pageTitle?: (path: string, t: AppContent['t']) => string | undefined
  protectedRoutes?: ReactNode
  workspaceLinks?: ReactNode
  recoveryAction?: ReactNode
  Enrollment?: ComponentType<{ token: string; recovery: boolean }>
  externalOnly?: boolean
  additionalLogin?: ReactNode
  alternateEntry?: {
    path: string
    title: (t: AppContent['t']) => string
    link: (t: AppContent['t']) => string
    action: ReactNode
  }
  passwordHint?: ReactNode
  accountMethods?: ReactNode
  Welcome?: ComponentType<{ loginLink?: ReactNode }>
} = {
  // @@INSERT:landing@@
}
