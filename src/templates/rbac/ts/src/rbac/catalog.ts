import { buildPermissionCatalog } from "./permission-catalog.js";
import type { PermissionModule } from "./permission-catalog.js";

// Los permisos administrativos delegables siguen sujetos al ámbito del actor.
const administration: PermissionModule = [
  {
    resource: "users",
    actions: [
      { action: "read", description: "Consultar cuentas", principalOnly: false },
      // @@INSERT:recovery@@
      { action: "register", description: "Registrar cuentas", principalOnly: false },
      { action: "disable", description: "Deshabilitar cuentas", principalOnly: false },
      { action: "reactivate", description: "Reactivar cuentas", principalOnly: false },
    ],
  },
  {
    resource: "activation",
    actions: [
      { action: "regenerate", description: "Regenerar activaciones", principalOnly: false },
      { action: "revoke", description: "Revocar activaciones", principalOnly: false },
    ],
  },
  {
    resource: "permissions",
    actions: [{ action: "read", description: "Consultar el catálogo", principalOnly: false }],
  },
  {
    resource: "roles",
    actions: [
      { action: "read", description: "Consultar roles y asignaciones", principalOnly: false },
      { action: "create", description: "Crear roles", principalOnly: true },
      { action: "rename", description: "Renombrar roles", principalOnly: true },
      { action: "delete", description: "Eliminar roles", principalOnly: true },
      { action: "assign", description: "Asignar roles ordinarios", principalOnly: false },
      { action: "revoke", description: "Retirar roles ordinarios", principalOnly: false },
      {
        action: "grant-permission",
        description: "Añadir permisos operativos",
        principalOnly: false,
      },
      {
        action: "revoke-permission",
        description: "Retirar permisos operativos",
        principalOnly: false,
      },
      {
        action: "manage-delegation",
        description: "Configurar ámbitos delegables",
        principalOnly: true,
      },
      {
        action: "manage-admin",
        description: "Administrar autoridad administrativa",
        principalOnly: true,
      },
    ],
  },
  // @@INSERT:docs@@
];

// Registrar aquí las declaraciones de los módulos de negocio.
const modules: PermissionModule[] = [];
export function applicationCatalog(...additional: PermissionModule[]) {
  return buildPermissionCatalog(administration, ...modules, ...additional);
}
