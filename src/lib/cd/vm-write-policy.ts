/** Temporary store pilot. Re-enable real operations here, never by converting
 * existing simulations: their immutable flag must always prevent VM writes. */
export const VM_STORE_PILOT = true;
export const REAL_VM_LOCATION_ID = 182548; // Youmart CD: exact VM identity.
// Full application testing: no store may write to VM, including Youmart CD.
// Restore selected IDs here only after the user authorizes real operations.
export const VM_REAL_LOCATION_IDS: readonly number[] = [];
export function realVmLocation(locationId: number | string) {
  return !VM_STORE_PILOT || VM_REAL_LOCATION_IDS.some(id=>String(locationId)===String(id));
}
export function assertVmWrite(locationId: number | string, simulation = false) {
  if (simulation || !realVmLocation(locationId))
    throw Error(
      "Modo de testes: escrita no VM bloqueada para esta loja. Crie um pedido de Simulação no Logística.",
    );
}
