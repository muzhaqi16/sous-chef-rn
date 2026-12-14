import type { UnitType } from '#domain/measure';

/** The symbol of the API's piece, the count it falls back to. */
export const PIECE_SYMBOL = 'pc';

/** The piece among `units`, when the device holds it. */
export const pieceUnitIn = <
  TUnit extends { readonly symbol: string; readonly type?: UnitType | null },
>(
  units: readonly TUnit[],
): TUnit | undefined =>
  units.find(unit => unit.type === 'COUNT' && unit.symbol === PIECE_SYMBOL);
