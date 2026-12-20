/**
 * Catálogo de mutaciones piloto para T-018 (protecciones de T-017b).
 * Todas las mutaciones modifican una protección de seguridad específica,
 * producen código válido y ejecutable, y se corresponden con aserciones de prueba existentes.
 */
export const PILOT_SECURITY_MUTATIONS = [
  {
    id: "http-500-contract",
    name: "Contrato HTTP 500 ante error interno",
    description:
      "Modifica el manejador global para responder con HTTP 200 en lugar del 500 esperado.",
    targetRelPath: (lang) => `src/errors.${lang}`,
    searchPattern: `  res.status(500).json({
    error: "Internal Server Error",
  });`,
    replacement: `  res.status(200).json({
    error: "Internal Server Error",
  });`,
    testFile: (lang) => `tests/errors.test.${lang}`,
    expectedTest: "error genérico → 500 sin detalles",
    expectedFailurePattern: /AssertionError: expected 200 to be 500/,
    allowedRelatedTests: ["ZodError interno → 500, no 400"],
  },
  {
    id: "cors-origin-null",
    name: "CORS: rechazo de Origin null",
    description: "Permite deliberadamente el origen 'null' en la lista blanca de orígenes CORS.",
    targetRelPath: (lang) => `src/app.${lang}`,
    searchPattern: `  cachedCorsMiddleware = cors({ origin: config.corsAllowedOrigins });`,
    replacement: `  cachedCorsMiddleware = cors({ origin: [...config.corsAllowedOrigins, "null"] });`,
    testFile: (lang) => `tests/cors.test.${lang}`,
    expectedTest: "4. Origin: null rechazado: no emite Access-Control-Allow-Origin",
    expectedFailurePattern: /AssertionError: expected 'null' to be null/,
    allowedRelatedTests: [],
  },
  {
    id: "helmet-csp-header",
    name: "Helmet/CSP: cabecera CSP restrictiva en /health",
    description: "Desactiva la directiva Content-Security-Policy en la configuración de Helmet.",
    targetRelPath: (lang) => `src/app.${lang}`,
    searchPattern: `    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'none'"],
      },
    },`,
    replacement: `    contentSecurityPolicy: false,`,
    testFile: (lang) => `tests/health.test.${lang}`,
    expectedTest: "emite cabeceras de seguridad de Helmet con CSP restrictiva y sin HSTS",
    expectedFailurePattern: /AssertionError: expected null to be 'default-src \\'none\\'/,
    allowedRelatedTests: [],
  },
];

// El mismo contrato se ejecuta con las dos implementaciones de persistencia.
export function rbacMutations(database) {
  const pg = database === "postgres";
  const http = pg ? "RBAC HTTP PostgreSQL con app_exec" : "RBAC HTTP SQLite en archivo";
  const core = pg
    ? "RBAC PostgreSQL: bloqueo real, relectura y rollback"
    : "RBAC SQLite: migración, contención y cambios atómicos con conexiones independientes";
  return [
    {
      id: "rbac-request",
      name: "Exigir permiso efectivo en cada petición",
      targetRelPath: (lang) => "src/rbac/require-permission." + lang,
      searchPattern: "if (!(await hasPermission(database, actor, permissionId)))",
      replacement: "if (false)",
      testFile: (lang) => "tests/permission-http.test." + lang,
      expectedTest: http,
      expectedFailurePattern: /AssertionError: expected 200 to be 403/,
    },
    {
      id: "rbac-origin",
      name: "No sumar ámbitos parciales de roles diferentes",
      targetRelPath: (lang) => "src/rbac/administration." + lang,
      searchPattern:
        "return [...bySource.values()].some((ids) => required.every(({ id }) => ids.has(id)));",
      replacement: "return required.every(({ id }) => rows.some(row => row.id === id));",
      testFile: (lang) => "tests/rbac.test." + lang,
      expectedTest: core,
      expectedFailurePattern: /Error: promise resolved "true" instead of rejecting/,
    },
    {
      id: "rbac-revocation",
      name: "Revocar sesiones al asignar autoridad",
      targetRelPath: (lang) => "src/rbac/administration." + lang,
      searchPattern: "for (const id of ids) await revokeUserSessions(tx, id, now);",
      replacement:
        'if (permission !== "roles.assign") for (const id of ids) await revokeUserSessions(tx, id, now);',
      testFile: (lang) => "tests/permission-http.test." + lang,
      expectedTest: http,
      expectedFailurePattern: /AssertionError: GET .roles: expected 200 to be 401/,
    },
  ];
}
