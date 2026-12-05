import { execFileSync } from "node:child_process";
import {
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  closeSync,
  realpathSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const windows = process.platform === "win32";
const warnings = new Set<string>();

function warn(message: string): void {
  if (warnings.has(message)) return;
  warnings.add(message);
  console.warn("SQLite: " + message);
}

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

function unsafe(reason: string): never {
  throw new Error(
    "Persistencia SQLite: " +
      reason +
      " Detén el backend y corrige el recurso o configura DATABASE_URL en un directorio privado.",
  );
}

function macAcl(directory: string, created: boolean): void {
  if (process.platform !== "darwin") return;
  let listing: string;
  try {
    listing = execFileSync("/bin/ls", ["-lde", directory], { encoding: "utf8", timeout: 2000 });
  } catch {
    if (created) unsafe("no se pudo comprobar la herencia ACL del directorio nuevo.");
    warn("no se pudieron consultar las ACL. Comprueba la política del directorio con el operador.");
    return;
  }
  if (!/\n\s*\d+:/.test(listing)) return;
  if (created) unsafe("el directorio nuevo heredó una ACL externa.");
  warn("el directorio tiene ACL adicionales. El operador debe verificar el acceso y la herencia.");
}

function localDirectory(directory: string, diagnoseAcl: boolean, dedicated = true): string {
  let created = false;
  try {
    lstatSync(directory);
  } catch (error) {
    if (!missing(error)) unsafe("no se pudo inspeccionar el directorio de datos.");
    if (windows)
      unsafe("crea primero el directorio de datos y configura sus ACL, incluida la herencia.");
    // Validate the parent before creating a missing child, including intermediate directories.
    const parent = path.dirname(directory);
    if (parent === directory) unsafe("no existe el directorio raíz.");
    localDirectory(parent, false, false);
    try {
      mkdirSync(directory, { mode: 0o700 });
      created = true;
    } catch (creationError) {
      if ((creationError as NodeJS.ErrnoException).code !== "EEXIST")
        unsafe("no se pudo crear el directorio de datos.");
    }
  }

  let resolved: string;
  let info: ReturnType<typeof statSync>;
  try {
    resolved = realpathSync(directory);
    info = statSync(resolved);
  } catch {
    unsafe("el directorio de datos no se puede resolver. Comprueba enlaces y junctions.");
  }
  if (!info.isDirectory()) unsafe("la ruta de datos no corresponde a un directorio.");
  if (resolved !== path.resolve(directory))
    warn(
      "la ruta de datos se resuelve a otro destino. Comprueba que el enlace o montaje sea el previsto.",
    );
  if (windows) {
    warn(
      "comprueba las ACL del directorio, la base y los auxiliares. Node no verifica su acceso efectivo.",
    );
    return resolved;
  }
  if (info.mode & 0o002 && (dedicated || !(info.mode & 0o1000)))
    unsafe("el directorio de datos permite escritura a otros usuarios.");
  if (created && (info.mode & 0o777) !== 0o700)
    unsafe("el directorio nuevo no tiene el modo 0700 requerido.");
  if (info.uid !== process.getuid?.() || info.mode & 0o077)
    warn(
      "el directorio existente usa permisos o propietario externos. Comprueba las identidades autorizadas.",
    );
  if (created || diagnoseAcl) macAcl(resolved, created);

  // A replaceable ancestor also permits replacing a private data directory.
  for (
    let ancestor = path.dirname(resolved);
    ancestor !== resolved;
    ancestor = path.dirname(ancestor)
  ) {
    const parent = statSync(ancestor);
    if (parent.mode & 0o002 && !(parent.mode & 0o1000))
      unsafe("un directorio padre permite reemplazar la ruta de datos.");
    if (path.dirname(ancestor) === ancestor) break;
  }
  return resolved;
}

function checkFile(file: string, label: string, publiclyTraversable: boolean): boolean {
  let info: ReturnType<typeof lstatSync>;
  try {
    info = lstatSync(file);
  } catch (error) {
    if (missing(error)) return false;
    unsafe("no se pudo inspeccionar " + label + ".");
  }
  if (!info.isFile() || info.nlink > 1) unsafe(label + " debe ser un archivo regular sin enlaces.");
  if (!windows) {
    if (publiclyTraversable && info.mode & 0o006)
      unsafe(label + " es accesible para otros usuarios por una ruta pública.");
    if (info.uid !== process.getuid?.() || info.mode & 0o077)
      warn(
        "un archivo existente usa permisos o propietario externos. Comprueba las identidades autorizadas.",
      );
  }
  return true;
}

function publiclyTraversable(directory: string): boolean {
  if (windows) return false;
  for (let ancestor = directory; ; ancestor = path.dirname(ancestor)) {
    if (!(statSync(ancestor).mode & 0o001)) return false;
    if (path.dirname(ancestor) === ancestor) return true;
  }
}

function localFilename(url: string | undefined): string {
  if (!url?.startsWith("file:"))
    unsafe(
      "se requiere SQLite en archivo. Configura DATABASE_URL=file:./data/app.db en un directorio privado.",
    );
  const raw = url.slice(5);
  if (/[?#]/.test(raw))
    unsafe("usa :memory: para una conexión privada o un archivo privado sin parámetros.");
  if (raw !== raw.trimEnd() || /[\t\r\n]/.test(raw))
    unsafe("la URL SQLite local no identifica un archivo válido.");
  let filename: string;
  try {
    filename = raw.startsWith("//") ? fileURLToPath(url) : decodeURIComponent(raw);
  } catch {
    unsafe("la URL SQLite local no identifica un archivo válido.");
  }
  if (
    !filename ||
    filename !== filename.trimEnd() ||
    filename.includes("\0") ||
    /[\\/]$/.test(filename) ||
    /^file:/i.test(filename) ||
    /^[/\\]{2}/.test(filename) ||
    /(?:^|[/\\]):memory:(?:$|[?#])/i.test(filename) ||
    (windows && /^[A-Za-z]:/.test(filename) && !path.isAbsolute(filename)) ||
    (windows &&
      filename
        .slice(path.parse(filename).root.length)
        .split(/[/\\]/)
        .some(
          (part) =>
            /[:<>"|?*]/.test(part) ||
            (part !== "." && part !== ".." && /[. ]$/.test(part)) ||
            /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
        ))
  )
    unsafe("la URL SQLite local no identifica un archivo válido.");
  return filename;
}

export function requirePersistentSqliteUrl(url: string | undefined): string {
  if (!url) unsafe("configura DATABASE_URL=file:./data/app.db en un directorio privado.");
  localFilename(url);
  return url;
}

export function openSqlite(
  { url }: { url: string | undefined },
  diagnoseAcl = true,
): Database.Database {
  if (url === ":memory:") return new Database(":memory:", { timeout: 0 });
  const filename = localFilename(url);
  const directory = localDirectory(path.dirname(filename), diagnoseAcl);
  const file = path.join(directory, path.basename(filename));
  const exposed = publiclyTraversable(directory);
  for (const suffix of ["-wal", "-shm", "-journal"])
    checkFile(file + suffix, "el auxiliar SQLite " + suffix, exposed);

  if (!checkFile(file, "la base SQLite", exposed)) {
    let descriptor: number | undefined;
    try {
      descriptor = openSync(file, "wx", 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST")
        unsafe("no se pudo crear la base SQLite de forma exclusiva.");
    }
    if (descriptor !== undefined) {
      try {
        if (!windows && (fstatSync(descriptor).mode & 0o777) !== 0o600)
          unsafe("la base nueva no tiene el modo 0600 requerido.");
      } finally {
        closeSync(descriptor);
      }
    }
    if (!checkFile(file, "la base SQLite", exposed))
      unsafe("la base SQLite desapareció durante la preparación.");
  }
  const database = new Database(file, { timeout: 0, fileMustExist: true });
  try {
    database.pragma("foreign_keys=ON");
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}
