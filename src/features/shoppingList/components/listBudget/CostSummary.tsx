import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { InfoRow } from '#components/atoms/InfoRow';
import { useTranslation } from '#i18n';
import { commonStyles } from '#styles/commonStyles';
import type { Money } from '#domain/money';
import { useFormatCurrency, useMoney } from '#hooks/settings/useMoney';
import {
  formatCostToGo,
  type ListCostToGo,
} from '#features/shoppingList/hooks/useListCostToGo';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';

interface CostSummaryProps {
  budgetAmount: Money | null;
  /** What was spent on bought lines. */
  totalCost: Money | null;
  /** Null until the list is read. */
  costToGo: ListCostToGo | null;
  /** Points an editor at the budget field below. */
  canEdit: boolean;
}

/**
 * The list's answer first: what is left to buy and what it may cost, what was
 * spent, and what that leaves of the budget.
 */
export const CostSummary: React.FC<CostSummaryProps> = ({
  budgetAmount,
  totalCost,
  costToGo,
  canEdit,
}) => {
  const { t } = useTranslation('shoppingList');
  const format = useFormatCurrency();
  const money = useMoney();
  const price = costToGo ? formatCostToGo(costToGo, format) : null;

  const toGoText = () => {
    if (!costToGo) return null;
    if (costToGo.lines === 0) {
      return t('shoppingListScreens.costSummary.nothingToGo');
    }
    return price
      ? t('shoppingListScreens.approxPrice', { price })
      : t('shoppingListScreens.costSummary.noPrices');
  };
  const toGo = toGoText();

  const budgetLine = () => {
    if (budgetAmount === null) {
      return (
        <InfoRow
          label={t('shoppingListScreens.costSummary.budget')}
          value={t('shoppingListScreens.budgetPlaceholder')}
          showBorder={false}
        />
      );
    }
    // What is left is in the budget's currency; an amount in another is left
    // out, as an unknown one is: a sum across currencies is not a value.
    const inBudget = (amount: Money | null | undefined) =>
      amount?.currencyCode === budgetAmount.currencyCode ? amount.amount : 0;
    const remaining =
      budgetAmount.amount - inBudget(totalCost) - inBudget(costToGo?.total);
    const inBudgetCurrency = (amount: number) =>
      format(amount, budgetAmount.currencyCode);
    return (
      <InfoRow
        label={t('shoppingListScreens.costSummary.budget')}
        value={null}
        showBorder={false}
      >
        <Text
          role="bodyStrong"
          tone={remaining < 0 ? 'danger' : 'secondary'}
          align="right"
          testID={shoppingListTestIDs.budgetRemaining}
        >
          {remaining < 0
            ? t('shoppingListScreens.budget.over', {
                amount: inBudgetCurrency(-remaining),
              })
            : t('shoppingListScreens.costSummary.leftOf', {
                amount: inBudgetCurrency(remaining),
                budget: money(budgetAmount),
              })}
        </Text>
      </InfoRow>
    );
  };

  return (
    <View testID={shoppingListTestIDs.costSummary}>
      <Text role="bodyStrong" style={commonStyles.settingsSectionTitle}>
        {t('shoppingListScreens.costSummary.title')}
      </Text>

      {toGo ? (
        <InfoRow label={t('shoppingListScreens.costSummary.toGo')} value={toGo}>
          <View style={styles.trailing}>
            <Text
              role="bodyStrong"
              tone="secondary"
              align="right"
              testID={shoppingListTestIDs.costToGo}
            >
              {toGo}
            </Text>
            {price && costToGo ? (
              <Text role="caption" tone="secondary" align="right">
                {t('shoppingListScreens.costSummary.priced', {
                  priced: costToGo.pricedLines,
                  count: costToGo.lines,
                })}
              </Text>
            ) : null}
          </View>
        </InfoRow>
      ) : null}

      <InfoRow label={t('labels.totalSpent')} value={money(totalCost)} />

      {budgetLine()}
      {budgetAmount === null && canEdit ? (
        <Text role="caption" tone="secondary">
          {t('shoppingListScreens.costSummary.setBudget')}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  trailing: {
    alignItems: 'flex-end',
    gap: theme.spacing.xs,
  },
}));
