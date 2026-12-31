import { isOwnKey } from '#domain/isOwnKey';
import { readingOf, type ReadingSystem } from '#domain/measure';
import type { Money } from '#domain/money';
import type { AdjustmentKind } from '#entities/pantryItem/domain/usage';
import type { UsageRecord } from '#features/pantry/types';
import { usagePurposeLabel } from '#features/pantry/utils/usagePurposes';
import { wasteReasonLabel } from '#features/pantry/utils/wasteReasons';
import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import { formatQuantityWithUnit, formatReading } from '#utils/formatQuantity';

/** Local copy for the kinds the server writes itself; a person's has a note. */
const SYSTEM_REASON_KEY: Record<
  AdjustmentKind,
  TranslationKey<'pantry'> | null
> = {
  USER: null,
  STACK_MERGE: 'adjustQuantity.systemReason.stackMerged',
  STACK_PURGED: 'adjustQuantity.systemReason.stackPurged',
};

/** One line of an item's history: what happened, what is known of it, how much. */
export function usageText(
  usage: UsageRecord,
  {
    readingSystem,
    formatMoney,
    t,
  }: {
    /** The system a recount stated in a unit reads in. */
    readingSystem: ReadingSystem;
    /** Null where prices are off. */
    formatMoney: ((cost: Money) => string) | null;
    t: Translate<'pantry'>;
  },
): { did: string; facts: string; amount: string } {
  const { adjustmentKind, wasteReason, totalCost, statedAmount } = usage;
  // Read off the kind, not the purpose: found stock is a RESTOCK row too.
  const did = usagePurposeLabel(
    adjustmentKind === null ? usage.purpose : 'ADJUSTMENT',
    t,
  );
  const systemReason =
    adjustmentKind && isOwnKey(SYSTEM_REASON_KEY, adjustmentKind)
      ? SYSTEM_REASON_KEY[adjustmentKind]
      : null;
  const stated = statedAmount
    ? formatReading(readingOf(statedAmount, readingSystem))
    : null;
  // An estimate is good for "3 tbsp", not for the 0.094 carton it took off.
  const estimatedFor = usage.isEstimated ? stated : null;
  // The amount is never negative: only a RESTOCK row puts stock in.
  const sign = usage.purpose === 'RESTOCK' ? '+' : '-';
  return {
    did,
    facts: [
      systemReason && t(systemReason),
      wasteReason && wasteReasonLabel(wasteReason, t),
      stated &&
        (estimatedFor
          ? t('consumeItem.estimated')
          : t('adjustQuantity.countedAs', { amount: stated })),
      // 0 is a price, null is unknown.
      totalCost && formatMoney?.(totalCost),
    ]
      .filter(Boolean)
      .join(' · '),
    amount: `${sign}${
      estimatedFor ??
      formatQuantityWithUnit(usage.quantityUsed, usage.usageUnit)
    }`,
  };
}
