/**
 * Brixa — combinaciones verificadas por el arnés de integración.
 *
 * El arnés contrasta VARIANTS con la base y las cinco variantes RBAC de D-127.
 * Las combinaciones Auth disponen de evidencia especializada (D-053).
 */

import { DEFAULT_AUTH_APP_MODE, DEFAULT_AUTH_TRANSPORT } from "./validation/options.js";
import type { UserOptions } from "./types.js";

/** Representa los flags opcionales de una variante verificada. */
type VerifiedVariant = Omit<UserOptions, "outputDir">;

/**
 * Genera el nombre de variante en el mismo formato que el arnés
 * (p. ej. "fullstack+js+sqlite+i18n").
 */
export function variantLabel(opts: VerifiedVariant): string {
  const parts: string[] = [opts.modality, opts.language];
  if (opts.database && opts.database !== "none") parts.push(opts.database);
  if (opts.docker) parts.push("docker");
  if (opts.apiDocs) parts.push("docs");
  if (opts.i18n) parts.push("i18n");
  if (opts.pwa) parts.push("pwa");
  if (opts.auth) {
    parts.push("auth", opts.authTransport ?? DEFAULT_AUTH_TRANSPORT);
    if (opts.authAppMode) parts.push(opts.authAppMode);
  }
  if (opts.rbac) parts.push("rbac");
  if (opts.totp) parts.push("totp");
  if (opts.google) parts.push(opts.googleOnly ? "google-only" : "google");
  if (opts.publicRegistration) parts.push("signup");
  if (opts.publicOrigin) parts.push("seo");
  return parts.join("+");
}

/**
 * Lista de las 32 combinaciones base verificadas por el arnés.
 */
export const VERIFIED_VARIANTS: readonly VerifiedVariant[] = [
  { modality: "frontend", language: "ts" },
  { modality: "frontend", language: "js" },
  { modality: "backend", language: "ts" },
  { modality: "backend", language: "js" },
  { modality: "fullstack", language: "ts" },
  { modality: "fullstack", language: "js" },
  { modality: "backend", language: "ts", database: "postgres" },
  { modality: "backend", language: "js", database: "postgres" },
  { modality: "fullstack", language: "ts", database: "postgres" },
  { modality: "fullstack", language: "js", database: "postgres" },
  { modality: "backend", language: "ts", database: "sqlite" },
  { modality: "backend", language: "js", database: "sqlite" },
  { modality: "fullstack", language: "ts", database: "sqlite" },
  { modality: "fullstack", language: "js", database: "sqlite" },
  { modality: "backend", language: "ts", docker: true },
  { modality: "backend", language: "js", docker: true },
  { modality: "backend", language: "ts", database: "postgres", docker: true },
  { modality: "backend", language: "js", database: "postgres", docker: true },
  { modality: "backend", language: "ts", database: "sqlite", docker: true },
  { modality: "backend", language: "js", database: "sqlite", docker: true },
  { modality: "fullstack", language: "ts", docker: true },
  { modality: "fullstack", language: "js", docker: true },
  { modality: "fullstack", language: "ts", database: "postgres", docker: true },
  { modality: "fullstack", language: "js", database: "postgres", docker: true },
  { modality: "fullstack", language: "ts", database: "sqlite", docker: true },
  { modality: "fullstack", language: "js", database: "sqlite", docker: true },
  { modality: "backend", language: "ts", apiDocs: true },
  { modality: "backend", language: "js", apiDocs: true },
  { modality: "fullstack", language: "ts", database: "postgres", docker: true, apiDocs: true },
  { modality: "fullstack", language: "js", database: "sqlite", apiDocs: true },
  { modality: "frontend", language: "ts", i18n: true },
  { modality: "fullstack", language: "js", database: "sqlite", i18n: true },
] as const;

const _verifiedSet = new Set(VERIFIED_VARIANTS.map(variantLabel));

/** Acreditación conjunta de generación y seguridad de T-014b1 (D-053 y D-127). */
const rbac = { auth: true, rbac: true, apiDocs: true, i18n: false, docker: false } as const;
export const VERIFIED_RBAC_VARIANTS: readonly VerifiedVariant[] = [
  {
    ...rbac,
    modality: "backend",
    language: "ts",
    database: "postgres",
    authTransport: "bearer",
    docker: true,
  },
  {
    ...rbac,
    modality: "fullstack",
    language: "ts",
    database: "postgres",
    authTransport: "cookie",
    authAppMode: "private",
  },
  {
    ...rbac,
    modality: "fullstack",
    language: "js",
    database: "sqlite",
    authTransport: "cookie",
    authAppMode: "private",
  },
  { ...rbac, modality: "backend", language: "js", database: "postgres", authTransport: "bearer" },
  { ...rbac, modality: "backend", language: "ts", database: "sqlite", authTransport: "cookie" },
];

const verifiedRbacSet = new Set(VERIFIED_RBAC_VARIANTS.map(variantLabel));

/** Contratos del servidor Auth y controles generales focalizados acreditados (T-014a). */
export const VERIFIED_AUTH_VARIANTS: readonly VerifiedVariant[] = (
  [
    { modality: "backend", language: "js", database: "postgres", authTransport: "bearer" },
    { modality: "backend", language: "ts", database: "sqlite", authTransport: "bearer" },
    { modality: "fullstack", language: "ts", database: "sqlite", authTransport: "cookie" },
    { modality: "fullstack", language: "js", database: "postgres", authTransport: "cookie" },
    { modality: "backend", language: "js", database: "sqlite", authTransport: "cookie" },
  ] as const
).map((variant) => ({ ...variant, auth: true, apiDocs: true }));

const verifiedAuthSet = new Set(VERIFIED_AUTH_VARIANTS.map(variantLabel));

/** Recorridos Auth UI acreditados (T-014a-ui), con las topologías descritas en D-053. */
export const VERIFIED_AUTH_UI_VARIANTS: readonly VerifiedVariant[] = [
  {
    modality: "fullstack",
    language: "ts",
    database: "postgres",
    docker: true,
    apiDocs: true,
    i18n: true,
    auth: true,
    authAppMode: "private",
  },
  {
    modality: "fullstack",
    language: "js",
    database: "sqlite",
    auth: true,
    authAppMode: "public",
  },
];

const verifiedAuthUiSet = new Set(VERIFIED_AUTH_UI_VARIANTS.map(variantLabel));

/**
 * Devuelve true para una combinación exacta con evidencia de generación y funcionamiento.
 */
export function isVerified(opts: VerifiedVariant): boolean {
  if (opts.auth && opts.modality === "fullstack") {
    return (opts.rbac ? verifiedRbacSet : verifiedAuthUiSet).has(
      variantLabel({ ...opts, authAppMode: opts.authAppMode ?? DEFAULT_AUTH_APP_MODE }),
    );
  }
  const label = variantLabel(opts);
  if (opts.rbac) return verifiedRbacSet.has(label);
  return opts.auth ? verifiedAuthSet.has(label) : _verifiedSet.has(label);
}

/**
 * Lista de combinaciones cubiertas por el arnés de seguridad (verify:security).
 * Piloto inicial T-018: backend TS, backend JS y fullstack TS.
 */
export const VERIFIED_SECURITY_VARIANTS: readonly VerifiedVariant[] = [
  { modality: "backend", language: "ts" },
  { modality: "backend", language: "js" },
  { modality: "fullstack", language: "ts" },
] as const;

const _verifiedSecuritySet = new Set(VERIFIED_SECURITY_VARIANTS.map(variantLabel));

/**
 * Consulta el arnés de seguridad y los controles del servidor Auth. En Auth, la
 * evidencia histórica se consulta sin authAppMode y se limita al servidor.
 */
export function isSecurityVerified(opts: VerifiedVariant): boolean {
  if (opts.rbac) return isVerified(opts);
  const label = variantLabel(opts);
  return opts.auth ? verifiedAuthSet.has(label) : _verifiedSecuritySet.has(label);
}
