import path from "node:path";

// Los arneses usan ejecutables y argv. En Windows npm.cmd requeriría cmd.exe.
export function command(cmd, args) {
  if (cmd === "node") return [process.execPath, args];
  if (cmd !== "npm" || process.platform !== "win32") return [cmd, args];
  const npm = process.env.npm_execpath ?? process.env.NPM_EXECPATH;
  const cli =
    npm && path.isAbsolute(npm) && path.basename(npm).toLowerCase() === "npm-cli.js"
      ? npm
      : path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  return [process.execPath, [cli, ...args]];
}
