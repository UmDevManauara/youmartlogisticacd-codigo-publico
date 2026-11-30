/** Whole packs must fit below PAR. Unknown balances never create capacity. */
export function packsBelowPar(par: number, balance: number, pack: number): number {
  if (![par, balance, pack].every(Number.isFinite) || pack <= 0) return 0;
  return Math.floor(Math.max(0, par - Math.max(0, balance)) / pack) * pack;
}
