import type { ComponentType, ReactNode } from 'react'
// @@INSERT:imports@@

// Las rutas privadas se montan dentro de ProtectedRoute.
export const navigation: {
  protectedRoutes?: ReactNode
  workspaceLinks?: ReactNode
  Welcome?: ComponentType<{ loginLink?: ReactNode }>
} = {
  // @@INSERT:landing@@
}
