import type { UnitType } from '#domain/measure';
import { PIECE_REF } from './unit';

/** The piece among `units`, when the device holds it. */
export const pieceUnitIn = <
  TUnit extends { readonly symbol: string; readonly type?: UnitType | null },
>(
  units: Iterable<TUnit>,
): TUnit | undefined => {
  for (const unit of units) {
    if (unit.type === 'COUNT' && unit.symbol === PIECE_REF.symbol) return unit;
  }
  return undefined;
};
