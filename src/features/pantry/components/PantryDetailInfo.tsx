import React from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { InfoRow } from '#components/atoms/InfoRow';
import { Icon } from '#components/atoms/Icon';
import {
  formatQuantityForDisplay,
  formatQuantityWithUnit,
} from '#utils/formatQuantity';
import { formatMonthDayYear } from '#utils/formatters/date';
import { isSameQuantity } from '#domain/quantityText';
import { purchaseDay } from '#domain/dateKey';
import { isKeptFrozen } from '#entities/pantryItem/domain/pantryItem';
import { stockLevels } from '#entities/pantryItem/domain/editedAmount';
import type { PantryItemDetail } from '#entities/pantryItem/domain/pantryItemDetail';
import { useMoney } from '#hooks/settings/useMoney';
import {
  formatCondition,
  formatAcquisitionMethod,
  formatCostOrNull,
  formatDate,
} from '#features/pantry/hooks/usePantryItemTransformation';
import { Text } from '#components/atoms/Text';
import type { BatchPricingSummary } from '#features/pantry/utils/summarizeBatchPricing';
import { expiryAlert, readExpiry } from '#domain/expiry';
import { useToday } from '#hooks/app/useToday';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';

interface PantryDetailInfoProps {
  item: Pick<
    PantryItemDetail,
    | 'condition'
    | 'expiresOn'
    | 'expiryKind'
    | 'storageState'
    | 'storageLocationType'
    | 'itemStorageState'
    | 'wasPastDateWhenFrozen'
    | 'acquisitionMethod'
    | 'costPerUnit'
    | 'totalCost'
    | 'purchase'
    | 'quantity'
    | 'heldQuantity'
    | 'storageLocationName'
    | 'storeName'
    | 'minQuantity'
    | 'restockQuantity'
    | 'unit'
    | 'displayUnit'
    | 'lastUsedAt'
    | 'storageNotes'
    | 'tags'
  >;
  /** The day it was added, or added again after it had run out. */
  stockedAt: string | null;
  brandName: string | null;
  packageSizeText: string | null;
  /** The size of the one package held, where new ones come in another. */
  heldPackageSizeText?: string | null;
  packageBreakdownText: string | null;
  shelfLifeDays: number | null | undefined;
  shelfLifeOpenedDays: number | null | undefined;
  /**
   * What the batches say about the item's money fields — which rows to label as
   * a blend, and when the rate is too diluted to show. {@link summarizeBatchPricing}
   */
  pricing?: BatchPricingSummary;
}

export const PantryDetailInfo: React.FC<PantryDetailInfoProps> = ({
  item,
  stockedAt,
  brandName,
  packageSizeText,
  heldPackageSizeText,
  packageBreakdownText,
  shelfLifeDays,
  shelfLifeOpenedDays,
  pricing,
}) => {
  const { t } = useTranslation('pantry');
  const money = useMoney();
  const showsCost = useBudgetAndPricesEnabled();
  const expiry = readExpiry(item.expiresOn, item.expiryKind, useToday());
  const levels = stockLevels(item);
  // The server marks a stack by its date alone, and frozen food past it is only
  // past its best. A mark its date does not explain is a person's, and shows.
  const isOnlyPastBest =
    item.condition === 'EXPIRED' &&
    isKeptFrozen(item) &&
    expiryAlert(expiry) === 'danger';
  const conditionLabel = isOnlyPastBest
    ? null
    : formatCondition(item.condition, t);
  const acquisitionLabel = formatAcquisitionMethod(item.acquisitionMethod, t);
  const isCriticalCondition =
    item.condition === 'SPOILED' || item.condition === 'EXPIRED';
  const conditionTone = isCriticalCondition ? 'danger' : 'warning';

  // The server derives both from the active batches; `costPerUnit` is a rate of
  // `totalCost`, the authoritative value, so it is never multiplied back. Null
  // means no priced stock, and the row is omitted.
  const isAveraged = pricing?.isAveraged ?? false;
  // Unpriced stock dilutes the rate below any price actually paid; the value is
  // still honest about the part it knows.
  const costPerUnit = pricing?.isRateDiluted ? null : item.costPerUnit;
  // `item.purchase` is the FIRST acquisition; a restock's is on its own batch.
  const fromBatch = pricing?.lastPurchase ?? null;
  const purchasedAt = fromBatch?.date ?? item.purchase?.purchasedAt;
  const purchaseTotal = fromBatch
    ? fromBatch.totalPrice
    : item.purchase?.totalPrice;
  // Each amount is in its own currency; one the server cannot denominate (the
  // batches disagree) is null, and its row is omitted.
  const costPerUnitText = showsCost
    ? formatCostOrNull(costPerUnit, money)
    : null;
  const stockValueText = showsCost
    ? formatCostOrNull(item.totalCost, money)
    : null;
  const purchaseTotalText =
    showsCost && purchaseTotal != null && purchaseTotal.amount > 0
      ? formatCostOrNull(purchaseTotal, money)
      : null;

  return (
    <>
      {/* Packages Row: a partly used package still counts as one */}
      {!isSameQuantity(item.quantity, item.heldQuantity) && (
        <InfoRow
          label={t('pantryItemDetail.packages')}
          value={formatQuantityForDisplay(item.quantity)}
          icon="cube-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {!!heldPackageSizeText && (
        <InfoRow
          label={t('packageSize.heldTitle')}
          value={heldPackageSizeText}
          icon="scale-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Package Size Row: its pieces, its weight or both */}
      {!!packageSizeText && (
        <InfoRow
          label={t('packageSize.defaultTitle')}
          value={packageSizeText}
          icon="scale-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Package Details Row */}
      {!!packageBreakdownText && (
        <InfoRow
          label={t('labels.package')}
          value={packageBreakdownText}
          icon="layers-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Shelf Life Row */}
      {(shelfLifeDays != null || shelfLifeOpenedDays != null) && (
        <InfoRow
          label={t('pantryItemDetail.fields.shelfLife')}
          value={
            shelfLifeOpenedDays != null && shelfLifeDays != null
              ? t('pantryItemDetail.shelfLifeBoth', {
                  days: shelfLifeDays,
                  openedDays: shelfLifeOpenedDays,
                })
              : shelfLifeDays != null
              ? t('labels.durationDays', { count: shelfLifeDays })
              : t('pantryItemDetail.shelfLifeOpened', {
                  days: shelfLifeOpenedDays,
                })
          }
          icon="timer-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Brand Row */}
      {!!brandName && (
        <InfoRow
          label={t('labels.brand')}
          value={brandName}
          icon="pricetag-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Storage Location */}
      {!!item.storageLocationName && (
        <InfoRow
          label={t('labels.storage')}
          value={item.storageLocationName}
          icon="cube-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Store Row */}
      {!!item.storeName && (
        <InfoRow
          label={t('labels.store')}
          value={item.storeName}
          icon="storefront-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Condition Row - only show if not GOOD */}
      {!!conditionLabel && (
        <InfoRow
          label={t('labels.condition')}
          value={conditionLabel}
          icon="fitness-outline"
          iconTone={conditionTone}
          valueTone={conditionTone}
          showColon={false}
          labelTone="secondary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Acquired Via Row */}
      {!!acquisitionLabel && (
        <InfoRow
          label={t('pantryItemDetail.fields.acquired')}
          value={acquisitionLabel}
          icon="bag-handle-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Cost Per Unit Row */}
      {!!costPerUnitText && (
        <InfoRow
          label={t(
            isAveraged
              ? 'labels.avgCostPerUnit'
              : 'pantryItemDetail.fields.costPerUnit',
          )}
          value={costPerUnitText}
          icon="cash-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Total Cost Row */}
      {!!stockValueText && (
        <InfoRow
          label={t('labels.stockValue')}
          value={stockValueText}
          icon="wallet-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Min Stock Row */}
      {levels.minQuantity !== null && levels.minQuantity > 0 && (
        <InfoRow
          label={t('labels.alertDownTo')}
          value={formatQuantityWithUnit(levels.minQuantity, levels.unit)}
          icon="alert-circle-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Restock At Row */}
      {levels.restockQuantity !== null && levels.restockQuantity > 0 && (
        <InfoRow
          label={t('labels.restockTo')}
          value={formatQuantityWithUnit(levels.restockQuantity, levels.unit)}
          icon="refresh-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Purchase Date Row */}
      {!!purchasedAt && (
        <InfoRow
          label={t(
            fromBatch
              ? 'pantryItemDetail.fields.lastPurchase'
              : 'labels.purchased',
          )}
          // The TOTAL, not the unit price the Cost/Unit row above already shows.
          value={`${formatMonthDayYear(purchaseDay(purchasedAt))}${
            purchaseTotalText ? ` · ${purchaseTotalText}` : ''
          }`}
          icon="receipt-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Usage Info Row */}
      {!!item.lastUsedAt && (
        <InfoRow
          label={t('pantryItemDetail.fields.lastUsed')}
          value={formatDate(item.lastUsedAt)}
          icon="time-outline"
          showColon={false}
          labelTone="secondary"
          valueTone="primary"
          containerStyle={styles.rowContainer}
        />
      )}
      {/* Notes Section */}
      {!!item.storageNotes && (
        <View style={styles.notesSection}>
          <View style={styles.notesHeader}>
            <Icon name="document-text-outline" size="xs" tone="textSecondary" />
            <Text role="label" tone="secondary" style={styles.notesLabel}>
              {t('labels.notes')}
            </Text>
          </View>
          <Text role="body" style={styles.notesText}>
            {item.storageNotes}
          </Text>
        </View>
      )}
      {/* Tags Section */}
      {item.tags.length > 0 && (
        <View style={styles.tagsSection}>
          <Text role="caption" tone="secondary" style={styles.tagsLabel}>
            {t('labels.tags')}
          </Text>
          <View style={styles.tagsContainer}>
            {item.tags.map(tag => (
              <View key={tag} style={styles.tagChip}>
                <Text role="label" tone="accent">
                  {tag}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
      {/* Added Info */}
      <InfoRow
        label={t('pantryItemDetail.fields.added')}
        value={formatDate(stockedAt)}
        icon="calendar-outline"
        showColon={false}
        labelTone="secondary"
        valueTone="primary"
        containerStyle={styles.rowContainer}
      />
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  rowContainer: {
    paddingVertical: theme.spacing.md,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.divider,
  },
  notesSection: {
    marginTop: theme.spacing.md,
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surfaceVariant,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  notesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.xs,
  },
  notesLabel: {
    marginLeft: theme.spacing.xs,
  },
  notesText: {
    lineHeight: 22,
  },
  tagsSection: {
    paddingVertical: theme.spacing.md,
  },
  tagsLabel: {
    marginBottom: theme.spacing.sm,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.xs,
  },
  tagChip: {
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    backgroundColor: theme.colors.primaryLight,
    borderRadius: theme.radii.full,
  },
}));
