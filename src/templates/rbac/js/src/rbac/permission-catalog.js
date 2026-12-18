const segment = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function hasExactKeys(value, keys) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function isNonEmptyArray(value) {
  return Array.isArray(value) && value.length > 0;
}

function createPermission(resource, entry) {
  if (!hasExactKeys(entry, ["action", "description", "principalOnly"])) {
    throw new TypeError(`Declaración de permiso inválida en ${resource}`);
  }
  const { action, description, principalOnly } = entry;
  if (typeof action !== "string" || !segment.test(action)) {
    throw new TypeError(`Acción inválida en ${resource}`);
  }
  const id = `${resource}.${action}`;
  if (
    typeof description !== "string" ||
    !description.trim() ||
    typeof principalOnly !== "boolean"
  ) {
    throw new TypeError(`Metadatos inválidos para ${id}`);
  }
  return Object.freeze({ id, resource, action, description, principalOnly });
}

export function buildPermissionCatalog(...modules) {
  const permissions = new Map();
  for (const declarations of modules) {
    if (!isNonEmptyArray(declarations)) {
      throw new TypeError("Módulo de permisos inválido");
    }
    for (const declaration of declarations) {
      if (!hasExactKeys(declaration, ["resource", "actions"])) {
        throw new TypeError("Declaración de recurso inválida");
      }
      const { resource, actions } = declaration;
      if (typeof resource !== "string" || !segment.test(resource)) {
        throw new TypeError("Recurso inválido");
      }
      if (!isNonEmptyArray(actions)) {
        throw new TypeError(`Acciones inválidas en ${resource}`);
      }
      for (const entry of actions) {
        const permission = createPermission(resource, entry);
        if (permissions.has(permission.id)) throw new Error(`Permiso duplicado: ${permission.id}`);
        permissions.set(permission.id, permission);
      }
    }
  }
  return Object.freeze(
    [...permissions.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  );
}
