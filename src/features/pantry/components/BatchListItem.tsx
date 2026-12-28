import React from 'react';
import { IconButton, iconTargetSlack } from '#components/atoms/IconButton';
import { useMoney } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { expiryAlert, packageExpiryLabel, readExpiry } from '#domain/expiry';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import {
  isKeptFrozen,
  type PantryItemBatch,
} from '#entities/pantryItem/domain/pantryItem';
import {
  usePantryItem,
  usePantryItemBatch,
} from '#entities/pantryItem/pantryItemData';
import {
  formatQuantityForDisplay,
  formatQuantityWithUnit,
  formatReading,
} from '#utils/formatQuantity';
import { shownStock } from '#entities/pantryItem/domain/stockDisplay';
import { currentReading } from '#domain/measure';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { Text } from '#components/atoms/Text';
import { Badge } from '#components/atoms/Badge';
import { formatMonthDay } from '#utils/formatters/date';
import { useToday } from '#hooks/app/useToday';
import { pantryTestIDs } from '../testIDs';

interface BatchListItemProps {
  batch: PantryItemBatch;
  /** A use taken from this batch alone, not the stack's usual order. */
  onUse?: (batchId: string) => void;
  onOpen?: (batchId: string) => void;
  onWaste?: (batchId: string) => void;
  /** Offered where a package can hold something: a weighed or counted stack. */
  onCorrectSize?: (batchId: string) => void;
}

/**
 * `undefined` as the locale makes Intl use the device's own, so the date reads
 * natively for the user. A hardcoded 'en-US' rendered "Mar 3" inside otherwise
 * translated UI, and put the month before the day for every locale that writes
 * it the other way round.
 */
const formatDate = (dateString: string | null | undefined) => {
  if (!dateString) return null;
  return formatMonthDay(new Date(dateString));
};

const BatchListItemComponent: React.FC<BatchListItemProps> = ({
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
  // The batch as the device holds it, so an open or a waste re-renders this
  // cell alone; the prop stands in until the device holds it whole.
  const batch = usePantryItemBatch(batchSource.id) ?? batchSource;
  // A batch reads as its stack does: "1 doz" when that is whole or a common
  // fraction of the dozen the stack is shown in, else its own unit.
  const stack = usePantryItem(batch.pantryItemId);
  const shown = stack?.unit
    ? shownStock(batch.quantity, stack.unit, stack.displayUnit)
    : null;
  const netWeightUnit = stack?.netWeightUnit ?? null;
  const holdsContents =
    batch.netWeight != null || stack?.unit?.type === 'COUNT';

  // In the user's unit system while the reading still describes the stored
  // size; after a local correction, as stored until the server answers.
  const sizeReading = currentReading(
    batch.packageSize,
    { value: batch.netWeight, unitId: netWeightUnit?.id },
    readingSystem,
  );
  const sizeText = sizeReading
    ? formatReading(sizeReading)
    : batch.netWeight != null && netWeightUnit
    ? formatQuantityWithUnit(batch.netWeight, netWeightUnit)
    : null;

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
  const isActive = batch.status === 'ACTIVE';

  return (
    <View style={styles.container}>
      <View style={styles.leftSection}>
        <View style={styles.titleRow}>
          <Text role="bodyStrong">
            {t('pantryItemDetail.batch.number', { number: batch.batchNumber })}
          </Text>
          {!!batch.isOpened && (
            <Badge variant="primary">
              {t('pantryItemDetail.batch.opened')}
            </Badge>
          )}
          {batch.status === 'WASTED' && (
            <Badge variant="danger">{t('pantryItemDetail.batch.wasted')}</Badge>
          )}
          {batch.status === 'DEPLETED' && (
            <Badge>{t('pantryItemDetail.batch.depleted')}</Badge>
          )}
        </View>

        <Text role="caption" style={styles.quantityText}>
          {shown
            ? formatQuantityWithUnit(shown.quantity, shown.unit)
            : formatQuantityForDisplay(batch.quantity)}
        </Text>

        {sizeText !== null && (
          <Text role="caption" tone="tertiary" style={styles.metaText}>
            {t('pantryItemDetail.batch.packageSize', { size: sizeText })}
          </Text>
        )}

        {expiry ? (
          <View style={styles.expiryRow}>
            <Text role="caption" tone={expiryAlert(expiry) ?? 'tertiary'}>
              {packageExpiryLabel(expiry, t)}
            </Text>
            {!!batch.isExpiryManual && (
              <Icon name="lock-closed-outline" size="2xs" tone="textTertiary" />
            )}
          </View>
        ) : null}

        {batch.storeName ? (
          <Text role="caption" tone="tertiary" style={styles.metaText}>
            {batch.storeName}
          </Text>
        ) : null}

        {showsCost && batch.costPerUnit != null ? (
          <Text role="caption" tone="tertiary" style={styles.metaText}>
            {t('pantryItemDetail.batch.costPerUnit', {
              cost: money(batch.costPerUnit),
            })}
          </Text>
        ) : null}

        {batch.depletedAt ? (
          <Text role="caption" tone="tertiary" style={styles.metaText}>
            {/* `depletedAt` is when the batch reached zero, whichever way —
                so the label follows the STATUS. */}
            {t(
              batch.status === 'WASTED'
                ? 'pantryItemDetail.batch.wastedOn'
                : 'pantryItemDetail.batch.depletedOn',
              { date: formatDate(batch.depletedAt) },
            )}
          </Text>
        ) : null}

        {batch.notes ? (
          <Text
            role="caption"
            tone="tertiary"
            style={styles.metaText}
            numberOfLines={1}
          >
            {batch.notes}
          </Text>
        ) : null}
      </View>
      {!!isActive && (
        <View style={styles.actions}>
          {onUse ? (
            <IconButton
              name="restaurant-outline"
              size="xsPlus"
              tone="primary"
              onPress={() => onUse(batch.id)}
              accessibilityLabel={t('a11y.useFromBatch')}
              testID={pantryTestIDs.batchUse(batch.id)}
            />
          ) : null}
          {batch.openedAt === null && !!onOpen && (
            <IconButton
              name="open-outline"
              size="xsPlus"
              tone="primary"
              onPress={() => onOpen(batch.id)}
              accessibilityLabel={t('a11y.openBatch')}
            />
          )}
          {onCorrectSize && holdsContents ? (
            <IconButton
              name="scale-outline"
              size="xsPlus"
              tone="primary"
              onPress={() => onCorrectSize(batch.id)}
              accessibilityLabel={t('correctWeight.title')}
            />
          ) : null}
          {!!onWaste && (
            <IconButton
              name="trash-outline"
              size="xsPlus"
              tone="error"
              onPress={() => onWaste(batch.id)}
              accessibilityLabel={t('a11y.wasteBatch')}
            />
          )}
        </View>
      )}
    </View>
  );
};

// React Compiler memoizes JSX at the parent call site (BatchSection renders
// BatchListItem via .map(), not FlashList), so React.memo + custom
// comparator is redundant (`.claude/rules/react.md`).
export const BatchListItem = BatchListItemComponent;

const styles = StyleSheet.create(theme => ({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: theme.spacing.md,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  leftSection: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // Wider than the meta gaps: the badge qualifies the title but is not part
    // of it, so the space has to read as a separation rather than a word break.
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.xs,
  },
  quantityText: {
    marginTop: theme.spacing.xs,
  },
  expiryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    marginTop: theme.spacing.xs,
  },
  metaText: {
    marginTop: theme.spacing.xs,
  },
  // Whole targets side by side, the run pulled by their slack at its ends: the
  // first glyph a gap from the text, the last on the row's edge.
  actions: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginVertical: -iconTargetSlack(theme, 'xsPlus'),
    marginStart: theme.spacing.md - iconTargetSlack(theme, 'xsPlus'),
    marginEnd: -iconTargetSlack(theme, 'xsPlus'),
    paddingTop: theme.spacing['2xs'],
  },
}));
