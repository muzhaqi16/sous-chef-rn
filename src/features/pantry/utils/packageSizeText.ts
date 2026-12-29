import { currentReading, type ReadingSystem } from '#domain/measure';
import { narrowedTo } from '#entities/pantryItem/domain/packages';
import type {
  PantryItem,
  PantryItemBatch,
} from '#entities/pantryItem/domain/pantryItem';
import type { PantryItemDetail } from '#entities/pantryItem/domain/pantryItemDetail';
import { formatNetWeightDisplay, formatReading } from '#utils/formatQuantity';

type SizedStack = Pick<
  PantryItem,
  'netWeight' | 'netWeightUnit' | 'portionsPerTrackingUnit' | 'portionUnit'
> &
  Partial<Pick<PantryItemDetail, 'packageSize'>>;

/**
 * What a new package of a stack holds, its pieces and its weight ("12 pc",
 * "400 g"); null where nothing says. `saidPieces` is a count shown beside it.
 */
export function packageSizeText(
  stack: SizedStack,
  system: ReadingSystem,
  saidPieces?: number | null,
): string | null {
  const { netWeight, netWeightUnit, portionsPerTrackingUnit: pieces } = stack;
  // With no reading of the figure as it stands, it is shown as stored.
  const reading = currentReading(
    stack.packageSize,
    { value: netWeight, unitId: netWeightUnit?.id },
    system,
  );
  const parts = [
    pieces === saidPieces
      ? null
      : formatNetWeightDisplay(pieces, stack.portionUnit),
    reading
      ? formatReading(reading)
      : formatNetWeightDisplay(netWeight, netWeightUnit),
  ];
  return parts.filter(Boolean).join(' · ') || null;
}

/** The size of the one package held; null where it is the stack's default. */
export function ownPackageSizeText(
  stack: PantryItem,
  sole: PantryItemBatch | null,
  system: ReadingSystem,
): string | null {
  if (!sole) return null;
  const held = narrowedTo(stack, sole);
  const isDefault =
    held.netWeight === stack.netWeight &&
    held.portionsPerTrackingUnit === stack.portionsPerTrackingUnit;
  return isDefault
    ? null
    : packageSizeText({ ...held, packageSize: sole.packageSize }, system);
}
