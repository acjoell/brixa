/**
 * Brixa — punto de entrada del CLI.
 *
 * Devuelve el código de salida en lugar de llamar a process.exit directamente,
 * para que los tests puedan comprobar el resultado sin efectos secundarios.
 */
import { renderBanner, readVersion, shouldShowBanner, shouldUseColor } from "./banner.js";
import { runPrompts } from "./prompts/questions.js";
import { validateOptionsWithDir, formatValidationError } from "./validation/options.js";
import { generate, formatGenerateError, nextStepsMessage } from "./generator/generate.js";

export async function main(): Promise<number> {
  if (shouldShowBanner(process.stdout, process.env)) {
    console.log(
      renderBanner(
        readVersion(),
        shouldUseColor(process.stdout, process.env),
        process.stdout.columns,
      ),
    );
  }

  const raw = await runPrompts();

  if (raw === null) {
    // Cancelación limpia: el usuario salió con Ctrl+C.
    console.log("\nOperación cancelada.");
    return 0;
  }

  const result = await validateOptionsWithDir(raw);

  if (!result.ok) {
    console.error(`Error: ${formatValidationError(result.error)}`);
    return 1;
  }

  const {
    modality,
    language,
    database,
    docker,
    apiDocs,
    i18n,
    auth,
    authTransport,
    authAppMode,
    rbac,
    outputDir,
  } = result.value;

  const genResult = await generate(result.value);

  if (!genResult.ok) {
    console.error(`Error: ${formatGenerateError(genResult.error)}`);
    return 1;
  }

  console.log(
    nextStepsMessage(
      outputDir,
      modality,
      database,
      docker,
      language,
      apiDocs,
      i18n,
      auth,
      authTransport,
      authAppMode,
      rbac,
      result.value.publicOrigin,
      result.value.google,
      result.value.googleOnly,
      result.value.publicRegistration,
      result.value.totp,
      result.value.pwa,
    ),
  );
  return 0;
}
