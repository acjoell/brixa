import { contributeTotp, appendTotpMigration } from "./totp.js";
import { writeProjectDocs } from "./documentation.js";
/**
 * Brixa — orquestación de la generación de proyectos.
 *
 * Copia la plantilla al directorio de destino, renombra _gitignore a .gitignore
 * e interpola el nombre del proyecto en package.json e index.html.
 * Aplica overlays opcionales (proxy fullstack, persistencia con PostgreSQL y Drizzle ORM).
 * Sin dependencias externas ni motor de plantillas.
 */
import { validateTargetDir, formatTargetDirError, type TargetDirError } from "./files.js";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type UserOptions, type Modality, type Database, type Language } from "../types.js";
import { isVerified, variantLabel } from "../verified-variants.js";
import {
  DEFAULT_AUTH_APP_MODE,
  DEFAULT_AUTH_TRANSPORT,
  formatAuthOptionsError,
  offersPublicHome,
  validOrigin,
  originError,
  validateAuthOptions,
  type AuthOptionsError,
} from "../validation/options.js";
import { resolveInsertionPoints, cleanupInsertionPoints, type InsertionMap } from "./insertions.js";

// ---------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------

export type GenerateError =
  | { kind: "invalid_target_dir"; inner: TargetDirError }
  | { kind: "invalid_public_origin" }
  | AuthOptionsError
  | { kind: "unsupported_combination"; modality: string; language: string; database?: string }
  | { kind: "copy_error"; message: string };

export type GenerateResult = { ok: true } | { ok: false; error: GenerateError };

export interface PackageJson {
  name?: string;
  version?: string;
  private?: boolean;
  type?: string;
  engines?: Record<string, string>;
  allowScripts?: Record<string, boolean>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  overrides?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PackageJsonOverlay {
  allowScripts?: Record<string, boolean>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  overrides?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Ruta base de plantillas (resuelta con import.meta.url para funcionar en dist/)
// ---------------------------------------------------------------------------

function templatesDir(): string {
  const here = fileURLToPath(import.meta.url);
  // En src/: __dirname = src/generator/ → ../../templates
  // En dist/: __dirname = dist/generator/ → ../../dist/templates (mismo nivel relativo)
  return path.resolve(path.dirname(here), "..", "templates");
}

// ---------------------------------------------------------------------------
// Tabla de combinaciones soportadas
// ---------------------------------------------------------------------------

export const SUPPORTED_COMBINATIONS = [
  "frontend+ts",
  "frontend+js",
  "backend+ts+none",
  "backend+ts+postgres",
  "backend+ts+sqlite",
  "backend+js+none",
  "backend+js+postgres",
  "backend+js+sqlite",
  "fullstack+ts+none",
  "fullstack+ts+postgres",
  "fullstack+ts+sqlite",
  "fullstack+js+none",
  "fullstack+js+postgres",
  "fullstack+js+sqlite",
] as const;

/**
 * Plantillas individuales para frontend y backend.
 */
const SINGLE_TEMPLATES: Record<string, string> = {
  "frontend+ts": "frontend-react-ts",
  "frontend+js": "frontend-react-js",
  "backend+ts": "backend-express-ts",
  "backend+js": "backend-express-js",
};

// ---------------------------------------------------------------------------
// Interpolación simple
// ---------------------------------------------------------------------------

function interpolate(content: string, projectName: string): string {
  return content.replaceAll("brixa-tpl", projectName);
}

// ---------------------------------------------------------------------------
// Fusión determinista de package.json con detección de conflicto
// ---------------------------------------------------------------------------

/**
 * Compara dos valores con igualdad profunda (vía serialización JSON).
 * Funciona para primitivos, arrays y objetos simples (sin referencias circulares).
 */
function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Fusiona dos secciones de package.json (scripts, dependencies, etc.).
 *
 * - Si una clave existe en ambos con el MISMO valor → se conserva sin error.
 * - Si una clave existe en ambos con VALORES DISTINTOS → lanza error nombrando al contribuyente.
 * - Si una clave sólo existe en el overlay → se añade.
 *
 * @param contributorLabel Nombre del overlay/contribuyente, para el mensaje de error.
 */
export function mergeSection<T>(
  base?: Record<string, T>,
  overlay?: Record<string, T>,
  contributorLabel: string = "overlay",
): Record<string, T> | undefined {
  if (!base && !overlay) return undefined;
  const merged: Record<string, T> = { ...(base ?? {}) };
  if (overlay) {
    for (const [key, value] of Object.entries(overlay)) {
      if (key in merged) {
        if (!deepEqual(merged[key], value)) {
          throw new Error(
            `Conflicto en package.json: la clave "${key}" ya existe con un valor distinto. Contribuyente: "${contributorLabel}".`,
          );
        }
        // Mismo valor → no es conflicto, se conserva.
      } else {
        merged[key] = value;
      }
    }
  }
  return merged;
}

export function mergePackageJson(
  base: PackageJson,
  overlay: PackageJsonOverlay,
  contributorLabel: string = "overlay",
): PackageJson {
  const result: PackageJson = { ...base };

  const mergedAllowScripts = mergeSection(
    base.allowScripts,
    overlay.allowScripts,
    contributorLabel,
  );
  if (mergedAllowScripts) {
    result.allowScripts = mergedAllowScripts;
  }

  const mergedScripts = mergeSection(base.scripts, overlay.scripts, contributorLabel);
  if (mergedScripts) {
    result.scripts = mergedScripts;
  }

  const mergedDependencies = mergeSection(
    base.dependencies,
    overlay.dependencies,
    contributorLabel,
  );
  if (mergedDependencies) {
    result.dependencies = mergedDependencies;
  }

  const mergedDevDependencies = mergeSection(
    base.devDependencies,
    overlay.devDependencies,
    contributorLabel,
  );
  if (mergedDevDependencies) {
    result.devDependencies = mergedDevDependencies;
  }

  const mergedOverrides = mergeSection(base.overrides, overlay.overrides, contributorLabel);
  if (mergedOverrides) {
    result.overrides = mergedOverrides;
  }

  return result;
}

// ---------------------------------------------------------------------------
// Modificadores de archivos para persistencia PostgreSQL
// ---------------------------------------------------------------------------

/**
 * Parsea las asignaciones activas de un archivo .env / .env.example.
 * Ignora líneas vacías y comentarios (líneas que empiezan con #).
 */
export function parseEnvAssignments(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (match && match[1] !== undefined && match[2] !== undefined) {
      map.set(match[1], match[2]);
    }
  }
  return map;
}

/**
 * Fusiona de forma idempotente un bloque de variables de entorno en el contenido existente.
 *
 * - Si todas las variables del bloque ya existen con el mismo valor, no modifica el contenido.
 * - Si alguna variable ya existe con un valor diferente, lanza un Error explícito que nombra al contribuyente.
 * - Si contiene variables nuevas sin colisión, añade el bloque preservando comentarios y formato.
 */
export function mergeEnvExample(
  existingContent: string,
  newBlock: string,
  contributorLabel: string,
): string {
  const existingVars = parseEnvAssignments(existingContent);
  const newVars = parseEnvAssignments(newBlock);

  if (newVars.size === 0) {
    return existingContent;
  }

  let allExistSame = true;
  for (const [key, value] of newVars.entries()) {
    if (existingVars.has(key)) {
      const existingVal = existingVars.get(key) ?? "";
      if (existingVal !== value) {
        throw new Error(
          `Conflicto en .env.example al aplicar '${contributorLabel}': la variable '${key}' ya existe con un valor diferente (actual: '${existingVal}', nuevo: '${value}').`,
        );
      }
    } else {
      allExistSame = false;
    }
  }

  if (allExistSame) {
    return existingContent;
  }

  const separator = existingContent.length > 0 && !existingContent.endsWith("\n") ? "\n" : "";
  const blockWithNewline = newBlock.endsWith("\n") ? newBlock : `${newBlock}\n`;
  return `${existingContent}${separator}${blockWithNewline}`;
}

async function appendEnvBlock(
  envPath: string,
  block: string,
  contributorLabel: string,
): Promise<void> {
  let existing: string;
  try {
    existing = await fs.readFile(envPath, "utf-8");
  } catch {
    existing = "";
  }
  const merged = mergeEnvExample(existing, block, contributorLabel);
  await fs.writeFile(envPath, merged, "utf-8");
}

const runtimePostgresExample = "postgresql://app_exec:CLAVE@localhost:5432/NOMBRE_BD";
const composeRuntimeExample = "postgresql://app_exec:CLAVE@postgres:5432/app";
async function appendEnvExample(envPath: string, docker: boolean): Promise<void> {
  const migrationInstructions = docker
    ? "Para Compose, usa el .env raíz protegido. MIGRATION_DATABASE_URL solo se entrega al proceso puntual. Consulta docs/deployment.md."
    : "Guarda solo DATABASE_URL de app_exec en este .env. Proporciona MIGRATION_DATABASE_URL de table_owner por separado para las operaciones puntuales. Consulta ops/README.md.";
  const line = `DATABASE_URL=${docker ? composeRuntimeExample : runtimePostgresExample}\n# ${migrationInstructions}\n`;
  await appendEnvBlock(envPath, line, "PostgreSQL");
}

async function applyPostgresOverlay(
  targetBackendDir: string,
  language: Language,
  docker = false,
): Promise<void> {
  const overlayDir = path.join(templatesDir(), "database-postgres", language);
  await copyDir(overlayDir, targetBackendDir, path.basename(targetBackendDir));
  await copyTemplate(
    path.join(templatesDir(), "database-postgres", "ops"),
    path.join(targetBackendDir, "ops"),
    path.basename(targetBackendDir),
  );

  // Fusionar package.json deterministamente sin sobrescribir lo existente
  const pkgPath = path.join(targetBackendDir, "package.json");
  const pkgRaw = await fs.readFile(pkgPath, "utf-8");
  const pkgJson = JSON.parse(pkgRaw) as PackageJson;

  const overlayPkgPath = path.join(overlayDir, "package.json");
  let overlayDeps: PackageJsonOverlay;
  try {
    const overlayRaw = await fs.readFile(overlayPkgPath, "utf-8");
    overlayDeps = JSON.parse(overlayRaw) as PackageJsonOverlay;
  } catch {
    overlayDeps = {
      allowScripts: {
        esbuild: false,
      },
      overrides: {
        "@esbuild-kit/core-utils": {
          esbuild: "^0.25.0",
        },
      },
      scripts: {
        "db:generate": "drizzle-kit generate",
        "db:migrate": language === "ts" ? "tsx src/db/migrate.ts" : "node src/db/migrate.js",
      },
      dependencies: {
        "drizzle-orm": "0.45.4",
        pg: "8.23.1",
      },
      devDependencies: {
        "drizzle-kit": "0.31.11",
        ...(language === "ts" ? { "@types/pg": "8.23.1" } : {}),
      },
    };
  }

  const merged = mergePackageJson(pkgJson, overlayDeps);
  await fs.writeFile(pkgPath, JSON.stringify(merged, null, 2) + "\n", "utf-8");

  // Añadir DATABASE_URL a .env.example
  await appendEnvExample(path.join(targetBackendDir, ".env.example"), docker);
}

async function appendEnvExampleSqlite(envPath: string): Promise<void> {
  const line = "DATABASE_URL=file:./data/app.db\n";
  await appendEnvBlock(envPath, line, "SQLite");
}

async function appendGitignoreSqlite(gitignorePath: string): Promise<void> {
  const line = "data/\n";
  try {
    const existing = await fs.readFile(gitignorePath, "utf-8");
    const separator = existing.endsWith("\n") ? "" : "\n";
    await fs.writeFile(gitignorePath, `${existing}${separator}${line}`, "utf-8");
  } catch {
    await fs.writeFile(gitignorePath, line, "utf-8");
  }
}

async function applySqliteOverlay(targetBackendDir: string, language: Language): Promise<void> {
  const overlayDir = path.join(templatesDir(), "database-sqlite", language);
  await copyDir(overlayDir, targetBackendDir, path.basename(targetBackendDir));

  // Fusionar package.json deterministamente sin sobrescribir lo existente
  const pkgPath = path.join(targetBackendDir, "package.json");
  const pkgRaw = await fs.readFile(pkgPath, "utf-8");
  const pkgJson = JSON.parse(pkgRaw) as PackageJson;

  const overlayPkgPath = path.join(overlayDir, "package.json");
  let overlayDeps: PackageJsonOverlay;
  try {
    const overlayRaw = await fs.readFile(overlayPkgPath, "utf-8");
    overlayDeps = JSON.parse(overlayRaw) as PackageJsonOverlay;
  } catch {
    overlayDeps = {
      allowScripts: {
        esbuild: false,
        "better-sqlite3": false,
      },
      overrides: {
        "@esbuild-kit/core-utils": {
          esbuild: "^0.25.0",
        },
      },
      scripts: {
        "db:generate": "drizzle-kit generate",
        "db:migrate": language === "ts" ? "tsx src/db/migrate.ts" : "node src/db/migrate.js",
      },
      dependencies: {
        "better-sqlite3": "13.2.0",
        "drizzle-orm": "0.45.4",
      },
      devDependencies: {
        ...(language === "ts" ? { "@types/better-sqlite3": "9.6.0" } : {}),
        "drizzle-kit": "0.31.11",
      },
    };
  }

  const merged = mergePackageJson(pkgJson, overlayDeps);
  await fs.writeFile(pkgPath, JSON.stringify(merged, null, 2) + "\n", "utf-8");

  // Añadir DATABASE_URL a .env.example
  await appendEnvExampleSqlite(path.join(targetBackendDir, ".env.example"));

  // Añadir data/ a .gitignore
  await appendGitignoreSqlite(path.join(targetBackendDir, ".gitignore"));
}

// ---------------------------------------------------------------------------
// Modificadores de archivos para overlay Docker
// ---------------------------------------------------------------------------

async function appendEnvExampleDockerPostgres(envPath: string): Promise<void> {
  const content = `# Configuración para Docker Compose
# Proporciona POSTGRES_PASSWORD solo a Compose para el servicio PostgreSQL.
POSTGRES_USER=postgres
POSTGRES_DB=app
`;
  await appendEnvBlock(envPath, content, "Docker PostgreSQL");
}

async function copyBackendDockerfile(source: string, destination: string, database: Database) {
  if (database !== "sqlite") {
    await fs.copyFile(source, destination);
    return;
  }
  const content = await fs.readFile(source, "utf8");
  const setupData = "RUN mkdir -p data && chown -R node:node /app";
  if (!content.includes(setupData)) throw new Error("El Dockerfile no contiene el paso de datos.");
  await fs.writeFile(
    destination,
    content.replace(setupData, "RUN install -d -m 0700 -o node -g node /app/data"),
    "utf8",
  );
}

async function applyDockerOverlay(
  targetBackendDir: string,
  language: Language,
  database: Database,
): Promise<void> {
  const dockerTemplates = path.join(templatesDir(), "docker");

  // 1. Dockerfile
  const hasDb = database === "postgres" || database === "sqlite";
  const dockerfileName = hasDb ? "Dockerfile.db" : "Dockerfile";
  const dockerfileSrc = path.join(dockerTemplates, language, dockerfileName);
  await copyBackendDockerfile(dockerfileSrc, path.join(targetBackendDir, "Dockerfile"), database);

  // 2. .dockerignore
  const dockerignoreSrc = path.join(dockerTemplates, "_dockerignore");
  await fs.copyFile(dockerignoreSrc, path.join(targetBackendDir, ".dockerignore"));

  // 3. compose.yaml
  const composeSrc = path.join(dockerTemplates, `compose.${database}.yaml`);
  await fs.copyFile(composeSrc, path.join(targetBackendDir, "compose.yaml"));

  // 4. Variables de compose en .env.example si usa postgres
  if (database === "postgres") {
    await appendEnvExampleDockerPostgres(path.join(targetBackendDir, ".env.example"));
  }
}

async function applyFullstackDockerOverlay(
  outputDir: string,
  frontendDest: string,
  backendDest: string,
  language: Language,
  database: Database,
  auth = false,
): Promise<void> {
  const dockerTemplates = path.join(templatesDir(), "docker");
  const fullstackTemplates = path.join(dockerTemplates, "fullstack");

  // 1. Backend: Dockerfile y .dockerignore (sin compose.yaml)
  const hasDb = database === "postgres" || database === "sqlite";
  const dockerfileName = hasDb ? "Dockerfile.db" : "Dockerfile";
  const backendDockerfileSrc = path.join(dockerTemplates, language, dockerfileName);
  await copyBackendDockerfile(backendDockerfileSrc, path.join(backendDest, "Dockerfile"), database);
  const backendDockerignoreSrc = path.join(dockerTemplates, "_dockerignore");
  await fs.copyFile(backendDockerignoreSrc, path.join(backendDest, ".dockerignore"));

  // 2. Frontend: Dockerfile, nginx.conf y .dockerignore
  const frontendTemplates = path.join(fullstackTemplates, "frontend");
  await fs.copyFile(
    path.join(frontendTemplates, "Dockerfile"),
    path.join(frontendDest, "Dockerfile"),
  );
  await fs.copyFile(
    path.join(frontendTemplates, "_dockerignore"),
    path.join(frontendDest, ".dockerignore"),
  );
  await fs.copyFile(
    path.join(frontendTemplates, "nginx.conf"),
    path.join(frontendDest, "nginx.conf"),
  );

  // 3. Raíz: compose.yaml
  const composeSrc = path.join(fullstackTemplates, `compose.${database}.yaml`);
  await fs.copyFile(composeSrc, path.join(outputDir, "compose.yaml"));

  // 4. Raíz: .gitignore (renombrado explícito de _gitignore)
  await fs.copyFile(
    path.join(fullstackTemplates, "_gitignore"),
    path.join(outputDir, ".gitignore"),
  );

  // 5. Raíz: .env.example si usa postgres
  if (database === "postgres") {
    await appendEnvExampleDockerPostgres(path.join(outputDir, ".env.example"));
    await appendEnvExample(path.join(outputDir, ".env.example"), true);
  }

  if (auth) {
    await fs.copyFile(
      path.join(fullstackTemplates, "compose.tls.yaml"),
      path.join(outputDir, "compose.tls.yaml"),
    );
    await fs.copyFile(
      path.join(frontendTemplates, "nginx.tls.conf"),
      path.join(frontendDest, "nginx.tls.conf"),
    );
    await appendEnvBlock(
      path.join(outputDir, ".env.example"),
      "# Solo con compose.tls.yaml. Completa las rutas absolutas fuera del proyecto.\n" +
        "TLS_CERT_PATH=\nTLS_KEY_PATH=\nTLS_CA_PATH=\nTLS_PORT=8443\n" +
        "TLS_SUBNET=172.30.240.0/28\nTLS_DYNAMIC_RANGE=172.30.240.8/29\nTLS_NGINX_IP=172.30.240.2\n",
      "Docker TLS",
    );
  }
}

// ---------------------------------------------------------------------------
// Overlay opcional: Documentación de API (OpenAPI 3 + Swagger UI)
// ---------------------------------------------------------------------------

async function appendEnvExampleApiDocs(envPath: string): Promise<void> {
  const line =
    "# Documentación de API (OpenAPI/Swagger UI). No habilitar en producción sin una decisión explícita.\nENABLE_API_DOCS=false\n";
  await appendEnvBlock(envPath, line, "API Docs");
}

export const COMPOSE_API_DOCS_MARKER = "# @@INSERT:api-docs-env@@";

export async function appendComposeApiDocsEnv(composePath: string): Promise<void> {
  const content = await fs.readFile(composePath, "utf-8");
  if (content.includes("ENABLE_API_DOCS")) {
    return;
  }
  if (!content.includes(COMPOSE_API_DOCS_MARKER)) {
    throw new Error(
      `No se encontró el punto de inserción "${COMPOSE_API_DOCS_MARKER}" en ${composePath}.`,
    );
  }
  const updated = content.replace(
    COMPOSE_API_DOCS_MARKER,
    'ENABLE_API_DOCS: "${ENABLE_API_DOCS:-false}"',
  );
  await fs.writeFile(composePath, updated, "utf-8");
}

const COMPOSE_AUTH_MARKER = "# @@INSERT:auth-env@@";
const GOOGLE_ENV = "GOOGLE_CLIENT_ID=\nGOOGLE_CLIENT_SECRET=\n";
const AUTH_ENV_EXAMPLE =
  "# Argon2id por proceso (0 en cola desactiva la espera)\nARGON2_MAX_CONCURRENT=2\nARGON2_MAX_QUEUE=8\n" +
  "SESSION_IDLE_TIMEOUT_MINUTES=30\nSESSION_MAX_LIFETIME_HOURS=12\n" +
  "AUTH_PASSWORD_MIN_LENGTH=10\nAUTH_PASSWORD_MAX_LENGTH=64\n" +
  "ACTIVATION_TOKEN_EXPIRY_HOURS=24\nACTIVATION_PAGE_URL=\n" +
  "ACTIVATION_IP_REQUEST_LIMIT=10\nACTIVATION_ABUSE_WINDOW_MINUTES=15\n" +
  "ACTIVATION_VALIDATION_IP_REQUEST_LIMIT=20\nACTIVATION_VALIDATION_ABUSE_WINDOW_MINUTES=15\n" +
  "LOGIN_IDENTIFIER_FAILURE_LIMIT=5\nLOGIN_IP_REQUEST_LIMIT=10\nLOGIN_ABUSE_WINDOW_MINUTES=15\n" +
  "AUTH_PASSWORD_CHANGE_USER_REQUEST_LIMIT=5\nAUTH_PASSWORD_CHANGE_WINDOW_MINUTES=15\n" +
  "AUTH_ADMIN_DENIAL_LIMIT=20\nAUTH_ADMIN_DENIAL_WINDOW_MINUTES=15\n" +
  "LOGIN_ABUSE_HMAC_KEY=\nAUTH_TRUSTED_PROXIES=\n";

async function composeDockerEnv(outputDir: string, options: UserOptions): Promise<void> {
  const composePath = path.join(outputDir, "compose.yaml");
  const envPath = path.join(outputDir, ".env.example");
  if (options.apiDocs) {
    await appendComposeApiDocsEnv(composePath);
    await appendEnvExampleApiDocs(envPath);
  }
  if (options.auth) {
    const content = await fs.readFile(composePath, "utf8");
    if (!content.includes(COMPOSE_AUTH_MARKER)) {
      throw new Error(
        `No se encontró el punto de inserción "${COMPOSE_AUTH_MARKER}" en ${composePath}.`,
      );
    }
    const updated = content.replace(
      COMPOSE_AUTH_MARKER,
      () =>
        'ARGON2_MAX_CONCURRENT: "${ARGON2_MAX_CONCURRENT-2}"\n' +
        '      ARGON2_MAX_QUEUE: "${ARGON2_MAX_QUEUE-8}"\n' +
        '      SESSION_IDLE_TIMEOUT_MINUTES: "${SESSION_IDLE_TIMEOUT_MINUTES-30}"\n' +
        '      SESSION_MAX_LIFETIME_HOURS: "${SESSION_MAX_LIFETIME_HOURS-12}"\n' +
        '      AUTH_PASSWORD_MIN_LENGTH: "${AUTH_PASSWORD_MIN_LENGTH-10}"\n' +
        '      AUTH_PASSWORD_MAX_LENGTH: "${AUTH_PASSWORD_MAX_LENGTH-64}"\n' +
        '      ACTIVATION_TOKEN_EXPIRY_HOURS: "${ACTIVATION_TOKEN_EXPIRY_HOURS-24}"\n' +
        '      ACTIVATION_PAGE_URL: "${ACTIVATION_PAGE_URL-}"\n' +
        '      ACTIVATION_IP_REQUEST_LIMIT: "${ACTIVATION_IP_REQUEST_LIMIT-10}"\n' +
        '      ACTIVATION_ABUSE_WINDOW_MINUTES: "${ACTIVATION_ABUSE_WINDOW_MINUTES-15}"\n' +
        '      ACTIVATION_VALIDATION_IP_REQUEST_LIMIT: "${ACTIVATION_VALIDATION_IP_REQUEST_LIMIT-20}"\n' +
        '      ACTIVATION_VALIDATION_ABUSE_WINDOW_MINUTES: "${ACTIVATION_VALIDATION_ABUSE_WINDOW_MINUTES-15}"\n' +
        '      LOGIN_IDENTIFIER_FAILURE_LIMIT: "${LOGIN_IDENTIFIER_FAILURE_LIMIT-5}"\n' +
        '      LOGIN_IP_REQUEST_LIMIT: "${LOGIN_IP_REQUEST_LIMIT-10}"\n' +
        '      LOGIN_ABUSE_WINDOW_MINUTES: "${LOGIN_ABUSE_WINDOW_MINUTES-15}"\n' +
        '      AUTH_PASSWORD_CHANGE_USER_REQUEST_LIMIT: "${AUTH_PASSWORD_CHANGE_USER_REQUEST_LIMIT-5}"\n' +
        '      AUTH_PASSWORD_CHANGE_WINDOW_MINUTES: "${AUTH_PASSWORD_CHANGE_WINDOW_MINUTES-15}"\n' +
        '      AUTH_ADMIN_DENIAL_LIMIT: "${AUTH_ADMIN_DENIAL_LIMIT-20}"\n' +
        '      AUTH_ADMIN_DENIAL_WINDOW_MINUTES: "${AUTH_ADMIN_DENIAL_WINDOW_MINUTES-15}"\n' +
        '      LOGIN_ABUSE_HMAC_KEY: "${LOGIN_ABUSE_HMAC_KEY-}"\n' +
        '      AUTH_TRUSTED_PROXIES: "${AUTH_TRUSTED_PROXIES-}"\n' +
        (options.totp ? '      AUTH_TOTP_ENCRYPTION_KEY: "${AUTH_TOTP_ENCRYPTION_KEY-}"\n' : "") +
        (options.google
          ? '      GOOGLE_CLIENT_ID: "${GOOGLE_CLIENT_ID-}"\n      GOOGLE_CLIENT_SECRET: "${GOOGLE_CLIENT_SECRET-}"\n'
          : "") +
        '      AUTH_PUBLIC_ORIGIN: "${AUTH_PUBLIC_ORIGIN-}"',
    );
    await fs.writeFile(composePath, updated, "utf8");
    if (options.modality === "fullstack")
      await appendEnvBlock(
        envPath,
        AUTH_ENV_EXAMPLE +
          (options.totp ? "AUTH_TOTP_ENCRYPTION_KEY=\n" : "") +
          (options.google ? GOOGLE_ENV : "") +
          "AUTH_PUBLIC_ORIGIN=https://localhost:8443\n",
        "auth",
      );
  }
  await cleanupComposeInsertionPoints(composePath);
}

export async function cleanupComposeInsertionPoints(composePath: string): Promise<void> {
  try {
    const content = await fs.readFile(composePath, "utf-8");
    const cleaned = content.replace(/^[ \t]*# @@INSERT:[A-Za-z0-9_-]+@@\r?\n?/gm, "");
    if (cleaned !== content) {
      await fs.writeFile(composePath, cleaned, "utf-8");
    }
  } catch {
    // Si no existe compose.yaml, no hacer nada
  }
}

/**
 * Lee un archivo de fragmento del overlay api-docs y devuelve sus líneas,
 * descartando el salto de línea final si lo hubiera.
 */
async function readFragment(overlayDir: string, name: string): Promise<string[]> {
  const content = await fs.readFile(path.join(overlayDir, "_fragments", name), "utf-8");
  // Quitar el salto de línea final del archivo para no introducir líneas extra
  const trimmed = content.endsWith("\n") ? content.slice(0, -1) : content;
  return trimmed.split("\n");
}

async function applyApiDocsOverlay(targetBackendDir: string, language: Language): Promise<void> {
  const overlayDir = path.join(templatesDir(), "api-docs", language);

  // 1. Copiar archivos del overlay (docs/, tests/).
  //    _fragments/ se omite automáticamente por la convención de copyDir.
  await copyDir(overlayDir, targetBackendDir, path.basename(targetBackendDir));

  const contributor = "api-docs";
  const pkgPath = path.join(targetBackendDir, "package.json");
  const pkgRaw = await fs.readFile(pkgPath, "utf-8");
  const pkgJson = JSON.parse(pkgRaw) as PackageJson;

  const overlayDeps: PackageJsonOverlay = {
    allowScripts: {
      esbuild: false,
      "@scarf/scarf": false,
    },
    dependencies: {
      "swagger-ui-express": "5.0.1",
    },
    ...(language === "ts"
      ? {
          devDependencies: {
            "@types/swagger-ui-express": "4.1.8",
          },
        }
      : {}),
  };

  const merged = mergePackageJson(pkgJson, overlayDeps, contributor);
  await fs.writeFile(pkgPath, JSON.stringify(merged, null, 2) + "\n", "utf-8");

  await appendEnvExampleApiDocs(path.join(targetBackendDir, ".env.example"));
}

// ---------------------------------------------------------------------------
// Overlay opcional: Internacionalización (i18n)
// ---------------------------------------------------------------------------

async function applyI18nOverlay(targetFrontendDir: string, language: Language): Promise<void> {
  const overlayDir = path.join(templatesDir(), "i18n", language);

  // 1. Copiar archivos del overlay sobre la plantilla base
  await copyDir(overlayDir, targetFrontendDir, path.basename(targetFrontendDir));

  // 2. Fusionar package.json: añadir dependencias i18n y script check:i18n
  const pkgPath = path.join(targetFrontendDir, "package.json");
  const pkgRaw = await fs.readFile(pkgPath, "utf-8");
  const pkgJson = JSON.parse(pkgRaw) as PackageJson;

  const overlayDeps: PackageJsonOverlay = {
    scripts: {
      "check:i18n": "node scripts/check-i18n.mjs",
    },
    dependencies: {
      i18next: "26.5.12",
      "react-i18next": "17.1.9",
      "i18next-browser-languagedetector": "8.2.4",
    },
  };

  const merged = mergePackageJson(pkgJson, overlayDeps);
  await fs.writeFile(pkgPath, JSON.stringify(merged, null, 2) + "\n", "utf-8");
}

async function applyAuthUiOverlay(
  frontend: string,
  language: Language,
  mode: NonNullable<UserOptions["authAppMode"]>,
  i18n: boolean | undefined,
  rbac: boolean,
  google: boolean,
  googleOnly: boolean,
  publicRegistration: boolean,
  totp: boolean,
): Promise<void> {
  const overlay = path.join(templatesDir(), "auth-ui");
  await copyDir(path.join(overlay, language), frontend, path.basename(frontend));
  await copyDir(path.join(overlay, "shared"), frontend, path.basename(frontend));

  const manifest = path.join(frontend, "package.json");
  const base = JSON.parse(await fs.readFile(manifest, "utf-8")) as PackageJson;
  const deps = JSON.parse(
    await fs.readFile(path.join(overlay, "package.json"), "utf-8"),
  ) as PackageJsonOverlay;
  const authPackage = mergePackageJson(base, deps, "auth-ui");
  const frontendPackage = totp
    ? mergePackageJson(authPackage, { dependencies: { "qrcode.react": "4.2.0" } }, "totp-ui")
    : authPackage;
  await fs.writeFile(manifest, JSON.stringify(frontendPackage, null, 2) + "\n");

  const ext = language === "ts" ? "tsx" : "jsx";
  const authDir = path.join(frontend, "src", "features", "auth");
  const routes = path.join(frontend, "src", `navigation.${ext}`);
  const source = await fs.readFile(routes, "utf-8");
  const insertions =
    mode === "public"
      ? {
          imports: [{ contributor: "auth-ui", lines: [`import { Welcome } from './App.${ext}'`] }],
          landing: [{ contributor: "auth-ui", lines: ["Welcome,"] }],
        }
      : { imports: [], landing: [] };
  const totpUi = path.join(templatesDir(), "totp-ui");
  const client = path.join(authDir, "authClient." + language);
  await fs.writeFile(
    client,
    resolveInsertionPoints(
      await fs.readFile(client, "utf8"),
      totp
        ? {
            challengeStatus: [
              { contributor: "totp-ui", lines: ["...(operation==='login'?[202]:[]),"] },
            ],
            challenge: [
              {
                contributor: "totp-ui",
                lines: [
                  "if(operation==='login'&&responseResult.kind==='ok'&&responseResult.data.status===202){",
                  " const reply=await readJson(responseResult.data,signal)",
                  " if(reply.kind==='ok'&&reply.data&&typeof reply.data==='object'&&'purpose' in reply.data){",
                  " globalThis.location.replace(reply.data.purpose==='emergency'?'/login/totp?enroll':'/login/totp')",
                  " return {kind:'aborted'}",
                  " }",
                  " return {kind:'unexpected_response',status:202}",
                  "}",
                ],
              },
            ],
          }
        : {},
    ),
  );
  if (totp) {
    for (const dir of [language, "shared"])
      await copyDir(path.join(totpUi, dir), frontend, path.basename(frontend));
    insertions.imports.push({
      contributor: "totp-ui",
      lines: [
        `import { TotpSettings, TotpChallenge, RecoveryCode } from './features/auth/Totp.${ext}'`,
        "import totpLabels from './features/auth/totp.json'",
        ...(google ? [`import { start } from './features/auth/googleStart.js'`] : []),
      ],
    });
    insertions.landing.push({
      contributor: "totp-ui",
      lines: [
        "security: TotpSettings,",
        "recoveryCode: RecoveryCode,",
        "challenge: {path:'/login/totp',title:(t)=>t('auth.totp.title',totpLabels.title),element:<TotpChallenge/>},",
        ...(google ? ["reauthenticate: ()=>start({}, 'totp'),"] : []),
      ],
    });
  }
  const googleUi = path.join(templatesDir(), "google-ui");
  if (google) {
    for (const dir of [language, "shared"])
      await copyDir(path.join(googleUi, dir), frontend, path.basename(frontend));
    if (publicRegistration) {
      const file = path.join(authDir, "google.json");
      const labels = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, string>;
      labels.signup = "Sign up with Google";
      labels.signupTitle = "Create an account";
      labels.signupLink = "Sign up";
      await fs.writeFile(file, JSON.stringify(labels, null, 2) + "\n");
    }
    insertions.imports.push({
      contributor: "google-ui",
      lines: [
        ...(publicRegistration ? ["import googleLabels from './features/auth/google.json'"] : []),
        `import { GoogleLogin, GoogleSettings, PasswordHint, GoogleEnrollment } from './features/auth/Google.${ext}'`,
      ],
    });
    insertions.landing.push({
      contributor: "google-ui",
      lines: [
        "additionalLogin: <GoogleLogin />,",
        ...(publicRegistration
          ? [
              "alternateEntry: {",
              "  path: '/signup',",
              "  title: (t) => t('auth.google.signupTitle', googleLabels.signupTitle),",
              "  link: (t) => t('auth.google.signupLink', googleLabels.signupLink),",
              '  action: <GoogleLogin endpoint="signup" />,',
              "},",
            ]
          : []),
        "Enrollment:GoogleEnrollment,",
        ...(googleOnly ? ["externalOnly:true,"] : []),
        "accountMethods: <GoogleSettings />,",
        "passwordHint: <PasswordHint />,",
      ],
    });
  }
  const admin = path.join(templatesDir(), "admin-ui");
  if (rbac) {
    for (const dir of [language, "shared"])
      await copyDir(path.join(admin, dir), frontend, path.basename(frontend));
    insertions.imports.push({
      contributor: "admin-ui",
      lines: [
        "import { Route } from 'react-router'",
        `import { AdminEntry, AdminPanel } from './features/admin/AdminPanel.${ext}'`,
        "import { adminRoot, adminTitle } from './features/admin/navigation.js'",
      ],
    });
    insertions.landing.push({
      contributor: "admin-ui",
      lines: [
        "pageTitle: adminTitle,",
        "workspaceLinks: <AdminEntry />,",
        'protectedRoutes: <Route path={adminRoot + "/*"} element={<AdminPanel />} />,',
      ],
    });
  }
  if (!rbac) {
    insertions.imports.push({
      contributor: "recovery-ui",
      lines: [`import { RecoveryIssue } from './features/auth/RecoveryIssue.${ext}'`],
    });
    insertions.landing.push({
      contributor: "recovery-ui",
      lines: ["recoveryAction:<RecoveryIssue />,"],
    });
  }
  await fs.writeFile(routes, resolveInsertionPoints(source, insertions));
  if (mode === "private") await fs.unlink(path.join(frontend, "src", `App.${ext}`));

  const test = path.join(authDir, `AuthApp.test.${ext}`);
  const testImports = i18n
    ? { imports: [{ contributor: "i18n", lines: [`import '../../i18n.${language}'`] }] }
    : {};
  const loginTests: InsertionMap = { ...testImports };
  if (google) {
    loginTests.imports = [
      ...(loginTests.imports ?? []),
      { contributor: "google-ui", lines: ["import googleMessages from './google.json'"] },
    ];
    loginTests.methodTests = [
      {
        contributor: "google-ui",
        lines: [
          `it.each(['cancelled', 'error']${language === "ts" ? " as const" : ""})('muestra %s al volver de Google', (notice) => {`,
          "  const query = '?signin=' + notice",
          "  expect(renderRoute('/login' + query, { status: 'unauthenticated' })).toContain(googleMessages[notice])",
          "  expect(renderRoute('/app/account' + query, { status: 'authenticated', identity: {userId:'test-user'} })).toContain(googleMessages[notice])",
          "})",
        ],
      },
    ];
  }
  if (totp)
    loginTests.methodTests = [
      ...(loginTests.methodTests ?? []),
      {
        contributor: "totp-ui",
        lines: [
          "it('ofrece el segundo paso fuera del espacio protegido',()=>{",
          "const html=renderRoute('/login/totp',{status:'unauthenticated'})",
          "expect(html.match(/one-time-code/g)).toHaveLength(1)",
          "expect(html).toContain('pattern=\"[0-9]{6}\"')",
          "expect(html).not.toContain(messages.appWelcome)",
          "})",
        ],
      },
    ];
  await fs.writeFile(test, resolveInsertionPoints(await fs.readFile(test, "utf-8"), loginTests));
  if (rbac)
    for (const suite of ["admin", "roles"]) {
      const adminTest = path.join(authDir, `../admin/${suite}.test.${ext}`);
      await fs.writeFile(
        adminTest,
        resolveInsertionPoints(await fs.readFile(adminTest, "utf-8"), testImports),
      );
    }

  if (i18n) {
    for (const [locale, messages] of [
      ["en", path.join(authDir, "messages.json")],
      ["es", path.join(overlay, "es.json")],
    ] as const) {
      const catalog = path.join(frontend, "src", "locales", `${locale}.json`);
      const contents = JSON.parse(await fs.readFile(catalog, "utf-8")) as Record<string, unknown>;
      const auth = JSON.parse(await fs.readFile(messages, "utf-8")) as Record<string, unknown>;
      if (rbac) {
        const file =
          locale === "en"
            ? path.join(authDir, "../admin/messages.json")
            : path.join(admin, "es.json");
        auth.admin = JSON.parse(await fs.readFile(file, "utf-8")) as unknown;
      }
      if (totp)
        auth.totp = JSON.parse(
          await fs.readFile(
            locale === "en" ? path.join(authDir, "totp.json") : path.join(totpUi, "es.json"),
            "utf8",
          ),
        ) as unknown;
      if (google) {
        const file =
          locale === "en" ? path.join(authDir, "google.json") : path.join(googleUi, "es.json");
        const googleLabels = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, string>;
        if (publicRegistration && locale === "es") {
          googleLabels.signup = "Registrarse con Google";
          googleLabels.signupTitle = "Crear una cuenta";
          googleLabels.signupLink = "Registrarse";
        }
        auth.google = googleLabels;
      }
      contents.auth = auth;
      await fs.writeFile(catalog, JSON.stringify(contents, null, 2) + "\n");
    }
  }
}

async function copyAuthMigrations(source: string, destination: string): Promise<void> {
  const existing = await fs.lstat(destination).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  });
  const conflict = (entry: string) =>
    new Error(
      `Conflicto de migraciones Auth: "${entry}" no coincide con el historial de la plantilla.`,
    );
  if (existing) {
    if (!existing.isDirectory()) throw conflict(destination);
    const expected = new Map(
      (await fs.readdir(source, { recursive: true, withFileTypes: true })).map((entry) => [
        path.relative(source, path.join(entry.parentPath, entry.name)),
        entry,
      ]),
    );
    for (const entry of await fs.readdir(destination, { recursive: true, withFileTypes: true })) {
      const target = path.join(entry.parentPath, entry.name);
      const relative = path.relative(destination, target);
      const template = expected.get(relative);
      if (entry.isDirectory() && template?.isDirectory()) continue;
      if (
        !entry.isFile() ||
        !template?.isFile() ||
        !(await fs.readFile(target)).equals(await fs.readFile(path.join(source, relative)))
      ) {
        throw conflict(target);
      }
    }
  }
  await fs.cp(source, destination, { recursive: true, force: false });
}

async function documentAuthRoutes(backendDir: string, options: UserOptions, rbac: boolean) {
  const file = path.join(backendDir, "src/docs/openapi.json");
  const spec = JSON.parse(await fs.readFile(file, "utf8")) as {
    paths: Record<string, unknown>;
    servers?: { url: string }[];
    components?: Record<string, unknown>;
  };
  const bearer = options.authTransport === "bearer";
  if (options.modality === "fullstack") spec.servers = [{ url: "/api" }];
  if (bearer)
    spec.components = {
      ...spec.components,
      securitySchemes: {
        session: { type: "http", scheme: "bearer" },
      },
    };
  const credential = { type: "string", format: "password", maxLength: 128 };
  const requestBody = (
    properties: Record<string, unknown>,
    required = Object.keys(properties),
  ) => ({
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties,
          required,
          additionalProperties: false,
        },
      },
    },
  });
  const jsonResponse = (key: string) => ({
    description: "Operación completada",
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: { [key]: { type: "string" } },
          required: [key],
        },
      },
    },
  });
  const rejected = {
    400: { description: "Solicitud inválida" },
    401: { description: "Credenciales o sesión no válidas" },
    403: { description: "Petición rechazada por las protecciones del transporte" },
    500: { description: "Error interno" },
  };
  const noContent = { description: "Operación completada sin cuerpo" };
  const passwordRejected = {
    description:
      "Solicitud inválida. Una contraseña rechazada por la política devuelve el código PASSWORD_POLICY.",
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["error"],
          properties: {
            error: { type: "string", enum: ["Bad Request"] },
            code: { type: "string", enum: ["PASSWORD_POLICY"] },
          },
        },
      },
    },
  };
  const retry = { headers: { "Retry-After": { schema: { type: "integer", minimum: 1 } } } };
  const secured = bearer
    ? { security: [{ session: [] }] }
    : { description: "Requiere la cookie de sesión." };
  const csrf = bearer
    ? {}
    : {
        parameters: [
          {
            name: "X-Requested-With",
            in: "header",
            required: true,
            schema: { type: "string", enum: ["XMLHttpRequest"], default: "XMLHttpRequest" },
          },
        ],
      };
  const timestamp = (description: string) => ({
    description: description + " (milisegundos Unix)",
    schema: { type: "integer", format: "int64" },
  });
  const sessionResponse = {
    ...jsonResponse("userId"),
    headers: {
      "X-Session-Now": timestamp("Hora del servidor"),
      "X-Session-Idle-Expires-At": timestamp(
        "Vencimiento efectivo por inactividad, acotado por el máximo",
      ),
      "X-Session-Absolute-Expires-At": timestamp("Límite absoluto desde la creación"),
    },
  };
  Object.assign(spec.paths, {
    "/auth/login": {
      post: {
        summary: "Iniciar sesión",
        ...csrf,
        requestBody: requestBody({
          email: { type: "string", format: "email" },
          password: credential,
        }),
        responses: {
          ...rejected,
          ...(options.totp
            ? { 202: { description: "Segundo factor pendiente. Sin acceso." } }
            : {}),
          ...(bearer ? { 200: jsonResponse("token") } : { 204: noContent }),
          429: { description: "Límite de intentos alcanzado", ...retry },
          503: { description: "Verificación saturada", ...retry },
        },
      },
    },
    "/auth/session": {
      get: {
        summary: "Consultar la sesión",
        ...secured,
        responses: { ...rejected, 200: sessionResponse },
      },
    },
    "/auth/session/renew": {
      post: {
        summary:
          "Registrar actividad explícita en una sesión vigente, sin ampliar el límite absoluto",
        ...secured,
        ...csrf,
        responses: { ...rejected, 200: sessionResponse },
      },
    },
    "/auth/logout": {
      post: {
        summary: "Cerrar sesión",
        ...secured,
        ...csrf,
        responses: { ...rejected, 204: noContent },
      },
    },
    "/auth/password": {
      post: {
        summary: "Cambiar la contraseña",
        ...secured,
        ...csrf,
        requestBody: requestBody({ currentPassword: credential, newPassword: credential }),
        responses: {
          ...rejected,
          400: passwordRejected,
          204: noContent,
          429: { description: "Presupuesto de cambio de contraseña agotado", ...retry },
          503: { description: "Verificación saturada", ...retry },
        },
      },
    },
    "/auth/register": {
      post: {
        summary: "Registrar una identidad como administrador global",
        ...secured,
        ...csrf,
        requestBody: requestBody({ email: { type: "string", format: "email" } }),
        responses: {
          ...rejected,
          429: {
            description: "Presupuesto de denegaciones administrativas agotado o saturado",
            ...retry,
          },
          200: { description: "Identidad existente, sin enlace nuevo" },
          201: { description: "Identidad pendiente y enlace privado de activación" },
        },
      },
    },
    "/auth/activation/revoke": {
      post: {
        summary: "Revocar el enlace pendiente como administrador global",
        ...secured,
        ...csrf,
        requestBody: requestBody({ userId: { type: "string", format: "uuid" } }),
        responses: {
          ...rejected,
          204: noContent,
          429: {
            description: "Presupuesto de denegaciones administrativas agotado o saturado",
            ...retry,
          },
        },
      },
    },
    "/auth/activation/regenerate": {
      post: {
        summary: "Regenerar el enlace como administrador global",
        ...secured,
        ...csrf,
        requestBody: requestBody({ userId: { type: "string", format: "uuid" } }),
        responses: {
          ...rejected,
          429: {
            description: "Presupuesto de denegaciones administrativas agotado o saturado",
            ...retry,
          },
          200: { description: "Enlace privado nuevo" },
          409: { description: "La cuenta no está pendiente" },
        },
      },
    },
    "/auth/activate": {
      post: {
        summary: "Establecer la contraseña inicial sin iniciar sesión",
        ...csrf,
        requestBody: requestBody({
          token: { type: "string", minLength: 43, maxLength: 43 },
          password: credential,
        }),
        responses: {
          ...rejected,
          400: passwordRejected,
          204: noContent,
          429: { description: "Límite de activación alcanzado", ...retry },
          503: { description: "Hash saturado", ...retry },
        },
      },
    },
    "/auth/activate/validate": {
      post: {
        summary: "Comprobar la vigencia del enlace de activación sin consumirlo",
        ...csrf,
        requestBody: requestBody({ token: { type: "string", minLength: 43, maxLength: 43 } }),
        responses: {
          200: {
            description: "Token válido en el momento de la comprobación y política efectiva",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: false,
                  required: ["passwordPolicy"],
                  properties: {
                    passwordPolicy: {
                      type: "object",
                      additionalProperties: false,
                      required: ["minLength", "maxLength", "maxBytes"],
                      properties: {
                        minLength: { type: "integer", minimum: 8, maximum: 128 },
                        maxLength: { type: "integer", minimum: 8, maximum: 128 },
                        maxBytes: { type: "integer", enum: [512] },
                      },
                    },
                  },
                },
              },
            },
          },
          400: { description: "Enlace no válido" },
          403: rejected[403],
          429: { description: "Límite de comprobaciones alcanzado", ...retry },
          500: rejected[500],
        },
      },
    },
  });
  if (options.modality === "fullstack") {
    const errors = { ...rejected, 429: { description: "Presupuesto agotado", ...retry } };
    Object.assign(spec.paths, {
      "/auth/recovery/status": {
        get: {
          ...secured,
          summary: "Consultar métodos y autoridad de recuperación",
          responses: { ...rejected, 200: { description: "Estado de la cuenta" } },
        },
      },
      "/auth/recovery/issue": {
        post: {
          ...secured,
          ...csrf,
          summary: "Bloquear y emitir un enlace privado como principal",
          requestBody: requestBody(
            {
              userId: { type: "string", format: "uuid" },
              password: credential,
              ...(options.totp ? { code: credential } : {}),
              verified: { type: "boolean", enum: [true] },
              confirmed: { type: "boolean", enum: [true] },
            },
            ["userId", "password", "verified", "confirmed"],
          ),
          responses: { ...errors, 200: jsonResponse("url") },
        },
      },
      "/auth/recovery/validate": {
        post: {
          ...csrf,
          summary: "Validar enlace sin consumirlo",
          requestBody: requestBody({ token: credential }),
          responses: { ...errors, 200: { description: "Método y política" } },
        },
      },
      "/auth/recovery/complete": {
        post: {
          ...csrf,
          summary: "Completar recuperación local",
          requestBody: requestBody({ token: credential, password: credential }),
          responses: { ...errors, 204: noContent },
        },
      },
    });
  }
  if (options.totp) {
    Object.assign(spec.paths, {
      "/auth/totp": {
        get: {
          ...secured,
          summary: "Estado del autenticador",
          responses: { ...rejected, 200: { description: "Estado del factor propio" } },
        },
        post: {
          ...csrf,
          summary: "Gestionar o verificar el autenticador según sesión o desafío",
          requestBody: requestBody(
            {
              action: {
                type: "string",
                enum: [
                  "setup",
                  "replace",
                  "disable",
                  "regenerate",
                  "verify",
                  "restore",
                  "confirm",
                  "emergency",
                  "cancel",
                ],
              },
              password: credential,
              code: credential,
              confirmed: { type: "boolean", enum: [true] },
              ...(bearer ? { challenge: credential } : {}),
            },
            ["action"],
          ),
          responses: {
            ...rejected,
            200: { description: "Lote único de respaldos o token Bearer según acción" },
            202: { description: "Desafío pendiente" },
            204: noContent,
            429: { description: "Límite de intentos", ...retry },
          },
        },
      },
      ...(options.google
        ? {
            "/auth/google/totp": {
              post: {
                ...secured,
                ...csrf,
                summary: "Reacreditar Google para configurar TOTP",
                requestBody: requestBody({}),
                responses: { ...rejected, 200: jsonResponse("url") },
              },
            },
          }
        : {}),
    });
  }
  if (options.google) {
    const errors = { ...rejected, 429: { description: "Presupuesto agotado", ...retry } };
    Object.assign(spec.paths, {
      ...(options.publicRegistration
        ? {
            "/auth/google/signup": {
              post: {
                ...csrf,
                summary: "Iniciar alta pública con Google",
                requestBody: requestBody({ purpose: { type: "string", enum: ["signup"] } }),
                responses: { ...errors, 200: jsonResponse("url") },
              },
            },
          }
        : {}),
      "/auth/google/first-password": {
        post: {
          ...secured,
          ...csrf,
          summary: "Fijar primera clave tras reacreditar Google en modalidad mixta",
          requestBody: requestBody({ password: credential }),
          responses: { ...errors, 204: noContent },
        },
      },
      "/auth/google/status": {
        get: {
          summary: "Consultar disponibilidad y vínculo",
          responses: { ...rejected, 200: { description: "Estado del método" } },
        },
      },
      "/auth/google/start": {
        post: {
          ...csrf,
          summary: "Iniciar acceso o vinculación",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  oneOf: [
                    {
                      type: "object",
                      required: ["purpose"],
                      properties: { purpose: { type: "string", enum: ["login", "first"] } },
                      additionalProperties: false,
                    },
                    {
                      type: "object",
                      required: ["purpose", "token"],
                      properties: {
                        purpose: { type: "string", enum: ["activation", "recovery"] },
                        token: credential,
                      },
                      additionalProperties: false,
                    },
                    {
                      type: "object",
                      required: ["purpose", "password"],
                      properties: {
                        purpose: { type: "string", enum: ["link"] },
                        password: credential,
                      },
                      additionalProperties: false,
                    },
                  ],
                },
              },
            },
          },
          responses: { ...errors, 200: jsonResponse("url") },
        },
      },
      "/auth/google/callback": {
        get: {
          summary: "Retorno de Google de solo lectura",
          responses: { 200: { description: "Página de retorno" } },
        },
      },
      "/auth/google/finish": {
        post: {
          ...csrf,
          summary: "Consumir el intento OIDC",
          requestBody: requestBody({ query: { type: "string", maxLength: 6144 } }),
          responses: {
            ...errors,
            200: { description: "Vínculo confirmado" },
            201: { description: "Cuenta acreditada. Iniciar sesión por separado." },
            202: {
              description:
                "Acreditación para la primera contraseña" + (options.totp ? " o desafío TOTP" : ""),
            },
            ...(options.totp
              ? { 203: { description: "Google acreditado para gestionar TOTP" } }
              : {}),
            204: noContent,
            409: { description: "Cancelación" },
          },
        },
      },
      "/auth/google/remove": {
        post: {
          ...secured,
          ...csrf,
          summary: "Retirar el vínculo",
          requestBody: requestBody({ password: credential }),
          responses: { ...errors, 204: noContent },
        },
      },
    });
  }
  if (rbac) {
    const id = { type: "string", format: "uuid" };
    const name = { type: "string", minLength: 1 };
    const role = { type: "object", properties: { id, name, isPrincipal: { type: "boolean" } } };
    const list = (items: unknown) => ({ type: "array", items });
    const catalog = list({
      type: "object",
      properties: {
        id: { type: "string" },
        description: { type: "string" },
        principalOnly: { type: "boolean" },
        active: { type: "boolean" },
      },
    });
    const strings = list({ type: "string" });
    const flag = { type: "boolean" };
    const status = { type: "string", enum: ["active", "disabled", "pending_activation"] };
    const basic = { id, email: { type: "string", format: "email" }, status };
    const user = {
      type: "object",
      properties: {
        ...basic,
        actions: strings,
        activation: {
          type: "object",
          properties: {
            valid: flag,
            expiresAt: { type: "string", format: "date-time", nullable: true },
          },
        },
      },
    };
    const directory = {
      type: "object",
      properties: {
        items: list({
          type: "object",
          required: Object.keys(basic),
          properties: {
            ...basic,
            roles: {
              ...list(role),
              description: "Solo con include=roles. Lista vacía si no hay asignaciones.",
            },
          },
        }),
        next: { ...id, nullable: true },
      },
    };
    const projection = { ...role, properties: { ...role.properties, permissions: strings } };
    const detail = {
      ...role,
      properties: {
        ...projection.properties,
        actions: {
          type: "object",
          properties: {
            rename: flag,
            delete: flag,
            blockers: strings,
            grant: strings,
            revoke: strings,
            delegable: strings,
            delegationTargets: list(id),
          },
        },
      },
    };
    const query = (name: string, schema: unknown, description: string) => ({
      name,
      in: "query",
      schema,
      description,
    });
    const operation = (
      method: string,
      permission: string,
      params: string[],
      schema?: unknown,
      filters: ReturnType<typeof query>[] = [],
    ) => {
      const edit = method === "post" || method === "patch";
      const parameters = params.map((key) => ({
        name: key,
        in: "path",
        required: true,
        schema: key === "permissionId" ? { type: "string" } : id,
      }));
      return {
        ...secured,
        summary: permission,
        parameters: [...parameters, ...(method === "get" ? filters : (csrf.parameters ?? []))],
        ...(edit ? { requestBody: requestBody({ name }) } : {}),
        responses: {
          ...rejected,
          403: { description: "Acceso denegado" },
          ...(params.length ? { 404: { description: "Recurso inexistente" } } : {}),
          ...(method !== "get" ? { 409: { description: "Conflicto" } } : {}),
          429: { description: "Límite de denegaciones alcanzado", ...retry },
          ...(schema
            ? {
                [method === "post" ? 201 : 200]: {
                  description: "Operación completada",
                  content: { "application/json": { schema } },
                },
              }
            : { 204: noContent }),
        },
      };
    };
    const scope = ["roleId", "targetRoleId"];
    const scopePermission = [...scope, "permissionId"];
    const delegation = "roles.manage-delegation";
    const assignment = ["userId", "roleId"];
    const grant = ["roleId", "permissionId"];
    const named = { type: "object", properties: { id, name } };
    Object.assign(spec.paths, {
      "/rbac/me/permissions": {
        get: operation("get", "Permisos efectivos de la sesión autenticada", [], strings),
      },
      "/rbac/users": {
        get: operation("get", "users.read", [], directory, [
          query(
            "include",
            { type: "string", enum: ["roles"] },
            "Incluye todas las asignaciones de la página. Requiere users.read y roles.read",
          ),
          query("q", { type: "string", maxLength: 254 }, "Fragmento literal de correo"),
          query("status", status, "Estado de cuenta"),
          query("roleId", id, "Titulares del rol. Requiere también roles.read"),
          query("after", id, "Cursor next de la página anterior"),
          query(
            "limit",
            { type: "integer", minimum: 1, maximum: 100, default: 25 },
            "Tamaño de página",
          ),
        ]),
      },
      "/rbac/users/{userId}": {
        get: operation("get", "users.read", ["userId"], user, [
          query(
            "roleId",
            id,
            "Incluir acciones de asignación para este rol. Requiere también roles.read",
          ),
        ]),
      },
      "/rbac/permissions": { get: operation("get", "permissions.read", [], catalog) },
      "/rbac/roles": {
        get: operation("get", "roles.read", [], list(projection), [
          query(
            "include",
            { type: "string", enum: ["permissions"] },
            "Incluir permisos. Requiere también permissions.read",
          ),
        ]),
        post: operation("post", "roles.create", [], named),
      },
      "/rbac/roles/{roleId}": {
        get: operation("get", "roles.read", ["roleId"], detail, [
          query(
            "context",
            { type: "boolean", enum: [true] },
            "Acciones informativas y bloqueos de eliminación según autoridad",
          ),
        ]),
        patch: operation("patch", "roles.rename", ["roleId"], named),
        delete: operation("delete", "roles.delete", ["roleId"]),
      },
      "/rbac/roles/{roleId}/permissions/{permissionId}": {
        put: operation("put", "roles.grant-permission", grant),
        delete: operation("delete", "roles.revoke-permission", grant),
      },
      "/rbac/roles/{roleId}/delegation": {
        get: operation(
          "get",
          delegation,
          ["roleId"],
          list({
            type: "object",
            required: ["targetRoleId", "permissions"],
            properties: { targetRoleId: id, permissions: list({ type: "string" }) },
          }),
        ),
      },
      "/rbac/roles/{roleId}/delegation/{targetRoleId}": {
        put: operation("put", delegation, scope),
        delete: operation("delete", delegation, scope),
      },
      "/rbac/roles/{roleId}/delegation/{targetRoleId}/permissions/{permissionId}": {
        put: operation("put", delegation, scopePermission),
        delete: operation("delete", delegation, scopePermission),
      },
      "/rbac/users/{userId}/roles": { get: operation("get", "roles.read", ["userId"], list(role)) },
      "/rbac/users/{userId}/roles/{roleId}": {
        put: operation("put", "roles.assign", assignment),
        delete: operation("delete", "roles.revoke", assignment),
      },
    });
  }
  // Prettier conserva en línea las listas cortas de escalares de estos esquemas.
  const json = JSON.stringify(spec, null, 2).replace(/"(?:required|enum)": \[\n[^\]]+\]/g, (list) =>
    list.replace(/,\n +/g, ", ").replace(/\n +/g, ""),
  );
  await fs.writeFile(file, json + "\n", "utf8");
}

async function applyAuthOverlay(
  backendDir: string,
  language: Language,
  database: Database,
  options: UserOptions,
  rbac: boolean,
  composeRoot?: string,
): Promise<void> {
  const overlay = path.join(templatesDir(), "auth", language);
  const pkgPath = path.join(backendDir, "package.json");
  const base = JSON.parse(await fs.readFile(pkgPath, "utf8")) as PackageJson;
  const additions = JSON.parse(
    await fs.readFile(path.join(overlay, "package.json"), "utf8"),
  ) as PackageJsonOverlay;
  const local = mergePackageJson(base, additions, "auth");
  let merged = options.google
    ? mergePackageJson(local, { dependencies: { "openid-client": "6.9.1" } }, "google")
    : local;
  if (options.totp)
    merged = mergePackageJson(
      merged,
      {
        dependencies: { otpauth: "9.6.0" },
        scripts: {
          "auth:rotate-totp-key":
            language === "ts"
              ? "node --import tsx src/auth/rotate-totp.ts"
              : "node src/auth/rotate-totp.js",
        },
      },
      "totp",
    );
  const persistence = path.join(templatesDir(), `auth-${database}`);
  if (database === "postgres") {
    await fs.copyFile(
      path.join(persistence, "ops", "auth.md"),
      path.join(backendDir, "ops", "auth.md"),
    );
    await fs.appendFile(
      path.join(backendDir, "ops", "README.md"),
      "\n[Controles adicionales de Auth](auth.md).\n",
    );
  }
  await copyAuthMigrations(path.join(persistence, "drizzle"), path.join(backendDir, "drizzle"));
  await copyDir(path.join(persistence, language), backendDir, path.basename(backendDir));
  await copyDir(overlay, backendDir, path.basename(backendDir));
  const policyPath = path.join(backendDir, "src/auth", `password-policy.${language}`);
  const policy = await fs.readFile(policyPath, "utf8");
  await fs.writeFile(
    policyPath,
    policy.replace(/["']brixa-tpl["']/, () => JSON.stringify(path.basename(options.outputDir))),
    "utf8",
  );
  if (options.apiDocs) await documentAuthRoutes(backendDir, options, rbac);
  const origin = options.google
    ? "https://localhost:5173"
    : options.modality === "fullstack"
      ? "http://localhost:5173"
      : "http://localhost:3000";
  await appendEnvBlock(
    path.join(backendDir, ".env.example"),
    AUTH_ENV_EXAMPLE +
      (options.totp ? "AUTH_TOTP_ENCRYPTION_KEY=\n" : "") +
      (options.google ? GOOGLE_ENV : "") +
      (composeRoot === backendDir
        ? "AUTH_PUBLIC_ORIGIN=https://app.example.test\n"
        : `NODE_ENV=development\nAUTH_PUBLIC_ORIGIN=${origin}\n`),
    "auth",
  );
  await fs.writeFile(pkgPath, JSON.stringify(merged, null, 2) + "\n", "utf8");
}

// ---------------------------------------------------------------------------
// Función principal de generación
// ---------------------------------------------------------------------------

/**
 * Genera el proyecto copiando la plantilla o plantillas correspondientes a `outputDir`.
 * Para fullstack, copia frontend y backend a subcarpetas hermanas, aplica el overlay
 * de Vite para el proxy a la API y genera el README raíz.
 * Si se solicita base de datos PostgreSQL, aplica el overlay sobre el backend resultante.
 * Para cualquier otra combinación devuelve error `unsupported_combination`.
 */
async function applySetup(options: UserOptions): Promise<void> {
  const { outputDir, modality, database = "none", auth = false, apiDocs = false } = options;
  const docker = modality !== "frontend" && (options.docker ?? false);
  const fullstack = modality === "fullstack";
  const environment =
    modality === "frontend" || (fullstack && docker && database !== "postgres" && !auth && !apiDocs)
      ? null
      : fullstack && !docker
        ? "backend"
        : ".";
  const manifestPath = path.join(outputDir, "package.json");
  const manifest: PackageJson = fullstack
    ? { private: true, engines: { node: "^24.0.0 || >=26.0.0" } }
    : (JSON.parse(await fs.readFile(manifestPath, "utf8")) as PackageJson);
  manifest.scripts = { ...manifest.scripts, setup: "node scripts/setup.mjs" };
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

  const scripts = path.join(outputDir, "scripts");
  await fs.mkdir(scripts, { recursive: true });
  const setup = path.join(templatesDir(), "setup");
  await fs.copyFile(
    path.join(setup, "setup-terminal.mjs"),
    path.join(scripts, "setup-terminal.mjs"),
  );
  const provider = (...lines: string[]) => [{ contributor: "google", lines }];
  await fs.writeFile(
    path.join(scripts, "setup.mjs"),
    resolveInsertionPoints(await fs.readFile(path.join(setup, "setup.mjs"), "utf8"), {
      ...(options.totp
        ? {
            factorSecrets: provider(
              'secretNames.push("AUTH_TOTP_ENCRYPTION_KEY","AUTH_TOTP_NEXT_KEY");',
            ),
            factorConfig: provider(
              'if(!/^[a-f0-9]{64}$/.test(values.AUTH_TOTP_ENCRYPTION_KEY??"")||values.AUTH_TOTP_ENCRYPTION_KEY===values.LOGIN_ABUSE_HMAC_KEY)issues.push("AUTH_TOTP_ENCRYPTION_KEY");',
            ),
            factorExample: provider(
              'if(example.AUTH_TOTP_ENCRYPTION_KEY)fail("Retira AUTH_TOTP_ENCRYPTION_KEY de .env.example.");',
              "if(project.docker||process.env.AUTH_TOTP_ENCRYPTION_KEY===undefined){",
              'view.warn("Clave TOTP nueva solo para una BD nueva. Si restauras datos, recupera la clave original antes de iniciar.");',
              'content=setExampleValue(content,"AUTH_TOTP_ENCRYPTION_KEY",randomBytes(32).toString("hex"));',
              "}",
            ),
          }
        : {}),
      ...(options.google
        ? {
            providerSecrets: provider(
              'const credentials = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"];',
              "secretNames.push(...credentials);",
            ),
            providerConfig: provider(
              'if (!values.AUTH_PUBLIC_ORIGIN?.startsWith("https://")) fail("Google requiere AUTH_PUBLIC_ORIGIN con HTTPS.");',
              "for (const name of credentials) if (!values[name]?.trim()) issues.push(name);",
            ),
            providerPending: provider(
              "if (creating) pending.push(...credentials.filter((name) => issues.includes(name)));",
            ),
            providerReady: provider(
              "if (plan.pending.some((name) => credentials.includes(name))) {",
              '  view.warn("Preparación parcial. Completa Google en " + envLabel + " según docs/authentication.md y repite npm run setup antes de migrar o arrancar.");',
              "  return;",
              "}",
            ),
            providerExample: provider(
              'if (example.GOOGLE_CLIENT_SECRET) fail("Guarda GOOGLE_CLIENT_SECRET solo en el entorno privado del backend.");',
            ),
            frontendOrigin: provider(
              'next.push("Usa el proxy HTTPS de AUTH_PUBLIC_ORIGIN. Consulta docs/authentication.md.");',
            ),
          }
        : {
            frontendOrigin: [
              {
                contributor: "frontend",
                lines: ['next.push("http://localhost:5173 (puerto habitual)");'],
              },
            ],
          }),
    }),
  );
  if (docker)
    await fs.copyFile(
      path.join(templatesDir(), "setup", "setup-docker.mjs"),
      path.join(scripts, "setup-docker.mjs"),
    );
  await fs.writeFile(
    path.join(scripts, "setup.config.json"),
    JSON.stringify(
      {
        modality,
        environment,
        docker,
        database,
        language: options.language,
        auth,
        apiDocs,
        i18n: options.i18n ?? false,
        ...(options.rbac
          ? { rbac: true, ...(apiDocs ? { docsAccess: "El acceso requiere swagger.read." } : {}) }
          : {}),
        cookie: auth && (options.authTransport ?? DEFAULT_AUTH_TRANSPORT) === "cookie",
      },
      null,
      2,
    ) + "\n",
  );
  const lockDir = path.join(outputDir, environment ?? ".");
  await fs.appendFile(path.join(lockDir, ".gitignore"), "\n.brixa-setup/\n");
  if (docker && !fullstack) {
    await fs.appendFile(path.join(lockDir, ".dockerignore"), "\n.brixa-setup/\n");
  }
}

// Setup exige que los directorios del proyecto que alojan .env no permitan escritura de terceros.
const SETUP_DIRECTORY_MODE = 0o755;

export async function generate(input: UserOptions): Promise<GenerateResult> {
  const authOptions = validateAuthOptions(input);
  if (!authOptions.ok) return authOptions;

  if (
    input.publicOrigin !== undefined &&
    (!offersPublicHome(input) || !validOrigin(input.publicOrigin))
  )
    return { ok: false, error: { kind: "invalid_public_origin" } };
  const options = { ...input, authAppMode: authOptions.value };
  const { modality, language, outputDir } = options;
  const database = options.database ?? "none";

  const combinationKey =
    modality === "frontend"
      ? database === "none"
        ? `${modality}+${language}`
        : `${modality}+${language}+${database}`
      : `${modality}+${language}+${database}`;

  if (!(SUPPORTED_COMBINATIONS as readonly string[]).includes(combinationKey)) {
    return {
      ok: false,
      error: { kind: "unsupported_combination", modality, language, database },
    };
  }

  const target = await validateTargetDir(outputDir);
  if (!target.ok) return { ok: false, error: { kind: "invalid_target_dir", inner: target.error } };

  // Resumen previo a la generación
  if (!isVerified(options)) {
    const label = variantLabel(options);
    console.warn(
      `\nNota: combinación experimental (${label}), aún no verificada de extremo a extremo por Brixa.\n`,
    );
  }

  // Componer fuera del árbol final evita dejar plantillas a medias si falla un overlay.
  const fresh = target.value.willBeCreated;
  const parent = fresh ? path.dirname(outputDir) : outputDir;
  try {
    if (fresh) await fs.mkdir(parent, { recursive: true, mode: SETUP_DIRECTORY_MODE });
    const staging = await fs.mkdtemp(path.join(parent, ".brixa-"));
    try {
      const staged = path.join(staging, path.basename(outputDir));
      const result = await composeProject({ ...options, outputDir: staged });
      if (!result.ok) return result;
      if (options.auth)
        await formatAuthOverlay(
          modality === "fullstack" ? path.join(staged, "backend") : staged,
          language,
        );
      if (fresh) {
        await fs.rename(staged, outputDir);
      } else {
        // Conservar el directorio elegido (puede ser el cwd), su propietario y sus permisos.
        for (const entry of await fs.readdir(staged)) {
          await fs.cp(path.join(staged, entry), path.join(outputDir, entry), {
            recursive: true,
            force: false,
            errorOnExist: true,
          });
        }
      }
      return { ok: true };
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: "copy_error",
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

// Solo los archivos afectados por la composición de Auth y sus extensiones.
// Leer la configuración de la plantilla sin cargar plugins ni configuración del directorio padre.
async function formatAuthOverlay(backend: string, language: Language) {
  const { format } = await import("prettier");
  const config = JSON.parse(
    await fs.readFile(path.join(backend, ".prettierrc"), "utf8"),
  ) as import("prettier").Options;
  const patterns = [
    `src/auth/{audit-events,external-identity,google-http,http-runtime,http,login-abuse,login,managed-recovery,recover-admin-console,recover-admin,rotate-totp,sessions,totp-crypto}.${language}`,
    `src/db/{check-auth-privileges,migrate,schema}.${language}`,
    `src/rbac/catalog.${language}`,
    `src/index.${language}`,
    `tests/historical-bootstrap.${language}`,
    "scripts/setup.mjs",
    "src/docs/openapi.json",
    "drizzle/meta/*_snapshot.json",
  ];
  for await (const file of fs.glob(patterns, { cwd: backend })) {
    const filepath = path.join(backend, file);
    const raw = await fs.readFile(filepath, "utf8");
    const formatted = await format(raw, { ...config, filepath });
    if (raw !== formatted) await fs.writeFile(filepath, formatted);
  }
}

async function composeProject(options: UserOptions): Promise<GenerateResult> {
  const { modality, language, outputDir, database = "none", rbac = false } = options;
  if (modality === "fullstack") {
    try {
      const projectName = path.basename(outputDir);
      const frontendTpl = language === "ts" ? "frontend-react-ts" : "frontend-react-js";
      const backendTpl = language === "ts" ? "backend-express-ts" : "backend-express-js";

      await fs.mkdir(outputDir, { recursive: true, mode: SETUP_DIRECTORY_MODE });

      const frontendDest = path.join(outputDir, "frontend");
      const backendDest = path.join(outputDir, "backend");

      await copyTemplate(
        path.join(templatesDir(), frontendTpl),
        frontendDest,
        `${projectName}-frontend`,
      );
      await copyTemplate(
        path.join(templatesDir(), backendTpl),
        backendDest,
        `${projectName}-backend`,
        SETUP_DIRECTORY_MODE,
      );

      if (database === "postgres") {
        await applyPostgresOverlay(backendDest, language);
      } else if (database === "sqlite") {
        await applySqliteOverlay(backendDest, language);
      }

      if (options.apiDocs) {
        await applyApiDocsOverlay(backendDest, language);
      }

      if (options.docker) {
        await applyFullstackDockerOverlay(
          outputDir,
          frontendDest,
          backendDest,
          language,
          database,
          options.auth,
        );
        await composeDockerEnv(outputDir, options);
        if (options.google) {
          const nginx = path.join(frontendDest, "nginx.tls.conf");
          const conf = await fs.readFile(nginx, "utf8");
          await fs.writeFile(
            nginx,
            conf.replace(
              / {4}location \/api\/ \{[\s\S]+?\n {4}\}/,
              (route) =>
                route
                  .replace(
                    "location /api/ {",
                    "location = /api/auth/google/callback {\n        access_log off;\n        error_log /dev/null crit;",
                  )
                  .replace("backend:3000/;", "backend:3000/auth/google/callback;") +
                "\n\n" +
                route,
            ),
          );
        }
      }

      if (options.i18n) {
        await applyI18nOverlay(frontendDest, language);
      }

      if (options.auth)
        await applyAuthOverlay(
          backendDest,
          language,
          database,
          options,
          rbac,
          options.docker ? outputDir : undefined,
        );
      if (options.authAppMode) {
        await applyAuthUiOverlay(
          frontendDest,
          language,
          options.authAppMode,
          options.i18n,
          rbac,
          options.google === true,
          !!options.googleOnly,
          !!options.publicRegistration,
          !!options.totp,
        );
      }
      await composeFrontendInsertionPoints(frontendDest, language, options);
      await composeBackendInsertionPoints(backendDest, options, rbac);
      await applySetup(options);
      await writeProjectDocs(options);

      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: {
          kind: "copy_error",
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  const baseKey = `${modality}+${language}`;
  const templateName = SINGLE_TEMPLATES[baseKey];
  if (templateName === undefined) {
    return {
      ok: false,
      error: { kind: "unsupported_combination", modality, language, database },
    };
  }

  const templateSrc = path.join(templatesDir(), templateName);

  try {
    await copyTemplate(
      templateSrc,
      outputDir,
      path.basename(outputDir),
      modality === "backend" ? SETUP_DIRECTORY_MODE : undefined,
    );

    if (modality === "frontend") {
      if (options.i18n) {
        await applyI18nOverlay(outputDir, language);
      }
      await composeFrontendInsertionPoints(outputDir, language, options);
    }

    if (modality === "backend") {
      if (database === "postgres") {
        await applyPostgresOverlay(outputDir, language, options.docker);
      } else if (database === "sqlite") {
        await applySqliteOverlay(outputDir, language);
      }
      if (options.apiDocs) {
        await applyApiDocsOverlay(outputDir, language);
      }
      if (options.docker) {
        await applyDockerOverlay(outputDir, language, database);
        await composeDockerEnv(outputDir, options);
      }
      if (options.auth)
        await applyAuthOverlay(
          outputDir,
          language,
          database,
          options,
          rbac,
          options.docker ? outputDir : undefined,
        );
      await composeBackendInsertionPoints(outputDir, options, rbac);
    }
    await applySetup(options);
    await writeProjectDocs(options);

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: {
        kind: "copy_error",
        message: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Copia recursiva de la plantilla con renombrado e interpolación
// ---------------------------------------------------------------------------

/**
 * Copia recursivamente `src` en `dest`, aplicando renombrado e interpolación.
 * Por defecto el nombre del proyecto se extrae del basename de `dest`.
 */
async function copyTemplate(
  src: string,
  dest: string,
  projectName: string = path.basename(dest),
  mode?: number,
): Promise<void> {
  await fs.mkdir(dest, { recursive: true, mode });
  await copyDir(src, dest, projectName);
}

async function copyDir(src: string, dest: string, projectName: string): Promise<void> {
  const entries = await fs.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    // Directorios con prefijo _ que no corresponden a un renombrado conocido se omiten.
    // Convención: _fragments/ contiene archivos de fragmento internos, no para copiar.
    if (
      entry.name.startsWith("_") &&
      entry.name !== "_gitignore" &&
      entry.name !== "_dockerignore"
    ) {
      continue;
    }
    // _gitignore → .gitignore, _dockerignore → .dockerignore
    const destName =
      entry.name === "_gitignore"
        ? ".gitignore"
        : entry.name === "_dockerignore"
          ? ".dockerignore"
          : entry.name;
    const destPath = path.join(dest, destName);

    if (entry.name === "package.json") {
      const alreadyExists = await fs
        .stat(destPath)
        .then(() => true)
        .catch(() => false);
      if (alreadyExists) {
        continue;
      }
    }

    if (entry.isDirectory()) {
      await fs.mkdir(destPath, { recursive: true });
      await copyDir(srcPath, destPath, projectName);
    } else {
      await copyFile(srcPath, destPath, projectName);
    }
  }
}

/** Archivos de texto en los que se aplica interpolación del nombre. */
const INTERPOLATED_FILES = new Set(["package.json", "index.html"]);

async function copyFile(src: string, dest: string, projectName: string): Promise<void> {
  const filename = path.basename(dest);

  if (INTERPOLATED_FILES.has(filename)) {
    const content = await fs.readFile(src, "utf-8");
    await fs.writeFile(dest, interpolate(content, projectName), "utf-8");
  } else {
    await fs.copyFile(src, dest);
  }
}

async function composePersistence(backend: string, options: UserOptions, rbac: boolean) {
  const { database, language } = options;
  if (!database || database === "none") return;
  const postgres = database === "postgres";
  const google = options.google === true;
  async function compose(
    file: string,
    points: Record<string, string[]>,
    root = "src",
    authOnly: Record<string, string[]> = {},
  ) {
    const target = path.join(backend, root, file + "." + language);
    const content = await fs.readFile(target, "utf8");
    const contributions: InsertionMap = {};
    for (const [point, lines] of Object.entries(rbac ? points : authOnly))
      contributions[point] = [{ contributor: rbac ? "rbac" : "auth", lines }];
    const contribute = (key: string, contributor: string, lines: string[]) =>
      (contributions[key] ??= []).push({ contributor, lines });
    if (file === "auth/http-runtime" && options.modality === "fullstack") {
      contribute("docsImport", "auth-recovery", [
        'import { managedRecovery } from "./managed-recovery.js";',
      ]);
      contribute("recovery", "auth-recovery", ["recovery: managedRecovery(database, abuse, env),"]);
    }
    if (!google && postgres && file === "db/schema")
      contributions.localMethod = [
        {
          contributor: "auth",
          lines: [
            "check(\"active_local_method\", sql`status <> 'active' OR (password_hash IS NOT NULL AND length(trim(password_hash)) > 0)`),",
          ],
        },
      ];
    if (google) {
      const add = (key: string, ...lines: string[]) => contribute(key, "google", lines);
      if (file === "db/schema") add("tables", 'export * from "./google-schema.js";');
      if (file === "auth/audit-events")
        add(
          "identityEvents",
          'external_identity_linked: { category: "identity", severity: "high" },',
          'external_identity_removed: { category: "identity", severity: "high" },',
          'external_identity_denied: { category: "security", severity: "warning", denial: true },',
        );
      if (file === "auth/google-http" && options.publicRegistration) {
        add("signupImport", 'import {signup} from "./signup.js";');
        add(
          "signupRoute",
          'app.post("/google/signup",admit,json,async(req,res)=>{',
          'if(!z.strictObject({purpose:z.literal("signup")}).safeParse(req.body).success||await active(req))return reject(res);',
          'const {url,verifier}=await provider.start(null,browser(req),"enroll");',
          "res.cookie(name,verifier,{...cookie,maxAge:lifetime}).json({url});",
          "});",
        );
        add(
          "signupFinish",
          "if(attempt.userId===null && attempt.linkDigest===null){",
          "const token=await signup(db,email,subject,id,deadline,env);",
          "return transport.establishSession(res,token);",
          "}",
        );
      }
      if (file === "auth/http-runtime" && options.googleOnly) add("activationPolicy", "false,");
      if (file === "auth/login" && options.googleOnly) {
        add(
          "principalImport",
          'import {isInitialAdministrator} from "./initial-administrator.js";',
        );
        add(
          "principalOnly",
          'if(!await isInitialAdministrator(tx,userId))throw new SystemAuditDenied("login_failed",null);',
        );
      }
      if (file === "auth/managed-recovery") {
        add("allowed", '"google",');

        add(
          "imports",
          'import {removeExternal} from "./external-identity.js";',
          'import {attempts} from "../db/google-schema.js";',
        );
        add(
          "invalidate",
          "await tx.delete(attempts).where(eq(attempts.userId,userId));",
          'if(await removeExternal(tx,userId))await recordSystemAudit(tx,{...audit,event:"external_identity_removed"});',
        );
      }
      if (file === "auth/http-runtime") {
        add("docsImport", 'import { googleRoutes } from "./google-http.js";');
        add("invitationPolicy", options.googleOnly ? '"external",' : '"either",');
        add("providerOption", "enableGoogle = false,");
        add(
          "accounts",
          "google: enableGoogle ? googleRoutes(database, transport, sessions, abuse, cookieName, env, " +
            String(!!options.googleOnly) +
            ") : undefined,",
        );
      }
      if (file === "auth/http") {
        if (language === "ts")
          add(
            "accounts",
            'google?: ReturnType<typeof import("./google-http.js").googleRoutes> | undefined;',
          );
        add("providerMount", "services.google?.(app, json, noBody);");
      }
      if (file === "auth/login-abuse")
        add(
          "providerBudget",
          "consumeGoogleIp: (ip" +
            (language === "ts" ? ": string" : "") +
            ') => consume(digest("ip", "google:" + canonicalIp(ip)), ipLimit * 2),',
        );
      if (file === "db/check-auth-privileges") {
        const names = ["external_identities", "oidc_attempts"];
        const tables = names.map((name) => "'public." + name + "'::regclass").join(",");
        add(
          "readPrivileges",
          "const external = await pool.query(`SELECT bool_and(",
          "relowner = 'table_owner'::regrole AND relkind = 'r'",
          "AND has_table_privilege(oid,'SELECT') AND has_table_privilege(oid,'INSERT')",
          "AND has_table_privilege(oid,'DELETE') AND NOT has_table_privilege(oid,'TRUNCATE,TRIGGER,MAINTAIN,DELETE WITH GRANT OPTION')",
          "AND NOT has_any_column_privilege(oid,'UPDATE,REFERENCES,SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION')",
          ") AS allowed FROM pg_class WHERE oid IN (" + tables + ")`);",
          'if (external.rows[0]?.allowed !== true) throw new Error("Privilegios de identidad externa incompatibles.");',
        );
        for (const key of ["writableTriggers", "deleteTriggers"]) add(key, ", " + tables);
        add(
          "authorityRoots",
          "UNION SELECT oid, false, true FROM pg_class WHERE oid IN (" + tables + ")",
        );
        if (!rbac)
          add(
            "authorityRoutines",
            "OR EXISTS (SELECT FROM protected_views a WHERE a.authority AND (has_table_privilege(p.proowner,a.relid,'DELETE,TRUNCATE,TRIGGER') OR has_any_column_privilege(p.proowner,a.relid,'INSERT,UPDATE')))",
          );
      }
    }
    if (options.totp)
      contributeTotp(file, options, (key, ...lines) => contribute(key, "totp", lines));
    await fs.writeFile(target, resolveInsertionPoints(content, contributions));
  }

  if (rbac) {
    const overlay = path.join(templatesDir(), "rbac-" + database);
    const history = path.join(backend, "drizzle");
    const journalFile = path.join(history, "meta/_journal.json");
    const journal = JSON.parse(await fs.readFile(journalFile, "utf8")) as {
      entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
    };
    const last = journal.entries.at(-1);
    const when = postgres ? 1797485412493 : 1797485412996;
    if (
      journal.entries.length !== 11 ||
      last?.idx !== 10 ||
      last.tag !== "0010_password_change_abuse_audit" ||
      last.when >= when
    )
      throw new Error("Historial Auth incompatible con RBAC.");
    for (const file of [
      "0011_rbac.sql",
      "meta/0011_snapshot.json",
      "0012_role_created.sql",
      "meta/0012_snapshot.json",
      "0013_role_governance.sql",
      "meta/0013_snapshot.json",
      "0014_user_status.sql",
      "meta/0014_snapshot.json",
      "0015_local_account.sql",
      "meta/0015_snapshot.json",
    ])
      await fs.copyFile(
        path.join(overlay, "drizzle", file),
        path.join(history, file),
        fs.constants.COPYFILE_EXCL,
      );
    journal.entries.push({
      idx: 11,
      version: last.version,
      when,
      tag: "0011_rbac",
      breakpoints: true,
    });
    journal.entries.push({
      idx: 12,
      version: last.version,
      when: 1797514031000,
      tag: "0012_role_created",
      breakpoints: true,
    });
    journal.entries.push({
      idx: 13,
      version: last.version,
      when: 1797514032000,
      tag: "0013_role_governance",
      breakpoints: true,
    });
    journal.entries.push({
      idx: 14,
      version: last.version,
      when: 1797514033000,
      tag: "0014_user_status",
      breakpoints: true,
    });
    journal.entries.push({
      idx: 15,
      version: last.version,
      when: 1797514034000,
      tag: "0015_local_account",
      breakpoints: true,
    });

    await fs.writeFile(journalFile, JSON.stringify(journal, null, 2) + "\n");
    for (const folder of [overlay, path.join(templatesDir(), "rbac")])
      await copyDir(path.join(folder, language), backend, path.basename(backend));
    const manifest = path.join(backend, "package.json");
    const base = JSON.parse(await fs.readFile(manifest, "utf8")) as PackageJson;
    const command =
      (language === "ts" ? "node --import tsx " : "node ") +
      "src/auth/local-account-cli." +
      language;
    const pkg = mergePackageJson(
      base,
      {
        scripts: {
          "auth:recover-password": command + " password",
          "auth:change-email": command + " email",
        },
      },
      "rbac",
    );
    await fs.writeFile(manifest, JSON.stringify(pkg, null, 2) + "\n");
    await compose(
      "auth/recover-admin",
      google
        ? {
            identityImport: ['import { removeExternal } from "./external-identity.js";'],
            identityRecovery: [
              "if (await removeExternal(tx,candidate.id))",
              '  await recordSystemAudit(tx,{ event:"external_identity_removed", actorId:null, targetUserId:candidate.id, requestId });',
            ],
          }
        : {},
    );
    await compose("auth/local-account-cli", {
      administrator: [
        postgres
          ? 'import { withPostgresAdministrator as withAdministrator } from "../db/bootstrap.js";'
          : 'import { withSqliteAdministrator as withAdministrator } from "../db/local-admin.js";',
        "process.exitCode = await runLocalAccountConsole(withAdministrator);",
      ],
    });
    await compose("rbac/catalog", {
      recovery:
        options.modality === "fullstack"
          ? [
              '{action:"recover", description:"Emitir recuperación administrada", principalOnly:true},',
            ]
          : [],
      docs: options.apiDocs
        ? [
            "{",
            '  resource: "swagger",',
            '  actions: [{ action: "read", description: "Consultar Swagger", principalOnly: false }],',
            "},",
          ]
        : [],
    });
  }

  if (options.auth) {
    const history = path.join(backend, "drizzle");
    const journalFile = path.join(history, "meta/_journal.json");
    const journal = JSON.parse(await fs.readFile(journalFile, "utf8")) as {
      entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
    };
    const auditIndex = rbac ? 16 : 11;
    const prefix = String(auditIndex).padStart(4, "0");
    const tag = prefix + "_business_audit";
    const source = path.join(
      templatesDir(),
      (rbac ? "rbac-" : "auth-") + database,
      "business-audit",
    );
    const previous = journal.entries.at(-1);
    if (!previous || previous.idx !== auditIndex - 1 || previous.when >= 1798000000000)
      throw new Error("Historial incompatible con la auditoría de negocio.");
    for (const file of [tag + ".sql", "meta/" + prefix + "_snapshot.json"])
      await fs.copyFile(
        path.join(source, file),
        path.join(history, file),
        fs.constants.COPYFILE_EXCL,
      );
    journal.entries.push({
      idx: auditIndex,
      version: previous.version,
      when: 1798000000000,
      tag,
      breakpoints: true,
    });
    if (google) {
      const source = path.join(templatesDir(), "google-" + database);
      await copyDir(path.join(source, language), backend, path.basename(backend));
      await copyDir(path.join(templatesDir(), "google", language), backend, path.basename(backend));
      if (options.publicRegistration)
        await copyDir(
          path.join(templatesDir(), "google-registration", language),
          backend,
          path.basename(backend),
        );
      await compose("auth/google-http", {});
      await compose("auth/external-identity", {});
      for (const name of ["external_identity", "oidc_attempts"]) {
        const idx = journal.entries.length;
        const prefix = String(idx).padStart(4, "0");
        const tag = prefix + "_" + name;
        for (const file of [tag + ".sql", "meta/" + prefix + "_snapshot.json"])
          await fs.copyFile(
            path.join(source, rbac ? "rbac" : "auth", file),
            path.join(history, file),
            fs.constants.COPYFILE_EXCL,
          );
        journal.entries.push({
          idx,
          version: previous.version,
          when: 1798000000000 + idx,
          tag,
          breakpoints: true,
        });
      }
    }
    const recovery = google
      ? path.join(templatesDir(), "google-" + database, rbac ? "rbac" : "auth", "recovery")
      : path.join(source, "recovery");
    const idx = journal.entries.length;
    const number = String(idx).padStart(4, "0");
    const recoveryTag = number + "_managed_recovery";
    for (const file of [recoveryTag + ".sql", "meta/" + number + "_snapshot.json"])
      await fs.copyFile(
        path.join(recovery, file),
        path.join(history, file),
        fs.constants.COPYFILE_EXCL,
      );
    journal.entries.push({
      idx,
      version: previous.version,
      when: 1798000000000 + idx,
      tag: recoveryTag,
      breakpoints: true,
    });
    if (google) {
      const idx = journal.entries.length,
        number = String(idx).padStart(4, "0"),
        tag = number + "_google_lifecycle";
      const folder = path.join(templatesDir(), "google-" + database);
      let sql = await fs.readFile(path.join(folder, "lifecycle.sql"), "utf8");
      if (options.googleOnly)
        sql +=
          "--> statement-breakpoint\n" +
          (await fs.readFile(path.join(folder, "exclusive.sql"), "utf8"));
      await fs.writeFile(path.join(history, tag + ".sql"), sql, { flag: "wx" });
      const snapshot = "meta/" + number + "_snapshot.json";
      await fs.copyFile(
        path.join(recovery, snapshot),
        path.join(history, snapshot),
        fs.constants.COPYFILE_EXCL,
      );
      journal.entries.push({
        idx,
        version: previous.version,
        when: 1798000000000 + idx,
        tag,
        breakpoints: true,
      });
    }
    if (options.totp) {
      const folder = path.join(templatesDir(), "totp-" + database);
      for (const dir of [folder, path.join(templatesDir(), "totp")])
        await copyDir(path.join(dir, language), backend, path.basename(backend));
      await compose("auth/totp-crypto", {});
      await compose("auth/rotate-totp", {});
      await appendTotpMigration(folder, history, recoveryTag, journal.entries, postgres);
    }
    await fs.writeFile(journalFile, JSON.stringify(journal, null, 2) + "\n");
  }

  // Drizzle Kit no conserva WITHOUT ROWID ni triggers al reconstruir SQLite.
  const auditHistory =
    options.auth && !postgres
      ? [
          "for (const file of sqlFiles) {",
          '  const migration = fs.readFileSync(path.join(migrationsFolder, file), "utf8");',
          '  if (!migration.includes("__new_audit_log_system")) continue;',
          '  if (!migration.includes("WITHOUT ROWID") ||',
          '      ["update", "delete", "replace"].some((op) => !migration.includes("CREATE TRIGGER audit_system_no_" + op)))',
          '    throw new Error("Revisar protección append-only de audit_log_system en " + file);',
          "}",
        ]
      : [];
  await compose(
    "db/migrate",
    {
      requireHistory: [
        "if (",
        '  !sqlFiles.includes("0011_rbac.sql") ||',
        '  !sqlFiles.includes("0012_role_created.sql") ||',
        '  !sqlFiles.includes("0013_role_governance.sql") ||',
        '  !sqlFiles.includes("0014_user_status.sql") ||',
        '  !sqlFiles.includes("0015_local_account.sql")',
        ")",
        '  throw new Error("Falta la migración RBAC.");',
        ...auditHistory,
      ],
      beforeMigrate: [
        'const { checkInstallation, synchronize } = await import("./rbac-migrate.js");',
        (postgres ? "await " : "") + "checkInstallation(client);",
      ],
      afterMigrate: [
        "try {",
        "  await synchronize(client);",
        "} catch {",
        '  throw new Error("Esquema migrado. Falló la sincronización RBAC.");',
        "}",
      ],
    },
    "src",
    { requireHistory: auditHistory },
  );
  if (!postgres)
    await compose(
      "sqlite-files.test",
      {
        history: [
          "await expect(migrate(url)).rejects.toMatchObject({",
          "  code: 1,",
          '  stderr: expect.stringContaining("Falta la migración RBAC."),',
          "});",
          'expect(readdirSync(root)).toEqual(["drizzle"]);',
          'const { cpSync } = await import("node:fs");',
          'cpSync(new URL("../drizzle/", import.meta.url), folder, { recursive: true });',
          'entries.push(...JSON.parse(readFileSync(journal, "utf8")).entries);',
        ],
      },
      "tests",
    );
  if (!options.auth) return;
  const fields = [
    "roleId",
    "targetRoleId",
    "permissionId",
    "targetUserId",
    "previousValue",
    "newValue",
  ];
  await compose("db/schema", {
    tables: ['export * from "./rbac-schema.js";'],
    businessFields: [
      '"role_id IS NULL AND target_role_id IS NULL AND permission_id IS NULL AND target_user_id IS NULL AND previous_value IS NULL AND new_value IS NULL AND " +',
    ],
    auditFields: fields.map((key) => {
      const column = key.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
      const type = postgres && key.endsWith("Id") && key !== "permissionId" ? "uuid" : "text";
      return key + ": " + type + '("' + column + '"),';
    }),
  });
  await compose("auth/audit-events", {
    events: [
      ...[
        "permission_added",
        "permission_retired",
        "permission_reactivated",
        "permission_description_changed",
        "role_permission_removed",
        "scope_permission_removed",
        "principal_role_created",
        "principal_permission_added",
        "role_created",
        "role_renamed",
        "role_deleted",
        "role_assigned",
        "role_revoked",
        "role_permission_added",
        "scope_created",
        "scope_deleted",
        "scope_permission_added",
      ].map((name) => name + ': { category: "security", severity: "info" },'),
      'user_reactivated: { category: "identity", severity: "info" },',
      'user_password_recovered: { category: "security", severity: "warning" },',
      'user_email_changed: { category: "identity", severity: "warning" },',
    ],
  });
  const audit: Record<string, string[]> = {
    details: fields.map((key) => key + ": input." + key + ","),
  };
  if (language === "ts") audit.context = fields.map((key) => key + "?: string;");
  await compose("auth/system-audit", audit);
  await compose(
    "auth/http-runtime",
    {
      permissionCheck: [
        "if (!permission || !(await hasPermission(tx, actor, permission))) return { status: 403 };",
      ],
      administration: ['const { createRoleService } = await import("../rbac/administration.js");'],
      accounts: [
        "accounts: createRoleService(writer, denials, env),",
        "rbac: {",
        "  router: rbacRoutes,",
        "  queries: createRoleQueries(database, writer, denials),",
        "  authenticate: requireAuth(),",
        "  readToken: transport.readToken,",
        "},",
      ],
      docsImport: [
        'import { hasPermission } from "../rbac/effective-permissions.js";',
        'import { createRoleQueries } from "../rbac/queries.js";',
        "export const rbacRoutes = express.Router();",
        ...(options.apiDocs
          ? ['import { requirePermission } from "../rbac/require-permission.js";']
          : []),
      ],
      docsGuard: options.apiDocs
        ? [
            "businessAuth.docsGuard = express",
            "  .Router()",
            '  .use(requireAuth(), requirePermission(database, "swagger.read"));',
          ]
        : [],
    },
    "src",
    {
      permissionCheck: ["if (permission !== null) return { status: 403 };"],
      docsImport: ['import { isInitialAdministrator } from "./initial-administrator.js";'],
      docsGuard: await readFragment(path.join(templatesDir(), "auth", language), "http.docs-guard"),
    },
  );
  const http: Record<string, string[]> = {
    proof: ["sessionToken: session.token,"],
    imports: [
      'import { mountRoleRoutes } from "../rbac/http.js";',
      'import { mountAccountStatus } from "./account-status-http.js";',
    ],
    accountRoutes: [
      "if (services.rbac && services.accounts)",
      "  mountRoleRoutes(services.rbac, services.accounts, json, noBody, handleError);",
      "if (services.accounts) mountAccountStatus(app, services.accounts, json, authenticated);",
    ],
  };
  if (language === "ts")
    http.accounts = [
      "accounts?: Parameters<typeof mountRoleRoutes>[1];",
      "rbac?: Parameters<typeof mountRoleRoutes>[0];",
    ];
  await compose("auth/managed-recovery", {
    imports: ['import {hasPermission} from "../rbac/effective-permissions.js";'],
    authority: ['if(!await hasPermission(tx,{userId:id,requestId},"users.recover"))return false;'],
    target: ["targetUserId:userId,"],
  });

  if (!rbac) await compose("auth/recover-admin", {});
  await compose("auth/recover-admin-console", {});
  await compose("auth/sessions", {});
  await compose("auth/login", {});
  await compose("auth/login-abuse", {});
  await compose("auth/http", http);
  await compose("auth/bootstrap", {
    imports: ['import { beginBootstrap, createPrincipal } from "../rbac/authority.js";'],
    inspect: [
      "if (existing) return database.transaction(async (tx) => Boolean(await beginBootstrap(tx)));",
    ],
    beforeIdentity: [
      'if (await beginBootstrap(tx)) throw new BootstrapError("ALREADY_INITIALIZED");',
    ],
    afterIdentity: ["await createPrincipal(tx, userId, requestId);"],
  });

  // Las pruebas de Auth también se ejecutan con sus esquemas históricos.
  const nullFields = fields.map((key) => key + ": null,");
  await compose(
    "admin-recovery-contract",
    {
      preparePrincipal: [
        'const { applicationCatalog } = await import("../src/rbac/catalog.js");',
        'const { permissions } = await import("../src/db/rbac-schema.js");',
        "await owner.insert(permissions).values(",
        "  applicationCatalog().map(({ id, description, principalOnly }) => ({",
        "    id,",
        "    description,",
        "    principalOnly,",
        "    active: true,",
        "  })),",
        ");",
        "await owner.transaction(async (tx) =>",
        '  (await import("../src/rbac/authority.js")).createPrincipal(tx, userId, randomUUID()),',
        ");",
      ],
    },
    "tests",
  );
  await compose("system-audit-contract", { denialFields: nullFields }, "tests");
  await compose(
    "bootstrap-contract",
    {
      imports: ['import { eq } from "drizzle-orm";'],
      authEvents: ['.where(eq(auditLogSystem.event, "bootstrap"))'],
    },
    "tests",
  );
  if (postgres) {
    const writableTables = [
      ", 'public.rbac_roles'::regclass, 'public.rbac_user_roles'::regclass, 'public.rbac_role_permissions'::regclass, 'public.rbac_admin_scopes'::regclass, 'public.rbac_scope_permissions'::regclass",
    ];
    await compose("db/check-auth-privileges", {
      readPrivileges: ['await (await import("./rbac-startup.js")).checkRbacPrivileges();'],
      writableTriggers: writableTables,
      deleteTriggers: writableTables,
      authorityRoots: [
        "UNION SELECT oid, false, true FROM pg_class",
        "WHERE relnamespace = 'public'::regnamespace AND relname IN",
        "  ('rbac_roles','rbac_permissions','rbac_user_roles','rbac_role_permissions','rbac_admin_scopes','rbac_scope_permissions')",
      ],
      authorityRoutines: [
        "OR EXISTS (SELECT FROM protected_views a WHERE a.authority AND (",
        "  has_table_privilege(p.proowner, a.relid, 'DELETE,TRUNCATE,TRIGGER')",
        "  OR has_any_column_privilege(p.proowner, a.relid, 'INSERT,UPDATE')))",
      ],
    });
    await compose(
      "session-postgres.test",
      {
        auditColumns: [
          "await first.query(",
          '  "ALTER TABLE audit_log_system ADD role_id uuid, ADD target_role_id uuid, ADD permission_id text, ADD target_user_id uuid, ADD previous_value text, ADD new_value text",',
          ");",
        ],
      },
      "tests",
    );
  } else {
    await compose(
      "activation-http.test",
      {
        catalog: ['await (await import("../src/rbac/authority.js")).synchronizeCatalog(database);'],
        principal: [
          "await database.transaction(async (tx) =>",
          '  (await import("../src/rbac/authority.js")).createPrincipal(tx, adminId, randomUUID()),',
          ");",
        ],
      },
      "tests",
    );
    await compose(
      "system-audit.test",
      { logoutFields: nullFields, bootstrapFields: nullFields },
      "tests",
    );
    for (const name of ["bootstrap", "login", "change-password", "logout", "auth-http-sqlite"]) {
      const db = name === "login" ? "owner" : "database";
      await compose(
        name + ".test",
        {
          ...(name === "auth-http-sqlite"
            ? {
                docsCatalog: [
                  'const { synchronizeCatalog, createPrincipal } = await import("../src/rbac/authority.js");',
                  "await synchronizeCatalog(db);",
                ],
                docsPrincipal: [
                  "await db.transaction(async (tx) => createPrincipal(tx, userId, randomUUID()));",
                ],
              }
            : {}),
          prepare: [
            'await (await import("../src/rbac/authority.js")).synchronizeCatalog(' + db + ");",
          ],
        },
        "tests",
      );
    }
  }
}

async function composeBackendInsertionPoints(
  backendDir: string,
  options: UserOptions,
  rbac: boolean,
): Promise<void> {
  await composePersistence(backendDir, options, rbac);
  for (const basename of ["app", "index"] as const) {
    const file = path.join(backendDir, "src", `${basename}.${options.language}`);
    const content = await fs.readFile(file, "utf8");
    const cleaned = cleanupInsertionPoints(content);
    const insertions: InsertionMap = {};
    const add = (point: string, contributor: string, lines: string[]) => {
      (insertions[point] ??= []).push({ contributor, lines });
    };
    const contributors = [];
    if (options.apiDocs) contributors.push("api-docs");
    if (options.auth && basename === "index") contributors.push("auth");
    if (options.database === "postgres" && basename === "index") {
      add(
        "startup",
        "database-postgres",
        options.auth
          ? [
              'const { checkAuthPrivileges } = await import("./db/check-auth-privileges.js");',
              "await checkAuthPrivileges();",
            ]
          : [
              'const { checkRuntimeIdentity } = await import("./db/client.js");',
              "await checkRuntimeIdentity();",
            ],
      );
    }
    if (options.database === "sqlite" && !options.auth && basename === "index")
      add("startup", "database-sqlite", [
        'if (process.env.DATABASE_URL) await import("./db/client.js");',
      ]);
    for (const contributor of contributors) {
      const overlay = path.join(templatesDir(), contributor, options.language);
      for (const point of ["imports", basename === "app" ? "routes" : "startup"]) {
        const lines = await readFragment(overlay, `${basename}.${point}`);
        if (options.auth && basename === "app" && point === "routes") {
          lines[0] = "setupApiDocs(app, protectApiDocs);";
        }
        add(point, contributor, lines);
      }
    }
    if (options.auth && basename === "app") {
      add("imports", "auth", [
        options.apiDocs
          ? 'import { authRoutes, protectApiDocs } from "./auth/http-runtime.js";'
          : 'import { authRoutes } from "./auth/http-runtime.js";',
      ]);
      add("beforeJson", "auth", ['app.use("/auth", authRoutes);']);
      if (rbac) {
        add("imports", "rbac", ['import { rbacRoutes } from "./auth/http-runtime.js";']);
        add("beforeJson", "rbac", ['app.use("/rbac", rbacRoutes);']);
      }
    }
    if (options.auth && basename === "index") {
      const name =
        "brixa-session-" +
        createHash("sha256")
          .update(path.basename(path.resolve(options.outputDir)))
          .digest("hex")
          .slice(0, 20);
      const sqlite = options.database === "sqlite";
      add("startup", "http-auth", [
        'const { initializeAuthHttp } = await import("./auth/http-runtime.js");',
        ...(sqlite
          ? [
              'const { authDatabase, sqliteActivationDatabase } = await import("./db/activation-write.js");',
              "const writer = sqliteActivationDatabase({ url: process.env.DATABASE_URL });",
              'const { client } = await import("./db/client.js");',
              "const db = authDatabase(client);",
            ]
          : ['const { db } = await import("./db/client.js");', "const writer = db;"]),
        `await initializeAuthHttp(${JSON.stringify(options.authTransport ?? DEFAULT_AUTH_TRANSPORT)}, ${JSON.stringify(name)}, db, writer${options.google ? ", process.env, undefined, true" : ""});`,
      ]);
    }
    if (rbac && basename === "index")
      add("startup", "rbac", [
        'const { checkRbacStartup } = await import("./db/rbac-startup.js");',
        "await checkRbacStartup();",
      ]);
    const result = Object.keys(insertions).length
      ? resolveInsertionPoints(content, insertions)
      : cleaned;
    if (result !== content) await fs.writeFile(file, result, "utf8");
  }
}

async function composeVite(frontend: string, { language, modality, pwa }: UserOptions) {
  const vitePath = path.join(frontend, `vite.config.${language}`);
  const content = await fs.readFile(vitePath, "utf-8");
  const imports = [];
  const config = [];
  const plugins = [];
  if (pwa) {
    imports.push({ contributor: "pwa", lines: ["import pwa from './pwa.mjs'"] });
    plugins.push({ contributor: "pwa", lines: ["pwa,"] });
  }
  if (modality === "fullstack") {
    imports.push({ contributor: "fullstack-proxy", lines: ["import process from 'node:process'"] });
    config.push({
      contributor: "fullstack-proxy",
      lines: [
        "server: {",
        "  proxy: {",
        "    '/api': {",
        "      target: process.env.BACKEND_URL || 'http://localhost:3000',",
        "      changeOrigin: true,",
        "      rewrite: (path) => path.replace(/^\\/api(?=\\/|$)/, ''),",
        "    },",
        "  },",
        "},",
      ],
    });
  }
  const insertions = { imports, plugins, config };
  const resolved = resolveInsertionPoints(content, insertions);
  await fs.writeFile(vitePath, resolved, "utf-8");
}

async function composeMetadata(frontend: string, privateApp: boolean, publicOrigin?: string) {
  const description = privateApp
    ? "Sign in to access your workspace."
    : "Your Brixa project is ready. Open the starter, make it yours, and build your first feature.";
  const tags = [
    `<meta name="description" content="${description}" />`,
    `<meta name="robots" content="${publicOrigin ? "index, follow" : "noindex, nofollow"}" />`,
  ];
  if (publicOrigin) {
    const origin = new URL(publicOrigin).origin;
    tags.push(
      `<link data-landing rel="canonical" href="${origin}/" />`,
      '<meta data-landing property="og:type" content="website" />',
      '<meta data-landing property="og:title" content="Build from a solid foundation." />',
      `<meta data-landing property="og:description" content="${description}" />`,
      `<meta data-landing property="og:url" content="${origin}/" />`,
      `<meta data-landing property="og:image" content="${origin}/brand/logo.png" />`,
    );
    await fs.writeFile(
      path.join(frontend, "public/robots.txt"),
      `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`,
    );
    await fs.writeFile(
      path.join(frontend, "public/sitemap.xml"),
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${origin}/</loc></url>
</urlset>
`,
    );
  }
  const file = path.join(frontend, "index.html");
  const html = await fs.readFile(file, "utf8");
  const marker = "<!-- @@INSERT:metadata@@ -->";
  if (!html.includes(marker)) throw new Error("Falta el marcador de metadatos en index.html.");
  await fs.writeFile(
    file,
    html.replace(marker, () => tags.join("\n    ")),
  );
}

async function composeFrontendInsertionPoints(
  frontendDir: string,
  language: Language,
  options: UserOptions,
): Promise<void> {
  const { i18n, authAppMode, publicOrigin, pwa, outputDir } = options;
  await composeMetadata(frontendDir, authAppMode === "private", publicOrigin);
  const mainExt = language === "ts" ? "tsx" : "jsx";
  const main = path.join(frontendDir, "src", `main.${mainExt}`);
  const entry = authAppMode ? "./features/auth/AuthApp" : "./App";
  const imports = i18n ? [`import './i18n.${language}'`] : [];
  imports.push(`import App from '${entry}.${mainExt}'`);
  await fs.writeFile(
    main,
    resolveInsertionPoints(await fs.readFile(main, "utf-8"), {
      imports: [{ contributor: "frontend", lines: imports }],
    }),
  );

  await composeVite(frontendDir, options);
  if (pwa) await applyPwaOverlay(frontendDir, language, path.basename(outputDir));
}

async function applyPwaOverlay(frontendDir: string, language: Language, name: string) {
  await copyDir(path.join(templatesDir(), "pwa"), frontendDir, name);
  const manifest = {
    name,
    short_name: Array.from(name).slice(0, 12).join(""),
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: "#574bc7",
    background_color: "#10101c",
    icons: ["192", "512"].map((size) => ({
      src: `/icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
  await fs.writeFile(
    path.join(frontendDir, "public/manifest.webmanifest"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  if (language === "ts") {
    await fs.writeFile(
      path.join(frontendDir, "pwa.d.mts"),
      "declare const pwa: import('vite').Plugin\nexport default pwa\n",
    );
  }
}

// ---------------------------------------------------------------------------
// Mensajes de usuario
// ---------------------------------------------------------------------------

export function formatGenerateError(error: GenerateError): string {
  switch (error.kind) {
    case "invalid_target_dir":
      return formatTargetDirError(error.inner);
    case "invalid_totp":
    case "invalid_google":
    case "rbac_requires_auth":
    case "auth_requires_backend_database":
    case "invalid_auth_transport":
    case "invalid_auth_app_mode":
      return formatAuthOptionsError(error);
    case "invalid_public_origin":
      return originError;
    case "unsupported_combination": {
      const supported = SUPPORTED_COMBINATIONS.map((k) => k.replace(/\+/g, " + ")).join(", ");
      const combo =
        error.database && error.database !== "none"
          ? `${error.modality} + ${error.language} + ${error.database}`
          : `${error.modality} + ${error.language}`;
      return (
        `La combinación "${combo}" no está soportada todavía.\n` +
        `Combinaciones soportadas: ${supported}.`
      );
    }
    case "copy_error":
      return `Error al copiar la plantilla: ${error.message}\nRevisa los permisos y el espacio disponible. Conserva cualquier archivo existente y reintenta en un directorio vacío.`;
  }
}

/**
 * Devuelve los pasos a seguir tras la generación exitosa.
 * Si la combinación no está entre las verificadas, incluye un aviso EXPERIMENTAL.
 */
export function nextStepsMessage(
  outputDir: string,
  modality?: Modality,
  database?: Database,
  docker?: boolean,
  language?: Language,
  apiDocs?: boolean,
  i18n?: boolean,
  auth?: boolean,
  authTransport?: UserOptions["authTransport"],
  authAppMode?: UserOptions["authAppMode"],
  rbac?: boolean,
  publicOrigin?: string,
  google?: boolean,
  googleOnly?: boolean,
  publicRegistration?: boolean,
  totp?: boolean,
  pwa?: boolean,
): string {
  const directory = path.resolve(outputDir);
  const changeDirectory = /^[\p{L}\p{N} ._:/\\-]+$/u.test(directory)
    ? `  cd "${directory}"`
    : "  Abre una terminal en el directorio del proyecto.";

  const variant =
    modality && language
      ? {
          modality,
          language,
          database,
          docker,
          apiDocs,
          i18n,
          auth,
          authTransport,
          rbac,
          google,
          googleOnly,
          publicRegistration,
          totp,
          publicOrigin,
          pwa,
          authAppMode:
            auth && modality === "fullstack" ? (authAppMode ?? DEFAULT_AUTH_APP_MODE) : undefined,
        }
      : undefined;
  const experimentalWarning =
    variant && !isVerified(variant)
      ? "\n  Combinación experimental (" +
        variantLabel(variant) +
        "). Si algo falla, abre un issue: https://github.com/acjoell/brixa/issues"
      : "";

  return [
    "",
    `✔ Proyecto creado en: ${outputDir}`,
    changeDirectory,
    ...(docker
      ? [
          "  Para fijar las dependencias de Docker antes del setup, consulta el inicio rápido del README.md.",
        ]
      : []),
    "  npm run setup  # Preparación opcional",
    "  Consulta el README.md generado para la preparación manual, los comandos de desarrollo y las guías.",
    experimentalWarning,
    "",
  ].join("\n");
}
