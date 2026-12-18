import { describe, expect, it } from "vitest";
import { buildPermissionCatalog as ts } from "../src/templates/rbac/ts/src/rbac/permission-catalog.ts";
import { buildPermissionCatalog as js } from "../src/templates/rbac/js/src/rbac/permission-catalog.js";

const read = { action: "read", description: "Consultar pedidos", principalOnly: false };
const approve = { action: "approve", description: "Aprobar pedidos", principalOnly: false };
const orders = [{ resource: "orders", actions: [read, approve] }];
const manage = { action: "manage-admin", description: "Gestionar acceso", principalOnly: false };
const admin = [{ resource: "admin", actions: [manage] }];
const reserved = { action: "configure", description: "Configurar gobierno", principalOnly: true };
const governance = [{ resource: "system-v2", actions: [reserved] }];

describe.each([
  ["TS", ts],
  ["JS", js],
])("catálogo de permisos %s", (_, build) => {
  it("compone módulos en orden canónico y solo reserva capacidades explícitas", () => {
    const base = build(orders, admin);
    expect(base).toEqual([
      { id: "admin.manage-admin", resource: "admin", ...manage },
      { id: "orders.approve", resource: "orders", ...approve },
      { id: "orders.read", resource: "orders", ...read },
    ]);
    const extended = build(governance, admin, orders);
    expect(extended).toEqual([
      ...base,
      { id: "system-v2.configure", resource: "system-v2", ...reserved },
    ]);
    expect(build(orders, admin, governance)).toEqual(extended);
    expect(Object.isFrozen(extended)).toBe(true);
    expect(extended.every(Object.isFrozen)).toBe(true);
  });

  it("rechaza duplicados internos y colisiones entre módulos aun si cambian los metadatos", () => {
    expect(() => build([{ resource: "orders", actions: [read, read] }])).toThrow(
      "Permiso duplicado: orders.read",
    );
    const conflict = { ...read, description: "Otro texto", principalOnly: true };
    expect(() => build(orders, [{ resource: "orders", actions: [conflict] }])).toThrow(
      "Permiso duplicado: orders.read",
    );
  });

  it.each(["", "a b", "read ", "Read", "á", "*", "x.y", "-x", "x-", "x--y", "x_y", 1])(
    "rechaza el segmento %j sin normalizarlo",
    (segment) => {
      expect(() => build([{ resource: segment, actions: [read] }])).toThrow("Recurso inválido");
      expect(() =>
        build([{ resource: "orders", actions: [{ ...read, action: segment }] }]),
      ).toThrow("Acción inválida");
    },
  );

  it.each(
    [null, [], [null], [{}], [{ ...orders[0], alias: "sales" }]].map((declaration) => ({
      declaration,
    })),
  )("rechaza el módulo inválido $declaration", ({ declaration }) => {
    expect(() => build(declaration)).toThrow(TypeError);
  });

  it.each(
    [
      [],
      "read",
      [null],
      [{ action: "read", description: "Consultar" }],
      [{ ...read, description: "  " }],
      [{ ...read, description: 1 }],
      [{ ...read, principalOnly: "false" }],
      [{ ...read, id: "orders.other" }],
      [{ ...read, alias: "view" }],
    ].map((actions) => ({ actions })),
  )("rechaza acciones inválidas o ambiguas $actions", ({ actions }) => {
    expect(() => build([{ resource: "orders", actions }])).toThrow(TypeError);
  });
});
