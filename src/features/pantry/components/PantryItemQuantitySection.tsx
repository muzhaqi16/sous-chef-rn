import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslateFn } from '#i18n';
import { DetailTitleRow } from '#components/atoms/DetailTitleRow';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { DetailSection } from '#components/molecules/DetailSection';
import {
  expiryAlert,
  expiryWhen,
  freezeMove,
  frozenDuration,
  isDueCheck,
  readExpiry,
  isStillGoodDue,
  type ExpiryReading,
} from '#domain/expiry';
import {
  formatDaysInPantry,
  formatStorageState,
} from '#features/pantry/hooks/usePantryItemTransformation';
import { isKeptFrozen } from '#entities/pantryItem/domain/pantryItem';
import type { PantryItemDetail } from '#entities/pantryItem/domain/pantryItemDetail';
import { daysInPantry } from '#features/pantry/domain/timeInPantry';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useToday } from '#hooks/app/useToday';

/**
 * The summary's expiry, on one line like its neighbours: the header names the
 * state, so the value is only when.
 */
function expiryColumnOf(
  expiry: ExpiryReading | null,
  t: TranslateFn<'pantry'>,
): { header: string; value: string } {
  if (!expiry) {
    return {
      header: t('pantryItemDetail.expiring'),
      value: t('pantryItemDetail.noExpiry'),
    };
  }
  const header = expiry.frozen
    ? t(expiry.days < 0 ? 'labels.pastBest' : 'labels.bestQuality')
    : isDueCheck(expiry)
    ? t('labels.expiryDueCheck')
    : expiry.state === 'passed'
    ? t('labels.expired')
    : t('pantryItemDetail.expiring');
  return { header, value: expiryWhen(expiry, t) };
}

interface PantryItemQuantitySectionProps {
  item: Pick<
    PantryItemDetail,
    | 'name'
    | 'storageState'
    | 'storageLocationType'
    | 'itemStorageState'
    | 'expiresOn'
    | 'expiryKind'
    | 'ifFrozenExpiresOn'
    | 'ifFrozenExpiryKind'
    | 'wasPastDateWhenFrozen'
    | 'stillGoodStepDays'
    | 'stillGoodKind'
    | 'heldQuantity'
    | 'catalogItem'
  >;
  /** The day it was added, or added again after it had run out. */
  stockedAt: string | null;
  quantityText: string | null;
  /** How opened the one part it is in is; null for several, which each say. */
  opened: string | null;
  /** What can be done to the stock, under its amount. */
  jobs: React.ReactNode;
  /** Moves the stack to the freezer; absent for someone who may not edit it. */
  onFreeze?: () => void;
  /** Asks whether the stack is still good; absent as `onFreeze` is. */
  onStillGood?: () => void;
}

/** The item's name and amount, its jobs, where it is kept, and how long it has left. */
export const PantryItemQuantitySection: React.FC<
  PantryItemQuantitySectionProps
> = ({
  item,
  stockedAt,
  quantityText,
  opened,
  jobs,
  onFreeze,
  onStillGood,
}) => {
  const { t } = useTranslation('pantry');
  const today = useToday();
  const reading = readExpiry(
    item.expiresOn,
    item.expiryKind,
    today,
    isKeptFrozen(item),
  );
  const expiry = expiryColumnOf(reading, t);
  const freeze = freezeMove(item, today);
  const storageState = formatStorageState(item.storageState, t);
  const { categoryName } = item.catalogItem;

  return (
    <View style={styles.summary}>
      <View style={styles.heading}>
        <DetailTitleRow
          title={item.name}
          numberOfLines={2}
          trailing={
            <Text
              role="heading"
              style={styles.quantityBadge}
              testID={pantryTestIDs.detailAmount}
            >
              {quantityText}
            </Text>
          }
        />

        {(!!categoryName || !!storageState) && (
          <View style={styles.categoryBadge}>
            <Icon name="restaurant-outline" size="xs" tone="primary" />
            <Text role="label" style={styles.categoryText}>
              {categoryName ?? t('labels.item')}
              {storageState
                ? t('pantryItemDetail.inLocation', { location: storageState })
                : ''}
            </Text>
          </View>
        )}
        {opened ? (
          <Text role="caption" tone="secondary">
            {opened}
          </Text>
        ) : null}
      </View>

      {jobs}

      <DetailSection>
        <View style={styles.columns}>
          <View style={styles.column}>
            <Text role="caption" style={styles.columnLabel}>
              {t('pantryItemDetail.inThePantry')}
            </Text>
            <Text role="label" style={styles.columnValue}>
              {formatDaysInPantry(daysInPantry(stockedAt, today), t)}
            </Text>
          </View>
          <View style={styles.column}>
            <Text role="caption" style={styles.columnLabel}>
              {expiry.header}
            </Text>
            <Text
              role="label"
              tone={expiryAlert(reading) ?? 'primary'}
              align="center"
            >
              {expiry.value}
            </Text>
          </View>
        </View>
      </DetailSection>
      {isStillGoodDue(item, today) && item.heldQuantity > 0 && onStillGood ? (
        <Button
          title={t('pantryScreen.stockCheckStillGood')}
          icon="checkmark-done-outline"
          variant="outline"
          onPress={onStillGood}
          testID={pantryTestIDs.itemStillGoodButton}
        />
      ) : null}
      {freeze && onFreeze ? (
        <Button
          title={t('freeze.suggestion', {
            duration: frozenDuration(freeze, today, t),
          })}
          icon="snow-outline"
          variant="outline"
          onPress={onFreeze}
          testID={pantryTestIDs.itemFreezeButton}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  summary: {
    gap: theme.layout.stackGap,
  },
  heading: {
    gap: theme.spacing.sm,
  },
  quantityBadge: {
    color: theme.colors.textSecondary,
  },
  categoryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  categoryText: {
    flexShrink: 1,
    color: theme.colors.primaryText,
  },
  columns: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  column: {
    alignItems: 'center',
    flex: 1,
  },
  columnLabel: {
    color: theme.colors.textSecondary,
    marginBottom: theme.spacing.xs,
    textAlign: 'center',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  columnValue: {
    color: theme.colors.textPrimary,
    textAlign: 'center',
  },
}));
