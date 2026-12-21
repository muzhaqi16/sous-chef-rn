import type { Amount } from '#domain/measure';
import type { PackageContents } from '#domain/stockAmount';
import { quantityIn, type MeasuringUnit } from './conversion';
import { pieceUnitIn } from './pieceUnit';

/**
 * What a pack holds, in the unit packs are counted in (a piece when none is
 * named): a pack of 4 pc is 4 pc and one of a dozen 12, as the API counts them.
 * Null where a pack is a thing of its own, as a case of 40 bottles is.
 */
export function piecesHeld(
  { amount, unitId }: Pick<PackageContents, 'amount' | 'unitId'>,
  countedIn: string | null | undefined,
  units: ReadonlyMap<string, MeasuringUnit & { readonly symbol: string }>,
): Amount | null {
  const inUnit = countedIn ?? pieceUnitIn(units.values())?.id;
  if (!inUnit) return null;
  const quantity = quantityIn({ quantity: amount, unitId }, inUnit, units);
  return quantity === null ? null : { quantity, unitId: inUnit };
}
