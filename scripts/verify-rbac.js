import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { URL } from "node:url";
import { redact } from "../src/templates/backend-express-js/src/redact.js";
import { verifyVariant, runStep, provisionPostgres } from "./verify-auth.js";
import {
  getVariantLabel,
  startPostgresContainer,
  verifyDockerVariant,
} from "./verify-generated.js";
import {
  executeCommand,
  parseVitestReport,
  validateBaseline,
  runMutationCheck,
} from "./mutation-engine.js";
import { PILOT_SECURITY_MUTATIONS, rbacMutations } from "./security-mutations.js";

// Cada contrato PostgreSQL exige una BD vacía y roles exclusivos de esa BD.
const fixtures = {
  rbac: "BRIXA_TEST_RBAC_POSTGRES_URL",
  "permission-http": "BRIXA_TEST_RBAC_HTTP_POSTGRES_URL",
  "local-account": "BRIXA_TEST_LOCAL_ACCOUNT_POSTGRES_URL",
  "session-postgres": "BRIXA_TEST_POSTGRES_ADMIN_URL",
};
const clean = () =>
  Object.fromEntries(
    Object.keys(process.env)
      .filter((key) =>
        /^(BRIXA_TEST_|PG|DATABASE_|MIGRATION_|AUTH_|SESSION_|LOGIN_|ACTIVATION_|ARGON2_|ENABLE_API_DOCS|CORS_)/i.test(
          key,
        ),
      )
      .map((key) => [key, undefined]),
  );

export async function withFixture(directory, variant, file, run) {
  const name = path.basename(file).split(".")[0];
  if (variant.database !== "postgres" || !Object.hasOwn(fixtures, name)) return run(clean());
  const server = await startPostgresContainer({ auth: true });
  try {
    const connection = await provisionPostgres(server, directory);
    const env = clean();
    if (name === "session-postgres") {
      env.BRIXA_TEST_POSTGRES = "1";
      env.BRIXA_TEST_POSTGRES_ADMIN_URL = server.databaseUrl;
    } else {
      env[fixtures[name]] = connection.MIGRATION_DATABASE_URL;
      env.BRIXA_TEST_RBAC_APP_PASSWORD = new URL(connection.DATABASE_URL).password;
    }
    return await run(env);
  } finally {
    await server.stop();
  }
}

export async function baseline(directory, files, env) {
  const reportPath = path.join(directory, ".rbac-baseline.json");
  try {
    const result = await executeCommand(
      "npm",
      [
        "test",
        "--",
        ...files,
        "--no-file-parallelism",
        "--reporter=json",
        "--outputFile=" + path.basename(reportPath),
      ],
      directory,
      { env, timeoutMs: 180000 },
    );
    const report = parseVitestReport(reportPath);
    const failure = validateBaseline(report, result);
    if (failure) {
      // Vitest con --outputFile deja las aserciones en el JSON, no en stderr.
      const failures = [];
      for (const suite of Array.isArray(report?.testResults) ? report.testResults : []) {
        const name = path.basename(suite?.name ?? "");
        if (suite?.message) failures.push(name + ": " + suite.message);
        for (const test of Array.isArray(suite?.assertionResults) ? suite.assertionResults : []) {
          if (test?.status !== "failed") continue;
          failures.push(name + " > " + test.fullName + "\n" + (test.failureMessages?.[0] ?? ""));
        }
      }
      const details = failures.length ? failures.join("\n") : result.stderr || result.stdout;
      throw new Error("Línea base RBAC: " + failure + "\n" + redact(details).slice(0, 4000));
    }
    for (const file of files)
      if (!report.testResults.some((suite) => path.basename(suite.name) === file))
        throw new Error("Contrato ausente: " + file);
    console.log("RBAC: " + report.numPassedTests + " pruebas superadas");
  } finally {
    await rm(reportPath, { force: true });
  }
}

export async function verifyRbacContracts(directory, variant, env) {
  const files = (await readdir(path.join(directory, "tests"))).filter((f) =>
    f.endsWith(".test." + variant.language),
  );
  const isolated =
    variant.database === "postgres"
      ? Object.keys(fixtures).map((name) => name + ".test." + variant.language)
      : [];
  for (const name of [
    "rbac",
    "permission-http",
    "local-account",
    "db",
    "errors",
    "cors",
    "health",
    "docs",
  ])
    if (!files.includes(name + ".test." + variant.language))
      throw new Error("Falta contrato " + name);
  await baseline(
    directory,
    files.filter((f) => !isolated.includes(f)),
    { ...clean(), DATABASE_URL: env.DATABASE_URL },
  );
  for (const file of isolated)
    await withFixture(directory, variant, file, (vars) => baseline(directory, [file], vars));
}

export async function verifyRbacMutation(directory, variant, mutation) {
  const testFile = mutation.testFile(variant.language);
  const result = await withFixture(directory, variant, testFile, (env) =>
    runMutationCheck({
      ...mutation,
      projectDir: directory,
      targetRelPath: mutation.targetRelPath(variant.language),
      testFile,
      env,
    }),
  );
  if (result.status !== "MUTATION_DETECTED")
    throw new Error(mutation.id + ": " + result.status + " " + (result.reason ?? ""));
  console.log("DETECTADA " + mutation.id);
  return { id: mutation.id, ...result };
}

export async function verifyRbacVariant(variant, mode) {
  const results = [];
  await verifyVariant(variant, undefined, {
    installOnly: mode === "audit",
    async checkInstall(directory, { backend }) {
      const options = { timeoutMs: 120000 };
      if (mode !== "functional")
        await runStep(
          "Auditoría RBAC",
          "npm",
          ["audit", "--audit-level=moderate"],
          directory,
          options,
        );
      if (mode === "audit") return;
      await runStep("Lint", "npm", ["run", "lint"], directory, options);
      if (backend && variant.language === "ts")
        await runStep("Tipos", "npm", ["run", "typecheck"], directory, options);
    },
    async checkBackend(directory, env) {
      await verifyRbacContracts(directory, variant, env);
      if (mode === "security")
        for (const mutation of [...PILOT_SECURITY_MUTATIONS, ...rbacMutations(variant.database)])
          results.push(await verifyRbacMutation(directory, variant, mutation));
      if (variant.docker)
        await verifyDockerVariant(
          directory,
          variant.modality,
          variant.language,
          variant.database,
          getVariantLabel(variant),
          variant.apiDocs,
          true,
          true,
        );
    },
  });
  if (mode === "security") return results;
}
