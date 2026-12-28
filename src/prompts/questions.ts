import { select, input, confirm } from "@inquirer/prompts";
import type { RawOptions, Database } from "../types.js";
import {
  canEnableAuth,
  offersPublicHome,
  originError,
  validOrigin,
  DEFAULT_AUTH_APP_MODE,
  DEFAULT_AUTH_TRANSPORT,
} from "../validation/options.js";

/** Directorio de destino por defecto si el usuario no introduce ninguno. */
const DEFAULT_OUTPUT_DIR = "./my-project";

/**
 * Ejecuta el flujo de prompts interactivo.
 *
 * Devuelve `null` si el usuario cancela (Ctrl+C / ExitPromptError).
 * Lanza cualquier otro error inesperado para que lo capture el punto de entrada.
 */
export async function runPrompts(): Promise<RawOptions | null> {
  try {
    const modality = await select({
      message: "¿Qué tipo de proyecto quieres generar?",
      choices: [
        { name: "Frontend", value: "frontend" as const },
        { name: "Backend", value: "backend" as const },
        { name: "Aplicación completa (frontend + backend)", value: "fullstack" as const },
      ],
    });

    const language = await select({
      message: "¿Qué lenguaje quieres usar?",
      choices: [
        { name: "TypeScript", value: "ts" as const },
        { name: "JavaScript", value: "js" as const },
      ],
    });

    let database: Database = "none";
    if (modality === "backend" || modality === "fullstack") {
      database = await select({
        message: "¿Base de datos?",
        choices: [
          { name: "Ninguna", value: "none" as const },
          { name: "PostgreSQL", value: "postgres" as const },
          { name: "SQLite", value: "sqlite" as const },
        ],
        default: "none",
      });
    }

    let docker = false;
    if (modality === "backend" || modality === "fullstack") {
      docker = await confirm({
        message: "¿Docker?",
        default: false,
      });
    }

    let apiDocs = false;
    if (modality === "backend" || modality === "fullstack") {
      apiDocs = await confirm({
        message: "¿Documentación de API?",
        default: false,
      });
    }

    let i18n = false;
    if (modality === "frontend" || modality === "fullstack") {
      i18n = await confirm({
        message: "¿Internacionalización (i18n)?",
        default: false,
      });
    }

    const auth =
      canEnableAuth(modality, database) &&
      (await confirm({ message: "¿Autenticación (Auth)?", default: false }));
    const authTransport =
      auth && modality === "backend"
        ? await select({
            message: "¿Cómo se enviará la sesión de Auth?",
            choices: [
              { name: "Cookies", value: "cookie" as const },
              { name: "Bearer (cabecera Authorization)", value: "bearer" as const },
            ],
            default: DEFAULT_AUTH_TRANSPORT,
          })
        : undefined;

    const authAppMode =
      auth && modality === "fullstack"
        ? await select({
            message: "¿Cómo se accederá a la aplicación?",
            choices: [
              { name: "Aplicación privada", value: "private" as const },
              { name: "Landing pública + aplicación protegida", value: "public" as const },
            ],
            default: DEFAULT_AUTH_APP_MODE,
          })
        : undefined;

    const rbac =
      auth && (await confirm({ message: "¿Control de acceso por roles (RBAC)?", default: false }));
    const methods =
      auth && modality === "fullstack"
        ? await select({
            message:
              "¿Cómo accederán los usuarios ordinarios? Google requiere HTTPS. El principal conserva su contraseña.",
            choices: [
              { name: "Correo y contraseña", value: "local" as const },
              { name: "Google", value: "google" as const },
              { name: "Ambos", value: "both" as const },
            ],
            default: "local",
          })
        : "local";
    const google = methods === "both" || methods === "google";
    const publicRegistration =
      google &&
      authAppMode === "public" &&
      (await confirm({ message: "¿Permitir registro público con Google?", default: false }));
    const totp =
      auth &&
      (await confirm({
        message: "¿Habilitar autenticación de dos factores (TOTP)?",
        default: false,
      }));
    const pwa =
      modality !== "backend" &&
      (await confirm({
        message: "¿Habilitar aplicación web instalable (PWA)?",
        default: false,
      }));
    const outputDir = await input({
      message: "¿En qué directorio quieres generar el proyecto?",
      default: DEFAULT_OUTPUT_DIR,
    });

    const publicOrigin = offersPublicHome({ modality, auth, authAppMode })
      ? await input({
          message: "Origen HTTPS para indexar la portada (vacío para no indexar)",
          validate: (value) => !value || validOrigin(value) || originError,
        })
      : undefined;

    return {
      ...(publicOrigin ? { publicOrigin } : {}),
      modality,
      language,
      database,
      docker,
      apiDocs,
      i18n,
      ...(pwa ? { pwa: true } : {}),
      auth,
      ...(methods === "google" ? { googleOnly: true } : {}),
      ...(publicRegistration ? { publicRegistration: true } : {}),
      ...(totp ? { totp: true } : {}),
      ...(google ? { google: true } : {}),
      ...(rbac ? { rbac: true } : {}),
      authTransport,
      authAppMode,
      outputDir,
    };
  } catch (error: unknown) {
    // ExitPromptError se lanza cuando el usuario cancela con Ctrl+C.
    if (isExitPromptError(error)) {
      return null;
    }
    throw error;
  }
}

/** Detecta el error de cancelación de @inquirer/prompts sin importar la clase concreta. */
function isExitPromptError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "ExitPromptError"
  );
}
