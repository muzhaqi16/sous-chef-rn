import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import type { StaticScreenProps } from '@react-navigation/native';
import type { ListRenderItemInfo } from '@shopify/flash-list';
import type { ItemPurchase } from '#entities/shoppingList/domain/purchase';
import { useItemPurchaseHistory } from '#features/shoppingList/hooks/useItemPurchaseHistory';
import { StyleSheet } from 'react-native-unistyles';
import { Icon, type IconName } from '#components/atoms/Icon';
import { RowCard } from '#components/atoms/RowCard';
import { commonStyles } from '#styles/commonStyles';

import { Text } from '#components/atoms/Text';
import { PaginatedHistoryScreen } from '#components/templates/PaginatedHistoryScreen';
import { UNKNOWN_AMOUNT } from '#utils/formatters/number';
import { moneyByCurrency, resolveCurrency, type Money } from '#domain/money';
import {
  useFormatCurrency,
  useMoney,
  usePreferredCurrency,
  type FormatMoney,
} from '#hooks/settings/useMoney';
import { formatDateTime, formatMonthDayYear } from '#utils/formatters/date';
import { isCalendarDayInstant, purchaseDay } from '#domain/dateKey';
import { formatQuantityWithUnit } from '#utils/formatQuantity';
import { personName } from '#utils/formatters/memberFormatters';
import { PerUnitHint } from '#features/shoppingList/components/PerUnitHint';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';

const keyExtractor = (item: { id: string }) => item.id;

type RouteParams = {
  itemId: string;
  itemName: string;
};

// A receipt records its day and no time, so it shows as that day alone.
const formatDate = (dateString: string) =>
  isCalendarDayInstant(dateString)
    ? formatMonthDayYear(purchaseDay(dateString))
    : formatDateTime(new Date(dateString));

// null for a missing/zero amount, so an auto-recorded purchase omits the row
// rather than show "$0.00". Formatted from the ISO code, not `currencySymbol`,
// so the symbol and separator land where the locale puts them.
const formatPrice = (
  price: Money | null | undefined,
  money: FormatMoney,
): string | null => {
  // Only an ABSENT price has nothing to show. A price recorded as zero is a
  // price somebody entered — a comped or free line — and it is counted in the
  // totals below, so suppressing its own row would disagree with them.
  if (price == null) return null;
  return money(price);
};

/**
 * Spend and the average purchase per currency (never summed across), in order
 * of first appearance. Priced purchases only: a NULL price is unknown, not zero,
 * while a RECORDED zero was entered and counts.
 */
const spendByCurrency = (
  purchases: readonly ItemPurchase[],
  preferredCurrency: string,
) => {
  const tallies = new Map<string, { total: number; count: number }>();
  for (const { totalPrice } of purchases) {
    if (totalPrice == null) continue;
    const code = resolveCurrency(totalPrice.currencyCode, preferredCurrency);
    const tally = tallies.get(code) ?? { total: 0, count: 0 };
    tallies.set(code, {
      total: tally.total + totalPrice.amount,
      count: tally.count + 1,
    });
  }
  const entries = [...tallies];
  return {
    totals: entries.map(([currencyCode, { total }]) => ({
      currencyCode,
      amount: total,
    })),
    averages: entries.map(([currencyCode, { total, count }]) => ({
      currencyCode,
      amount: total / count,
    })),
  };
};

/** One fact about a purchase on a line of its own: its icon, label and value. */
const PurchaseDetailRow: React.FC<{
  icon: IconName;
  label: string;
  children: string;
}> = ({ icon, label, children }) => (
  <View style={styles.purchaseDetailRow}>
    <Icon name={icon} size="xsPlus" tone="iconSecondary" />
    <Text role="caption" tone="secondary" style={styles.purchaseDetailLabel}>
      {label}
    </Text>
    <Text role="label" style={styles.purchaseDetailValue}>
      {children}
    </Text>
  </View>
);

type PurchaseHistoryItemProps = ListRenderItemInfo<ItemPurchase> & {
  totalCount: number;
};

const PurchaseHistoryItemComponent: React.FC<PurchaseHistoryItemProps> = ({
  item: purchase,
  index,
  totalCount,
}) => {
  const { t } = useTranslation('shoppingList');
  const money = useMoney();
  // Off, a purchase reads as when and how much, with no price.
  const showPrices = useBudgetAndPricesEnabled();
  const priceText = showPrices ? formatPrice(purchase.totalPrice, money) : null;
  // At quantity 1 the per-unit price IS the total. Every other quantity gets
  // the rate — a fractional one most of all.
  const perUnitText =
    purchase.quantity !== 1 ? formatPrice(purchase.unitPrice, money) : null;

  return (
    <RowCard>
      <View style={[commonStyles.rowSurface, commonStyles.rowContent]}>
        <View style={styles.purchase}>
          <View style={styles.purchaseHeader}>
            <View style={styles.purchaseNumber}>
              <Text role="label" style={styles.purchaseNumberText}>
                #{totalCount - index}
              </Text>
            </View>
            <Text role="label" style={styles.purchaseDate}>
              {formatDate(purchase.purchasedAt)}
            </Text>
          </View>

          <View style={styles.purchaseDetails}>
            <View style={styles.purchaseSummaryRow}>
              <View style={styles.purchaseInlineGroup}>
                <Icon name="cube-outline" size="xsPlus" tone="iconSecondary" />
                <Text
                  role="caption"
                  tone="secondary"
                  style={styles.purchaseDetailLabel}
                >
                  {t('purchaseHistory.quantityLabel')}
                </Text>
                <Text role="label">
                  {formatQuantityWithUnit(purchase.quantity, {
                    symbol: purchase.unitLabel,
                  })}
                </Text>
              </View>

              {!!priceText && (
                <View style={styles.purchaseInlineGroup}>
                  <Icon
                    name="pricetag-outline"
                    size="xsPlus"
                    tone="iconSecondary"
                  />
                  <Text
                    role="caption"
                    tone="secondary"
                    style={styles.purchaseDetailLabel}
                  >
                    {t('purchaseHistory.priceLabel')}
                  </Text>
                  <View style={styles.purchasePriceCell}>
                    <Text role="label">{priceText}</Text>
                    {!!perUnitText && (
                      <PerUnitHint
                        price={perUnitText}
                        unit={purchase.unitLabel}
                      />
                    )}
                  </View>
                </View>
              )}
            </View>

            {purchase.storeName ? (
              <PurchaseDetailRow
                icon="storefront-outline"
                label={t('purchaseHistory.storeLabel')}
              >
                {purchase.storeName}
              </PurchaseDetailRow>
            ) : null}
            <PurchaseDetailRow
              icon="person-outline"
              label={t('purchaseHistory.purchasedBy')}
            >
              {personName(purchase.purchasedBy) ?? t('labels.someone')}
            </PurchaseDetailRow>
          </View>
        </View>
      </View>
    </RowCard>
  );
};

const PurchaseHistoryItem = PurchaseHistoryItemComponent;

const getPurchaseItemType = () => 'item';

// A factory so the row gets the count as a prop and `renderItem` still has one
// identity per count, not one per screen render.
const makeRenderItem =
  (totalCount: number) => (info: ListRenderItemInfo<ItemPurchase>) =>
    <PurchaseHistoryItem {...info} totalCount={totalCount} />;

const PurchaseHistoryHeader: React.FC<{
  totalCount: number;
  totalSpent: string;
  averageSpent: string;
}> = ({ totalCount, totalSpent, averageSpent }) => {
  const { t } = useTranslation('shoppingList');
  const showPrices = useBudgetAndPricesEnabled();
  return (
    <View style={styles.statsContainer}>
      <Text role="body">
        {t('purchaseHistory.totalPurchases')}{' '}
        <Text role="bodyStrong" style={styles.statsValue}>
          {totalCount}
        </Text>
      </Text>
      {showPrices ? (
        <>
          <Text role="body" style={styles.statsRow}>
            {t('purchaseHistory.totalSpent')}{' '}
            <Text role="bodyStrong" style={styles.statsValue}>
              {totalSpent}
            </Text>
          </Text>
          <Text role="body" style={styles.statsRow}>
            {t('purchaseHistory.averagePrice')}{' '}
            <Text role="bodyStrong" style={styles.statsValue}>
              {averageSpent}
            </Text>
          </Text>
        </>
      ) : null}
    </View>
  );
};

export const PurchaseHistoryScreen: React.FC<
  StaticScreenProps<RouteParams>
> = ({ route }) => {
  const { t } = useTranslation('shoppingList');
  const { itemId, itemName } = route.params;

  const {
    purchases,
    totalCount,
    state,
    loadMore,
    hasNextPage,
    isFetchingMore,
    retry,
  } = useItemPurchaseHistory(itemId);
  const preferredCurrency = usePreferredCurrency();
  const money = useFormatCurrency();

  // With no priced purchase the spend is unknown, never zero. The API states no
  // money totals, so they stay unknown until every page is loaded.
  const spend = spendByCurrency(
    hasNextPage ? [] : purchases,
    preferredCurrency,
  );
  const totalSpent = moneyByCurrency(spend.totals, money) ?? UNKNOWN_AMOUNT;
  const averageSpent = moneyByCurrency(spend.averages, money) ?? UNKNOWN_AMOUNT;

  return (
    <PaginatedHistoryScreen
      title={t('labels.purchaseHistory')}
      subtitle={itemName}
      items={purchases}
      state={state}
      onRetry={retry}
      onEndReached={loadMore}
      hasNextPage={hasNextPage}
      isFetchingMore={isFetchingMore}
      keyExtractor={keyExtractor}
      renderItem={makeRenderItem(totalCount)}
      getItemType={getPurchaseItemType}
      summary={
        <PurchaseHistoryHeader
          totalCount={totalCount}
          totalSpent={totalSpent}
          averageSpent={averageSpent}
        />
      }
      emptyIcon="receipt-outline"
      emptyTitle={t('purchaseHistory.emptyTitle')}
      emptyDescription={t('purchaseHistory.emptySubtitle')}
      componentName="PurchaseHistoryScreen"
    />
  );
};

const styles = StyleSheet.create(theme => ({
  statsContainer: {
    backgroundColor: theme.colors.infoLight,
    padding: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.info,
  },
  statsValue: {
    color: theme.colors.info,
  },
  statsRow: {
    marginTop: theme.spacing.xs,
  },
  purchase: {
    flex: 1,
  },
  purchaseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.sm,
    paddingBottom: theme.spacing.sm,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  purchaseNumber: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    marginRight: theme.spacing.sm,
  },
  purchaseNumberText: {
    color: theme.colors.onPrimary,
  },
  purchaseDate: {
    flex: 1,
  },
  purchaseDetails: {
    gap: theme.spacing.xs,
  },
  // Quantity (left) and price (right) share a single line; wraps if the card is
  // too narrow to fit both groups.
  purchaseSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    rowGap: theme.spacing.xs,
    columnGap: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  purchaseInlineGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  purchaseDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.xs,
  },
  purchasePriceCell: {
    alignItems: 'flex-end',
  },
  purchaseDetailLabel: {
    marginLeft: theme.spacing.xs,
    marginRight: theme.spacing.xs,
  },
  purchaseDetailValue: {
    flex: 1,
  },
}));
