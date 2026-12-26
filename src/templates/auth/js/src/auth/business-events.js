// Importar únicamente declaraciones estáticas de los módulos. Al retirar un evento,
// mover su nombre a retired para conservar el historial SQL sin habilitar escrituras.

const modules = [];
const retired = [];

export function businessCatalog(active, historical) {
  const current = active.flat();
  const all = [...current, ...historical];
  if (
    new Set(all).size !== all.length ||
    all.some(
      (name) =>
        typeof name !== "string" ||
        name.length > 128 ||
        !/^business\.[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name),
    )
  )
    throw new Error("Declaración de auditoría de negocio inválida o duplicada.");
  return Object.freeze({ current: Object.freeze(current), history: Object.freeze(all.sort()) });
}

export const businessEvents = businessCatalog(modules, retired);
