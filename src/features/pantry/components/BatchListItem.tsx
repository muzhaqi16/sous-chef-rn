import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslateFn } from '#i18n';
import { Icon } from '#components/atoms/Icon';
import { iconTargetSlack } from '#components/atoms/IconButton';
import { Text } from '#components/atoms/Text';
import { ActionMenu, type MenuItem } from '#components/molecules/ActionMenu';
import { purchaseDay } from '#domain/dateKey';
import { expiryAlert, packageExpiryLabel, readExpiry } from '#domain/expiry';
import { narrowedTo, takesASize } from '#entities/pantryItem/domain/packages';
import {
  isKeptFrozen,
  type PantryItem,
  type PantryItemBatch,
} from '#entities/pantryItem/domain/pantryItem';
import { asPackagesOrPieces } from '#entities/pantryItem/domain/stackAmount';
import {
  leftAsRead,
  shownStock,
} from '#entities/pantryItem/domain/stockDisplay';
import {
  usePantryItem,
  usePantryItemBatch,
} from '#entities/pantryItem/pantryItemData';
import { formatDate } from '#features/pantry/hooks/usePantryItemTransformation';
import { useToday } from '#hooks/app/useToday';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useMoney } from '#hooks/settings/useMoney';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import {
  formatQuantityForDisplay,
  formatQuantityWithUnit,
} from '#utils/formatQuantity';
import { formatMonthDayYear } from '#utils/formatters/date';
import { pantryTestIDs } from '../testIDs';
import { packageSizeText } from '../utils/packageSizeText';
import { openedLabel } from '#features/pantry/utils/openedLabel';

interface BatchListItemProps {
  batch: PantryItemBatch;
  /** A use taken from this part alone, not the stack's usual order. */
  onUse?: (batchId: string) => void;
  onOpen?: (batchId: string) => void;
  onWaste?: (batchId: string) => void;
  /** Offered where a package can hold something: a weighed or counted stack. */
  onCorrectSize?: (batchId: string) => void;
}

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
  t: TranslateFn<'pantry'>,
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

/** Part of a stack that came at one time: what is left of it, and its own jobs. */
export const BatchListItem: React.FC<BatchListItemProps> = ({
  batch: batchSource,
  onUse,
  onOpen,
  onWaste,
  onCorrectSize,
}) => {
  const { t } = useTranslation('pantry');
  const today = useToday();
  const money = useMoney();
  const readingSystem = useReadingSystem();
  const showsCost = useBudgetAndPricesEnabled();
  // The part as the device holds it, so an open or a waste re-renders this
  // cell alone; the prop stands in until the device holds it whole.
  const batch = usePantryItemBatch(batchSource.id) ?? batchSource;
  const stack = usePantryItem(batch.pantryItemId);

  const isActive = batch.status === 'ACTIVE';
  const heading = isActive ? amountOf(batch, stack) : endOf(batch, t);

  const expiry = readExpiry(
    batch.expiresOn,
    batch.expiryKind,
    today,
    !!stack &&
      isKeptFrozen({
        ...stack,
        wasPastDateWhenFrozen: batch.wasPastDateWhenFrozen,
      }),
  );
  const opened = openedLabel(batch, t);

  const size =
    stack &&
    packageSizeText(
      {
        ...narrowedTo(stack, batch),
        netWeight: batch.netWeight,
        packageSize: batch.packageSize,
      },
      readingSystem,
    );

  // What is left of one in use; one that is gone keeps what was paid for it.
  const cost = isActive ? batch.totalCost : batch.totalPrice;
  const cameFrom = [
    batch.purchasedOn
      ? t('pantryItemDetail.batch.boughtOn', {
          date: formatMonthDayYear(purchaseDay(batch.purchasedOn)),
        })
      : t('pantryItemDetail.batch.addedOn', {
          date: formatDate(batch.createdAt),
        }),
    // Found stock has its stack's worth, which nobody paid.
    showsCost && !!batch.purchasedOn && cost && money(cost),
    batch.store?.name,
  ].filter(Boolean);

  const choices: MenuItem[] = [
    ...(onUse
      ? [
          {
            label: t('pantryItemDetail.batch.useThis'),
            icon: 'restaurant-outline',
            onPress: () => onUse(batch.id),
            testID: pantryTestIDs.batchUse(batch.id),
          } satisfies MenuItem,
        ]
      : []),
    // Part used with no day known, it may still be marked opened.
    ...(onOpen && !batch.openedAt
      ? [
          {
            label: t('pantryItemDetail.openedToday'),
            icon: 'calendar-outline',
            onPress: () => onOpen(batch.id),
          } satisfies MenuItem,
        ]
      : []),
    ...(onCorrectSize && takesASize(batch, stack?.unit?.type)
      ? [
          {
            label: t('correctWeight.title'),
            icon: 'scale-outline',
            onPress: () => onCorrectSize(batch.id),
          } satisfies MenuItem,
        ]
      : []),
    ...(onWaste
      ? [
          {
            label: t('pantryItemDetail.batch.throwOutThis'),
            icon: 'trash-outline',
            destructive: true,
            onPress: () => onWaste(batch.id),
          } satisfies MenuItem,
        ]
      : []),
  ];

  return (
    <View style={styles.row}>
      <View style={styles.what}>
        <Text role="bodyStrong">{heading}</Text>
        {expiry || opened ? (
          <Text role="caption" tone="secondary">
            {expiry ? (
              <Text role="caption" tone={expiryAlert(expiry) ?? 'secondary'}>
                {packageExpiryLabel(expiry, t)}
              </Text>
            ) : null}
            {expiry && opened ? ' · ' : null}
            {opened}
          </Text>
        ) : null}
        <Text role="caption" tone="secondary">
          {cameFrom.join(' · ')}
        </Text>
        {size ? (
          <Text role="caption" tone="secondary">
            {t('pantryItemDetail.batch.packageSize', { size })}
          </Text>
        ) : null}
        {batch.notes ? (
          <Text role="caption" tone="secondary" numberOfLines={1}>
            {batch.notes}
          </Text>
        ) : null}
      </View>
      {isActive && choices.length > 0 ? (
        <ActionMenu
          items={choices}
          accessibilityLabel={accessibilityLabelOf(
            t('labels.moreOptions'),
            heading,
          )}
          style={styles.more}
          testID={pantryTestIDs.batchMenu(batch.id)}
        >
          <Icon name="ellipsis-vertical" size="sm" tone="textSecondary" />
        </ActionMenu>
      ) : null}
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
  // The whole target, pulled by its slack so the glyph sits on the row's edge.
  more: {
    width: theme.sizes.touchTarget.min,
    height: theme.sizes.touchTarget.min,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: -iconTargetSlack(theme, 'sm'),
    marginEnd: -iconTargetSlack(theme, 'sm'),
  },
}));
