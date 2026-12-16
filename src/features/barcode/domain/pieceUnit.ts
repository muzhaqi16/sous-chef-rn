import type { UnitType } from '#domain/measure';
import { PIECE_REF } from '#entities/unit/domain/unit';

/** The piece among `units`, when the device holds it. */
export const pieceUnitIn = <
  TUnit extends { readonly symbol: string; readonly type?: UnitType | null },
>(
  units: readonly TUnit[],
): TUnit | undefined =>
  units.find(unit => unit.type === 'COUNT' && unit.symbol === PIECE_REF.symbol);
