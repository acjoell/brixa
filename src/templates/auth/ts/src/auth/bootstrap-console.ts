import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import type { WriteStream } from "node:tty";
import { BootstrapError } from "./bootstrap.js";
import { emailSchema } from "./email.js";
import { newPasswordIssue, parsePasswordPolicy } from "./password-policy.js";

const messages = {
  INVALID_CREDENTIALS:
    "Introduce un correo electrónico válido y una contraseña dentro de los límites.",
  ALREADY_INITIALIZED: "El administrador inicial ya está configurado.",
  EMAIL_IN_USE: "El correo electrónico ya pertenece a una cuenta existente.",
  BOOTSTRAP_FAILED:
    "No se pudo completar el bootstrap. Revisa la configuración, la conexión y el estado de la base de datos.",
};

const { stdout, stderr, env } = process;
const unicode =
  stdout.isTTY &&
  env.TERM !== "dumb" &&
  /utf-?8/i.test(env.LC_ALL || env.LC_CTYPE || env.LANG || "");
const violet = stdout.hasColors?.(2 ** 24)
  ? "38;2;180;160;255"
  : stdout.hasColors?.(256)
    ? "38;5;147"
    : "35";

function paint(stream: WriteStream, code: string, text: string) {
  return stream.isTTY && env.TERM !== "dumb" && env.NO_COLOR === undefined && stream.hasColors?.()
    ? `\x1b[${code}m${text}\x1b[0m`
    : text;
}

function mark(code: string, symbol: string, fallback: string, stream: WriteStream = stdout) {
  return paint(stream, code, unicode && stream.isTTY ? symbol : fallback);
}

const indent = "    ";

export async function readConsoleCredentials(
  policy?: ReturnType<typeof parsePasswordPolicy>,
  prompts = ["Contraseña", "Confirma la contraseña"],
) {
  const { stdin, stdout } = process;
  const rawBefore = stdin.isRaw;
  const answers: string[] = [];
  const echo = new Writable({
    write(chunk, _encoding, done) {
      // Oculta también el redibujado de readline al editar o pegar una contraseña.
      if (policy && answers.length === 0) stdout.write(chunk);
      done();
    },
  });
  const terminal = createInterface({ input: stdin, output: echo, terminal: true, historySize: 0 });
  const activeField = (label: string) => `${indent}${mark(violet, "◆", ">")} ${label}`;
  const completedField = (label: string) =>
    stdout.write(`${indent}${mark("32", "✓", "[OK]")} ${label}\n`);
  const errorLine = (message: string) =>
    stdout.write(`${indent}  ${mark("31", "✗", "[x]")} ${message}\n`);
  const hiddenPrompt = () => stdout.write(`${indent}  ${mark(violet, "❯", ">")} `);
  try {
    return await new Promise<string[] | null>((resolve, reject) => {
      let cancelled = false;
      const cancel = () => {
        cancelled = true;
        resolve(null);
      };
      terminal.on("SIGINT", cancel);
      terminal.on("error", () => reject(new Error("No se pudo leer la terminal.")));
      // readline puede emitir una línea parcial antes de cerrar al recibir EOF.
      stdin.prependOnceListener("end", cancel);
      process.once("SIGINT", cancel);
      process.once("SIGTERM", cancel);
      terminal.once("close", () => {
        stdin.off("end", cancel);
        process.off("SIGINT", cancel);
        process.off("SIGTERM", cancel);
        cancel();
      });
      terminal.on("line", (answer) => {
        const total = policy ? 3 : prompts.length;
        if (cancelled || answers.length === total) return;
        if (policy && answers.length === 0) {
          const email = emailSchema.safeParse(answer);
          if (!email.success) {
            errorLine("Introduce un correo válido, por ejemplo nombre@ejemplo.com.");
            stdout.write(activeField("Correo electrónico: "));
            return;
          }
          answers.push(email.data);
          completedField("Correo validado");
          stdout.write(`\n${activeField("Contraseña")}\n`);
          stdout.write(
            `${indent}  ${paint(stdout, "2", `Usa entre ${policy.minLength} y ${policy.maxLength} caracteres.`)}\n`,
          );
          hiddenPrompt();
          return;
        }
        if (policy && answers.length === 1) {
          const issue = newPasswordIssue(answer, answers[0], policy);
          if (issue) {
            const message = {
              format: "Elige otra contraseña dentro de los límites indicados.",
              length: `La contraseña debe tener entre ${policy.minLength} y ${policy.maxLength} caracteres.`,
              identity:
                "La contraseña debe ser distinta de tu correo, la parte antes de @ y el nombre del proyecto.",
            }[issue];
            stdout.write("\n");
            errorLine(message);
            hiddenPrompt();
            return;
          }
        }
        if (policy && answers.length === 2 && answer !== answers[1]) {
          answers.pop();
          stdout.write("\n");
          errorLine("Las contraseñas no coinciden. Vuelve a introducirlas.");
          stdout.write(`\n${activeField("Contraseña")}\n`);
          hiddenPrompt();
          return;
        }
        answers.push(answer);
        if (answers.length === total) resolve(answers);
        else if (policy) {
          stdout.write("\n");
          completedField("Contraseña validada");
          stdout.write(`\n${activeField("Confirmar contraseña")}\n`);
          hiddenPrompt();
        } else stdout.write("\n" + prompts[answers.length] + ": ");
      });
      if (policy) {
        stdout.write(`\n${indent}${paint(stdout, "1;" + violet, "Administrador inicial")}\n`);
        stdout.write(
          `${indent}${paint(stdout, "2", "Crea la primera cuenta de tu aplicación.")}\n\n`,
        );
        stdout.write(activeField("Correo electrónico: "));
      } else stdout.write(prompts[0] + ": ");
    });
  } finally {
    terminal.close();
    if (stdin.isRaw !== rawBefore) stdin.setRawMode(rawBefore);
    echo.destroy();
    stdout.write("\n");
  }
}

export async function runBootstrapConsole(
  bootstrap: (credentials: { email: string; password: string }) => Promise<unknown>,
  administratorExists: () => Promise<boolean>,
) {
  const assisted = process.argv.length === 3 && process.argv[2] === "--if-needed";
  if (!assisted && (process.argv.length !== 2 || !process.stdin.isTTY || !process.stdout.isTTY)) {
    process.stderr.write("Ejecuta auth:bootstrap en una terminal interactiva y sin argumentos.\n");
    process.exitCode = 1;
    return;
  }
  try {
    if (await administratorExists()) throw new BootstrapError("ALREADY_INITIALIZED");
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      process.stderr.write("Completa el bootstrap en una terminal interactiva.\n");
      process.exitCode = 1;
      return;
    }
    const answers = await readConsoleCredentials(parsePasswordPolicy());
    if (!answers) {
      process.stderr.write("Bootstrap cancelado.\n");
      process.exitCode = 130;
      return;
    }
    const [email, password] = answers;
    await bootstrap({ email, password });
    stdout.write(`${indent}${mark("32", "✓", "[OK]")} Administrador inicial creado.\n`);
  } catch (error) {
    if (assisted && error instanceof BootstrapError && error.code === "ALREADY_INITIALIZED") {
      stdout.write(`${indent}${mark("32", "✓", "[OK]")} ${messages.ALREADY_INITIALIZED}\n`);
      return;
    }
    const message =
      error instanceof BootstrapError ? messages[error.code] : messages.BOOTSTRAP_FAILED;
    stderr.write(`${indent}${mark("31", "✗", "[x]", stderr)} ${message}\n`);
    process.exitCode = 1;
  }
}
