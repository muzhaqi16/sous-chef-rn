import { useStackFragment } from './useStackFragment';
import React from 'react';
import { IconButton, iconTargetSlack } from '#components/atoms/IconButton';
import { useMoney } from '#domain/money';
import { useTranslation } from '#i18n';
import { expiryAlert, expiryLabel, readExpiry } from '#domain/expiry';
import { View } from 'react-native';
import { useFragment } from '@apollo/client/react';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { BatchStatus, UnitType } from '#graphql/generated/schemaTypes';
import {
  PantryItemBatchFragmentDoc,
  type PantryItemBatchFragment,
} from '#entities/pantryItem/batches.generated';
import {
  formatQuantityForDisplay,
  formatQuantityWithUnit,
} from '#utils/formatQuantity';
import { shownStock } from '#entities/pantryItem/stockDisplay';
import { currentReading, formatReading } from '#domain/measure';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { BatchListItem_PantryItemFragmentDoc } from './BatchListItem.generated';
import { Text } from '#components/atoms/Text';
import { Badge } from '#components/atoms/Badge';
import { formatMonthDay } from '#utils/formatters/date';
import { useToday } from '#hooks/app/useToday';
import { pantryTestIDs } from '../testIDs';

interface BatchListItemProps {
  batch: PantryItemBatchFragment;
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
  const { t } = useTranslation();
  const today = useToday();
  const money = useMoney();
  const readingSystem = useReadingSystem();
  const showsCost = useBudgetAndPricesEnabled();
  // Per-entity cache subscription: re-renders only when this batch's
  // PantryItemBatchFragment fields change (e.g., status, isOpened, quantity
  // updated by openBatch / wasteBatch mutations). Falls back to the source
  // prop on cache miss so the list cell never blanks out.
  const fragmentResult = useFragment({
    fragment: PantryItemBatchFragmentDoc,
    fragmentName: 'PantryItemBatchFragment',
    from: batchSource,
  });
  const batch = fragmentResult.complete ? fragmentResult.data : batchSource;
  // A batch reads as its stack does: "1 doz" when that is whole or a common
  // fraction of the dozen the stack is shown in, else its own unit.
  const stack = useStackFragment({
    fragment: BatchListItem_PantryItemFragmentDoc,
    fragmentName: 'BatchListItem_pantryItem',
    id: batch.pantryItemId,
  });
  const shown = stack.complete
    ? shownStock(batch.quantity, stack.data.unit, stack.data.displayUnit)
    : null;
  const netWeightUnit = stack.complete ? stack.data.netWeightUnit : null;
  const holdsContents =
    batch.netWeight != null ||
    (stack.complete && stack.data.unit.type === UnitType.Count);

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

  const expiry = readExpiry(batch.expiresOn, batch.expiryKind, today);
  const isActive = batch.status === BatchStatus.Active;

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
          {batch.status === BatchStatus.Wasted && (
            <Badge variant="danger">{t('pantryItemDetail.batch.wasted')}</Badge>
          )}
          {batch.status === BatchStatus.Depleted && (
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
              {expiryLabel(expiry, t)}
            </Text>
            {!!batch.expiresAtIsManual && (
              <Icon name="lock-closed-outline" size="2xs" tone="textTertiary" />
            )}
          </View>
        ) : null}

        {batch.store?.name ? (
          <Text role="caption" tone="tertiary" style={styles.metaText}>
            {batch.store.name}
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
              batch.status === BatchStatus.Wasted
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
          {!batch.isOpened && !!onOpen && (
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
// comparator is redundant — and custom comparators are explicitly banned per
// CLAUDE.md / project memory.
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
