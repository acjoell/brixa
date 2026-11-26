import { clearLine, cursorTo } from "node:readline";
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
  const column = Math.min(36, Math.floor(width() * 0.66));
  const start = `${indent}${icon} ${label}`;
  if (!result) stream.write(start + "\n");
  else if (prefix + label.length + 2 <= column && column + result.length <= width())
    stream.write(start + " ".repeat(column - prefix - label.length) + result + "\n");
  else stream.write(`${start}\n${indent}  ${result}\n`);
}

let sectionNumber = 0;
export const terminalView = {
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
    if (interrupted || !color(stdout) || (stdout.columns || 0) < 16) return () => {};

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
