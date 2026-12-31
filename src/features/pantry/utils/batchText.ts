import { purchaseDay } from '#domain/dateKey';
import type { ReadingSystem } from '#domain/measure';
import { narrowedTo } from '#entities/pantryItem/domain/packages';
import type {
  PantryItem,
  PantryItemBatch,
} from '#entities/pantryItem/domain/pantryItem';
import { asPackagesOrPieces } from '#entities/pantryItem/domain/stackAmount';
import {
  leftAsRead,
  shownStock,
} from '#entities/pantryItem/domain/stockDisplay';
import { formatDate } from '#features/pantry/hooks/usePantryItemTransformation';
import type { FormatMoney } from '#hooks/settings/useMoney';
import type { Translate } from '#i18n/types';
import {
  formatQuantityForDisplay,
  formatQuantityWithUnit,
} from '#utils/formatQuantity';
import { formatMonthDayYear } from '#utils/formatters/date';
import { packageSizeText } from './packageSizeText';

/** What is left of the part: whole packages, else its pieces or its part of one. */
function amountOf(batch: PantryItemBatch, stack: PantryItem | null): string {
  if (!stack?.unit) return formatQuantityForDisplay(batch.quantity);
  const holding = narrowedTo(stack, batch);
  const inside = asPackagesOrPieces(holding.heldQuantity, holding);
  if (stack.portionUnit && inside.unitId === stack.portionUnitId) {
    const { type } = stack.portionUnit;
    return formatQuantityWithUnit(
      leftAsRead(inside.quantity, type),
      stack.portionUnit,
    );
  }
  const left = leftAsRead(holding.heldQuantity, stack.unit.type);
  // As its stack reads: "1 doz" when that is whole or a common fraction of the
  // dozen the stack is shown in, else its own unit.
  const shown = shownStock(left, stack.unit, stack.displayUnit);
  return formatQuantityWithUnit(shown.quantity, shown.unit);
}

/** How a part that holds nothing any more went, and the day it did. */
function endOf(
  { status, depletedAt }: PantryItemBatch,
  t: Translate<'pantry'>,
): string {
  const date = formatDate(depletedAt);
  if (status === 'WASTED') {
    return date
      ? t('pantryItemDetail.batch.wastedOn', { date })
      : t('pantryItemDetail.batch.wasted');
  }
  return date
    ? t('pantryItemDetail.batch.depletedOn', { date })
    : t('pantryItemDetail.batch.depleted');
}

/** What a part is headed by: what is left of it, or how it went. */
export const batchHeading = (
  batch: PantryItemBatch,
  stack: PantryItem | null,
  t: Translate<'pantry'>,
): string =>
  batch.status === 'ACTIVE' ? amountOf(batch, stack) : endOf(batch, t);

/** When a part came, what it cost and where it is from. `money` is null where prices are off. */
export function batchOrigin(
  batch: PantryItemBatch,
  money: FormatMoney | null,
  t: Translate<'pantry'>,
): string {
  // What is left of one in use; one that is gone keeps what was paid for it.
  const cost = batch.status === 'ACTIVE' ? batch.totalCost : batch.totalPrice;
  return [
    batch.purchasedOn
      ? t('pantryItemDetail.batch.boughtOn', {
          date: formatMonthDayYear(purchaseDay(batch.purchasedOn)),
        })
      : t('pantryItemDetail.batch.addedOn', {
          date: formatDate(batch.createdAt),
        }),
    // Found stock has its stack's worth, which nobody paid.
    batch.purchasedOn && cost && money?.(cost),
    batch.store?.name,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** What one of a part's own packages holds; null where nobody said. */
export const batchPackageSize = (
  batch: PantryItemBatch,
  stack: PantryItem | null,
  system: ReadingSystem,
): string | null =>
  stack &&
  packageSizeText(
    {
      ...narrowedTo(stack, batch),
      netWeight: batch.netWeight,
      packageSize: batch.packageSize,
    },
    system,
  );
