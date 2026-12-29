import React from 'react';
import { useTranslation, type TranslationKey } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { AdjustmentKind } from '#entities/pantryItem/domain/usage';
import { formatDate } from '#features/pantry/hooks/usePantryItemTransformation';
import { Text } from '#components/atoms/Text';
import { formatQuantityWithUnit, formatReading } from '#utils/formatQuantity';
import { useMoney } from '#hooks/settings/useMoney';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import type { UsageRecord } from '#features/pantry/types';
import { usagePurposeLabel } from '#features/pantry/utils/usagePurposes';
import { wasteReasonLabel } from '#features/pantry/utils/wasteReasons';
import { isOwnKey } from '#domain/isOwnKey';
import { readingOf, type ReadingSystem } from '#domain/measure';

/** Local copy for the kinds the server writes itself; a person's has a note. */
const SYSTEM_REASON_KEY: Record<
  AdjustmentKind,
  TranslationKey<'pantry'> | null
> = {
  USER: null,
  STACK_MERGE: 'adjustQuantity.systemReason.stackMerged',
  STACK_PURGED: 'adjustQuantity.systemReason.stackPurged',
};

interface UsageHistoryRowProps {
  usage: UsageRecord;
  /** The system a recount stated in a unit reads in. */
  readingSystem: ReadingSystem;
}

/** One line of an item's history: what happened, when, who did it, how much. */
export const UsageHistoryRow: React.FC<UsageHistoryRowProps> = ({
  usage,
  readingSystem,
}) => {
  const { t } = useTranslation('pantry');
  const money = useMoney();
  const showsCost = useBudgetAndPricesEnabled();

  const { adjustmentKind, wasteReason, totalCost, statedAmount } = usage;
  // Read off the kind, not the purpose: found stock is a RESTOCK row too.
  const isCorrection = adjustmentKind !== null;
  const did = usagePurposeLabel(isCorrection ? 'ADJUSTMENT' : usage.purpose, t);
  const systemReason =
    adjustmentKind && isOwnKey(SYSTEM_REASON_KEY, adjustmentKind)
      ? SYSTEM_REASON_KEY[adjustmentKind]
      : null;
  const stated = statedAmount
    ? formatReading(readingOf(statedAmount, readingSystem))
    : null;
  // An estimate is good for "3 tbsp", not for the 0.094 carton it took off.
  const estimatedFor = usage.isEstimated ? stated : null;
  const facts = [
    systemReason && t(systemReason),
    wasteReason && wasteReasonLabel(wasteReason, t),
    stated &&
      (estimatedFor
        ? t('consumeItem.estimated')
        : t('adjustQuantity.countedAs', { amount: stated })),
    // 0 is a price, null is unknown.
    showsCost && totalCost && money(totalCost),
  ].filter(Boolean);
  // The amount is never negative: only a RESTOCK row puts stock in.
  const sign = usage.purpose === 'RESTOCK' ? '+' : '-';

  return (
    <View style={styles.row}>
      <View style={styles.what}>
        <Text role="bodyStrong">{did}</Text>
        <Text role="caption" tone="secondary">
          {[formatDate(usage.usedAt), usage.who].filter(Boolean).join(' · ')}
        </Text>
        {facts.length > 0 ? (
          <Text role="caption" tone="secondary">
            {facts.join(' · ')}
          </Text>
        ) : null}
        {usage.note ? (
          <Text role="caption" tone="secondary">
            {usage.note}
          </Text>
        ) : null}
      </View>
      <Text role="bodyStrong">
        {sign}
        {estimatedFor ??
          formatQuantityWithUnit(usage.quantityUsed, usage.usageUnit)}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.md,
  },
  what: {
    flex: 1,
    gap: theme.spacing.xs,
  },
}));
