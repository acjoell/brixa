import { clearLine, cursorTo, emitKeypressEvents, moveCursor } from "node:readline";
import { createInterface } from "node:readline/promises";
import { statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { stdout, stderr, env } = process;
const indent = "    ";
const terminal = stdout.isTTY === true && env.TERM !== "dumb";
const color = (stream) =>
  stream.isTTY && env.TERM !== "dumb" && env.NO_COLOR === undefined && stream.hasColors?.();
const unicode = terminal && /utf-?8/i.test(env.LC_ALL || env.LC_CTYPE || env.LANG || "");
const paint = (stream, code, text) => (color(stream) ? `\x1b[${code}m${text}\x1b[0m` : text);
const violet = stdout.hasColors?.(2 ** 24)
  ? "38;2;180;160;255"
  : stdout.hasColors?.(256)
    ? "38;5;147"
    : "35";
const width = () => Math.max(0, (stdout.columns || 80) - indent.length - 1);

function localLink(root, file) {
  const supportsLinks =
    terminal &&
    env.NO_COLOR === undefined &&
    !env.TMUX &&
    !env.STY &&
    (env.WT_SESSION ||
      /^(iTerm\.app|WezTerm|vscode)$/.test(env.TERM_PROGRAM || "") ||
      /^xterm-kitty$/.test(env.TERM || "") ||
      Number(env.VTE_VERSION) >= 5000);
  if (!supportsLinks) return file;
  const target = path.join(root, file);
  try {
    if (statSync(target, { throwIfNoEntry: false })?.isFile())
      return `\x1b]8;;${pathToFileURL(target).href}\x1b\\${file}\x1b]8;;\x1b\\`;
  } catch {
    // A missing or inaccessible target can still be displayed as plain text.
  }
  return file;
}

function row(stream, symbol, fallback, code, label, result) {
  const icon = paint(stream, code, unicode ? symbol : fallback);
  const prefix = unicode ? 2 : fallback.length + 1;
  const labelEnd = prefix + Array.from(label).length;
  const column = Math.min(36, Math.floor(width() * 0.58));
  const start = `${indent}${icon} ${label}`;
  if (!result) stream.write(start + "\n");
  else {
    const fits = column + Array.from(result).length <= width();
    if (labelEnd + 2 <= column && fits)
      stream.write(start + " ".repeat(column - labelEnd) + result + "\n");
    else stream.write(`${start}\n${indent}${" ".repeat(fits ? column : 2)}${result}\n`);
  }
}

const { stdin } = process;
const cancelled = () => new DOMException("Pregunta cancelada", "AbortError");

async function ask(question) {
  const line = createInterface({ input: stdin, output: stdout, terminal: terminal && stdin.isTTY });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  line.once("close", cancel);
  line.once("SIGINT", cancel);
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    return (
      await line.question(indent + paint(stdout, "1;" + violet, question), {
        signal: controller.signal,
      })
    ).trim();
  } finally {
    line.close();
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}

async function select(question, options, initial) {
  terminalView.text(paint(stdout, "1;" + violet, question));
  if (
    !terminal ||
    !stdin.setRawMode ||
    width() < Math.max(35, ...options.map(({ label }) => label.length + 3))
  ) {
    for (const [index, { label }] of options.entries()) terminalView.text(`${index + 1}. ${label}`);
    for (;;) {
      const answer = await ask(`Opción [${initial + 1}]: `);
      if (!answer) return options[initial].value;
      if (/^[1-9]$/.test(answer) && options[Number(answer) - 1])
        return options[Number(answer) - 1].value;
      terminalView.warn("Elige un número de la lista.");
    }
  }

  terminalView.detail("Usa ↑/↓ y Enter.");
  const raw = stdin.isRaw;
  const flowing = stdin.readableFlowing;
  let active = initial;
  const draw = () => {
    for (const [index, { label }] of options.entries())
      terminalView.text(index === active ? paint(stdout, violet, "> " + label) : "  " + label);
  };
  emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  try {
    return await new Promise((resolve, reject) => {
      const finish = (error) => {
        stdin.off("keypress", onKey);
        stdin.off("end", cancel);
        process.off("SIGINT", cancel);
        process.off("SIGTERM", cancel);
        if (error) reject(error);
        else resolve(options[active].value);
      };
      const cancel = () => finish(cancelled());
      const onKey = (_, key) => {
        if (!key) return;
        if (key.ctrl && ["c", "d"].includes(key.name)) cancel();
        else if (key.name === "return" || key.name === "enter") finish();
        else if (key.name === "up" || key.name === "down") {
          active = (active + (key.name === "up" ? -1 : 1) + options.length) % options.length;
          moveCursor(stdout, 0, -options.length);
          cursorTo(stdout, 0);
          draw();
        }
      };
      stdin.on("keypress", onKey);
      stdin.once("end", cancel);
      process.once("SIGINT", cancel);
      process.once("SIGTERM", cancel);
      draw();
      stdin.resume();
    });
  } finally {
    stdin.setRawMode(raw);
    if (!flowing) stdin.pause();
  }
}

let sectionNumber = 0;
export const terminalView = {
  ask,
  async select(question, options, initial) {
    const value = await select(question, options, initial);
    terminalView.info("Selección", options.find((option) => option.value === value).label);
    return value;
  },
  async confirm(question) {
    for (;;) {
      const answer = (await ask(question + " [y/N] ")).toLowerCase();
      if (answer === "y" || answer === "n" || answer === "") {
        if (!answer || !terminal || !stdin.isTTY)
          terminalView.info("Respuesta", answer === "y" ? "Sí" : "No");
        return answer === "y";
      }
      terminalView.warn("Responde y o n.");
    }
  },
  heading() {
    stdout.write(`\n${indent}${paint(stdout, "1;" + violet, "B R I X A")}  / setup\n`);
    terminalView.detail("Prepara tu proyecto. Empieza a crear.");
  },
  section(text) {
    const marker = `${String(++sectionNumber).padStart(2, "0")} ${unicode ? "──" : "--"}`;
    stdout.write(`\n${indent}${paint(stdout, violet, marker)} ${text}\n\n`);
  },
  rule() {
    stdout.write(
      `\n${indent}${paint(stdout, "2", (unicode ? "─" : "-").repeat(Math.min(48, width())))}\n\n`,
    );
  },
  text(text) {
    stdout.write(`${indent}${text}\n`);
  },
  detail(text) {
    terminalView.text(paint(stdout, "2", text));
  },
  documentation(root, files) {
    terminalView.detail("Documentación: " + files.map((file) => localLink(root, file)).join(" · "));
  },
  success: (label, result) => row(stdout, "✓", "[OK]", "32", label, result),
  info: (label, result) => row(stdout, "–", "[-]", "2", label, result),
  warn: (text) => row(stdout, "!", "[!]", "33", text),
  error: (text) => row(stderr, "✗", "[x]", "31", text),
  nextSteps(lines) {
    const content = ["Siguientes pasos", "", ...lines];
    const size = Math.max(Math.min(48, width()), 32, ...content.map((line) => line.length + 4));
    if (size > width()) {
      stdout.write("\n");
      terminalView.text(content[0]);
      for (const line of content.slice(1)) terminalView.text(line);
      return;
    }
    const [tl, tr, bl, br, side, horizontal] = unicode ? "┌┐└┘│─" : "++++|-";
    const edge = horizontal.repeat(size - 2);
    stdout.write("\n");
    terminalView.detail(tl + edge + tr);
    for (const line of content) {
      const border = paint(stdout, "2", side);
      terminalView.text(`${border} ${line.padEnd(size - 4)} ${border}`);
    }
    terminalView.detail(bl + edge + br);
  },
  progress(label, interactive, interrupted) {
    if (interactive) {
      terminalView.info(label);
      return () => {};
    }
    if (interrupted) return () => {};
    if (!color(stdout) || (stdout.columns || 0) < 16) {
      const notice = setTimeout(() => terminalView.info(label), 2000);
      return () => clearTimeout(notice);
    }

    const frames = unicode ? "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏" : "|/-\\";
    let frame = 0;
    const clear = () => {
      cursorTo(stdout, 0);
      clearLine(stdout, 0);
    };
    const draw = () => {
      clear();
      const available = Math.max(0, width() - 3);
      const status = label.length > available ? label.slice(0, available) + "…" : label;
      stdout.write(`${indent}${paint(stdout, violet, frames[frame++ % frames.length])} ${status}`);
    };
    draw();
    const timer = setInterval(draw, 100);
    return () => {
      clearInterval(timer);
      clear();
    };
  },
};
