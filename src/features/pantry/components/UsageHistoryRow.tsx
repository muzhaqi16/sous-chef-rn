import React from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { formatDate } from '#features/pantry/hooks/usePantryItemTransformation';
import { Text } from '#components/atoms/Text';
import { useMoney } from '#hooks/settings/useMoney';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import type { UsageRecord } from '#features/pantry/types';
import { usageText } from '#features/pantry/utils/usageText';
import type { ReadingSystem } from '#domain/measure';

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

  const { did, facts, amount } = usageText(usage, {
    readingSystem,
    formatMoney: showsCost ? money : null,
    t,
  });

  return (
    <View style={styles.row}>
      <View style={styles.what}>
        <Text role="bodyStrong">{did}</Text>
        <Text role="caption" tone="secondary">
          {[formatDate(usage.usedAt), usage.who].filter(Boolean).join(' · ')}
        </Text>
        {facts ? (
          <Text role="caption" tone="secondary">
            {facts}
          </Text>
        ) : null}
        {usage.note ? (
          <Text role="caption" tone="secondary">
            {usage.note}
          </Text>
        ) : null}
      </View>
      <Text role="bodyStrong">{amount}</Text>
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
