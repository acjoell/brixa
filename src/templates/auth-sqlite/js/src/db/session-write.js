import { isInitialAdministrator } from "../auth/initial-administrator.js";

export function withSessionWrite(database, _userId, _hash, operation) {
  return database.transaction(operation);
}

export const lockSession = () => {
  // BEGIN IMMEDIATE ya reserva la escritura de la BD.
};
export { isInitialAdministrator as lockInitialAdministrator };
