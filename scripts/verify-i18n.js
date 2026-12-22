import { command } from "./command.js";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Ejecuta V2 (SSR) en un subproceso aislado para que Vite createServer
 * no contamine process.env.NODE_ENV del proceso padre del arnés.
 */
async function verifyV2SSR(frontendDir, language) {
  const v2Script = path.join(here, "verify-i18n-v2.js");
  // Construir entorno sin NODE_ENV para que Vite lo ponga en "production"
  const childEnv = { ...process.env };
  delete childEnv.NODE_ENV;
  execFileSync(process.execPath, [v2Script, frontendDir, language], {
    stdio: "inherit",
    env: childEnv,
  });
}

/**
 * Ejecuta V3 (localStorage/navigator) en un subproceso aislado para no
 * contaminar globalThis ni process.env del proceso padre del arnés.
 */
async function verifyV3StorageAndNavigator(frontendDir) {
  const v3Script = path.join(here, "verify-i18n-v3.js");
  const childEnv = { ...process.env };
  delete childEnv.NODE_ENV;
  execFileSync(process.execPath, [v3Script, frontendDir], {
    stdio: "inherit",
    env: childEnv,
  });
}

function verifyV4DistStrings(frontendDir, language) {
  const assetsDir = path.join(frontendDir, "dist", "assets");
  if (!fs.existsSync(assetsDir)) {
    throw new Error(`Directorio de assets ${assetsDir} no existe tras npm run build`);
  }
  const files = fs.readdirSync(assetsDir);
  const jsFiles = files.filter((f) => f.endsWith(".js"));
  if (jsFiles.length === 0) {
    throw new Error("No se encontraron archivos JS en dist/assets/");
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(frontendDir, "package.json"), "utf-8"));
  const hasAuth = manifest.dependencies?.["react-router"] !== undefined;
  const app = language === "ts" ? "App.tsx" : "App.jsx";
  const hasWelcome = fs.existsSync(path.join(frontendDir, "src", app));
  const keys = hasWelcome ? [["home", "title"]] : [];
  if (hasAuth) {
    for (const key of [
      "loginTitle",
      "appTitle",
      "activationTitle",
      "notFoundTitle",
      "hidePassword",
      "hideNewPassword",
      "hideConfirmation",
      "sessionChecking",
      "expiryTitle",
      "expiryDetail",
      "stay",
      "changePassword",
      "passwordRejected",
      "changeUnknown",
    ]) {
      keys.push(["auth", key]);
    }
  }
  if (keys.length === 0) throw new Error("[V4] No hay vistas que verificar");

  const catalogs = ["en", "es"].map((locale) =>
    JSON.parse(
      fs.readFileSync(path.join(frontendDir, "src", "locales", `${locale}.json`), "utf-8"),
    ),
  );
  const bundles = jsFiles.map((file) => fs.readFileSync(path.join(assetsDir, file), "utf-8"));
  for (const [section, key] of keys) {
    const values = catalogs.map((catalog) => catalog[section]?.[key]);
    if (
      values.some((title) => typeof title !== "string" || !title.trim()) ||
      values[0] === values[1]
    ) {
      throw new Error(`[V4] ${section}.${key} debe tener textos distintos en inglés y español`);
    }
    for (const value of values) {
      if (!bundles.some((bundle) => bundle.includes(value))) {
        throw new Error(`[V4] Texto "${value}" no encontrado en dist/assets/`);
      }
    }
  }
}

export async function verifyI18n(frontendDir, language) {
  console.log(`\n--- Verificación i18n (V1–V4) en ${frontendDir} ---`);

  // V1. npm run check:i18n
  console.log("V1. Ejecutando check:i18n...");
  execFileSync(...command("npm", ["run", "check:i18n"]), {
    cwd: frontendDir,
    stdio: "inherit",
  });
  console.log("✔ V1. check:i18n completado con éxito.");

  // V2. SSR con Vite createServer en subproceso aislado (evita contaminación de NODE_ENV)
  const nodeEnvBefore = process.env.NODE_ENV;
  console.log("V2. Verificando SSR con Vite y react-dom/server (subproceso aislado)...");
  await verifyV2SSR(frontendDir, language);
  if (process.env.NODE_ENV !== nodeEnvBefore) {
    throw new Error(
      `[Arnés] NODE_ENV fue alterado por V2: era ${JSON.stringify(nodeEnvBefore)}, ahora es ${JSON.stringify(process.env.NODE_ENV)}. El aislamiento del subproceso no funcionó.`,
    );
  }
  console.log("✔ V2. SSR completado con éxito.");

  // V3. localStorage y navigator simulados en subproceso aislado
  console.log("V3. Verificando localStorage y navigator simulados (subproceso aislado)...");
  await verifyV3StorageAndNavigator(frontendDir);
  if (process.env.NODE_ENV !== nodeEnvBefore) {
    throw new Error(
      `[Arnés] NODE_ENV fue alterado por V3: era ${JSON.stringify(nodeEnvBefore)}, ahora es ${JSON.stringify(process.env.NODE_ENV)}. El aislamiento del subproceso no funcionó.`,
    );
  }
  console.log("✔ V3. localStorage y navigator completado con éxito.");

  // V4. Cadenas distintivas de en y es presentes en dist/
  console.log("V4. Verificando cadenas distintivas en dist/...");
  verifyV4DistStrings(frontendDir, language);
  console.log("✔ V4. Cadenas en dist/ completado con éxito.");
}
