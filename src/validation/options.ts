import type { Database, Modality, RawOptions, UserOptions, Result } from "../types.js";
import {
  resolveTargetPath,
  validateTargetDir,
  formatTargetDirError,
  type FsAccess,
  type TargetDirError,
} from "../generator/files.js";

// ---------------------------------------------------------------------------
// Tipos de error de validación de opciones
// ---------------------------------------------------------------------------

/** Razones de validación fallida. */
export type AuthOptionsError =
  | { kind: "invalid_totp" }
  | { kind: "invalid_google" }
  | { kind: "rbac_requires_auth" }
  | { kind: "auth_requires_backend_database" }
  | { kind: "invalid_auth_transport" }
  | { kind: "invalid_auth_app_mode" };

export const originError =
  "Se requiere una portada pública y un origen HTTPS sin credenciales, ruta, consulta ni fragmento.";

export function offersPublicHome({
  modality,
  auth,
  authAppMode,
}: Pick<UserOptions, "modality" | "auth" | "authAppMode">) {
  return (
    modality === "frontend" || (modality === "fullstack" && (!auth || authAppMode === "public"))
  );
}

export function validOrigin(value: string) {
  if (typeof value !== "string" || !/^https:\/\/[a-z0-9.-]+(:[0-9]+)?\/?$/i.test(value))
    return false;
  if (!URL.canParse(value)) return false;
  const { hostname, port } = new URL(value);
  return (
    port !== "0" &&
    hostname.length <= 253 &&
    hostname.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

export type ValidationError =
  | { kind: "invalid_public_origin" }
  | AuthOptionsError
  | { kind: "invalid_modality"; received: unknown }
  | { kind: "invalid_language"; received: unknown }
  | { kind: "invalid_database"; received: unknown }
  | { kind: "invalid_target_dir"; inner: TargetDirError };

const VALID_MODALITIES = new Set(["frontend", "backend", "fullstack"]);
const VALID_LANGUAGES = new Set(["js", "ts"]);
const VALID_DATABASES = new Set(["none", "postgres", "sqlite"]);

export const DEFAULT_AUTH_TRANSPORT = "cookie";
const VALID_AUTH_TRANSPORTS = new Set([DEFAULT_AUTH_TRANSPORT, "bearer"]);
export const DEFAULT_AUTH_APP_MODE = "private";
const VALID_AUTH_APP_MODES = new Set([DEFAULT_AUTH_APP_MODE, "public"]);

export function canEnableAuth(modality: Modality, database: Database = "none"): boolean {
  return modality !== "frontend" && database !== "none";
}

export function validateAuthOptions(
  options: Pick<
    UserOptions,
    | "modality"
    | "database"
    | "publicRegistration"
    | "googleOnly"
    | "totp"
    | "google"
    | "rbac"
    | "auth"
    | "authTransport"
    | "authAppMode"
  >,
): Result<UserOptions["authAppMode"], AuthOptionsError> {
  const { modality, database, auth, authTransport, authAppMode } = options;
  if (
    options.rbac !== undefined &&
    (typeof options.rbac !== "boolean" || (options.rbac && auth !== true))
  )
    return { ok: false, error: { kind: "rbac_requires_auth" } };
  if (auth && !canEnableAuth(modality, database)) {
    return { ok: false, error: { kind: "auth_requires_backend_database" } };
  }
  if (
    authTransport !== undefined &&
    (!auth ||
      !VALID_AUTH_TRANSPORTS.has(authTransport) ||
      (modality === "fullstack" && authTransport !== DEFAULT_AUTH_TRANSPORT))
  ) {
    return { ok: false, error: { kind: "invalid_auth_transport" } };
  }
  const fullstackAuth = modality === "fullstack" && auth;
  if (options.totp !== undefined && (typeof options.totp !== "boolean" || (options.totp && !auth)))
    return { ok: false, error: { kind: "invalid_totp" } };
  if (
    options.google !== undefined &&
    (typeof options.google !== "boolean" ||
      (options.google && (modality !== "fullstack" || auth !== true)))
  )
    return { ok: false, error: { kind: "invalid_google" } };
  if (
    options.googleOnly !== undefined &&
    (typeof options.googleOnly !== "boolean" || (options.googleOnly && !options.google))
  )
    return { ok: false, error: { kind: "invalid_google" } };
  if (
    options.publicRegistration !== undefined &&
    (typeof options.publicRegistration !== "boolean" ||
      (options.publicRegistration && (!options.google || authAppMode !== "public")))
  )
    return { ok: false, error: { kind: "invalid_google" } };
  if (authAppMode !== undefined && (!fullstackAuth || !VALID_AUTH_APP_MODES.has(authAppMode))) {
    return { ok: false, error: { kind: "invalid_auth_app_mode" } };
  }
  return { ok: true, value: fullstackAuth ? (authAppMode ?? DEFAULT_AUTH_APP_MODE) : undefined };
}

export function formatAuthOptionsError(error: AuthOptionsError): string {
  switch (error.kind) {
    case "rbac_requires_auth":
      return "RBAC requiere Auth.";
    case "invalid_totp":
      return "TOTP requiere Auth.";
    case "invalid_google":
      return "Google requiere Fullstack con Auth y cookies.";
    case "auth_requires_backend_database":
      return "Auth requiere un backend con base de datos.";
    case "invalid_auth_transport":
      return "Usa cookies o Bearer con Auth en un backend independiente. Fullstack solo admite cookies.";
    case "invalid_auth_app_mode":
      return "La modalidad de aplicación debe ser privada o pública y solo se admite en fullstack con Auth.";
  }
}

// ---------------------------------------------------------------------------
// Validación pura de modalidad y lenguaje
// ---------------------------------------------------------------------------

/**
 * Valida y normaliza las opciones crudas del usuario.
 *
 * Valida modalidad, lenguaje y base de datos de forma síncrona.
 * La resolución del directorio requiere I/O; usa `validateOptionsWithDir`.
 *
 * No interactúa con el terminal ni el sistema de archivos.
 * Permite probarla con entradas directas sin mocks.
 */
export function validateOptions(
  raw: RawOptions,
): Result<Omit<UserOptions, "outputDir">, ValidationError> {
  if (!VALID_MODALITIES.has(raw.modality)) {
    return { ok: false, error: { kind: "invalid_modality", received: raw.modality } };
  }

  if (!VALID_LANGUAGES.has(raw.language)) {
    return { ok: false, error: { kind: "invalid_language", received: raw.language } };
  }

  const database = raw.database ?? "none";
  if (!VALID_DATABASES.has(database)) {
    return { ok: false, error: { kind: "invalid_database", received: raw.database } };
  }

  const authOptions = validateAuthOptions(raw);
  if (!authOptions.ok) return authOptions;

  if (raw.publicOrigin !== undefined && (!offersPublicHome(raw) || !validOrigin(raw.publicOrigin)))
    return { ok: false, error: { kind: "invalid_public_origin" } };

  const docker =
    raw.modality === "backend" || raw.modality === "fullstack" ? (raw.docker ?? false) : false;

  const apiDocs =
    raw.modality === "backend" || raw.modality === "fullstack" ? (raw.apiDocs ?? false) : false;

  const i18n =
    raw.modality === "frontend" || raw.modality === "fullstack" ? (raw.i18n ?? false) : false;

  return {
    ok: true,
    value: {
      modality: raw.modality,
      language: raw.language,
      database,
      docker,
      apiDocs,
      ...(raw.publicOrigin ? { publicOrigin: new URL(raw.publicOrigin).origin } : {}),
      i18n,
      ...(raw.modality !== "backend" && raw.pwa ? { pwa: true } : {}),
      ...(raw.publicRegistration ? { publicRegistration: true } : {}),
      ...(raw.googleOnly ? { googleOnly: true } : {}),
      ...(raw.totp ? { totp: true } : {}),
      ...(raw.google ? { google: true } : {}),
      ...(raw.rbac ? { rbac: true } : {}),
      auth: raw.auth,
      authTransport: raw.authTransport,
      authAppMode: authOptions.value,
    },
  };
}

// ---------------------------------------------------------------------------
// Validación completa con resolución de directorio (async, requiere I/O)
// ---------------------------------------------------------------------------

/**
 * Valida las opciones completas incluyendo el directorio de destino.
 *
 * Primero valida modalidad y lenguaje de forma síncrona.
 * Luego resuelve y valida el directorio de destino con acceso al fs.
 *
 * @param raw     - Opciones crudas del usuario.
 * @param cwd     - Directorio de trabajo actual (por defecto `process.cwd()`).
 * @param fsAccess - Implementación de acceso al sistema de archivos (inyectable para tests).
 */
export async function validateOptionsWithDir(
  raw: RawOptions,
  cwd: string = process.cwd(),
  fsAccess?: FsAccess,
): Promise<Result<UserOptions, ValidationError>> {
  // 1. Validar modalidad y lenguaje.
  const baseResult = validateOptions(raw);
  if (!baseResult.ok) {
    return baseResult;
  }

  // 2. Resolver la ruta (sin I/O).
  const pathResult = resolveTargetPath(raw.outputDir, cwd);
  if (!pathResult.ok) {
    return { ok: false, error: { kind: "invalid_target_dir", inner: pathResult.error } };
  }

  // 3. Validar el directorio (con I/O).
  const dirResult = await validateTargetDir(pathResult.value, fsAccess);
  if (!dirResult.ok) {
    return { ok: false, error: { kind: "invalid_target_dir", inner: dirResult.error } };
  }

  return {
    ok: true,
    value: {
      ...baseResult.value,
      outputDir: dirResult.value.resolved,
    },
  };
}

// ---------------------------------------------------------------------------
// Formateo de errores
// ---------------------------------------------------------------------------

/** Convierte un ValidationError en un mensaje legible para el usuario. */
export function formatValidationError(error: ValidationError): string {
  switch (error.kind) {
    case "auth_requires_backend_database":
    case "invalid_auth_transport":
    case "rbac_requires_auth":
    case "invalid_auth_app_mode":
    case "invalid_totp":
    case "invalid_google":
      return formatAuthOptionsError(error);
    case "invalid_public_origin":
      return originError;
    case "invalid_modality":
      return `Modalidad no válida: "${String(error.received)}". Las opciones son: frontend, backend, fullstack.`;
    case "invalid_language":
      return `Lenguaje no válido: "${String(error.received)}". Las opciones son: js, ts.`;
    case "invalid_database":
      return `Base de datos no válida: "${String(error.received)}". Las opciones son: none, postgres, sqlite.`;
    case "invalid_target_dir":
      return formatTargetDirError(error.inner);
  }
}
