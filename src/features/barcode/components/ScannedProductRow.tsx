import React, { useEffect } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { IconButton } from '#components/atoms/IconButton';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { ListItem } from '#components/molecules/ListItem';
import { householdAlertSummary } from '#domain/dietary';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { ListedProduct } from '#features/pantry/domain/scanList';
import { useListedProduct } from '#features/barcode/hooks/useListedProduct';
import { useProductDietaryAlerts } from '#features/barcode/hooks/useProductDietaryAlerts';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { HouseholdAlertBadge } from '#features/profile/ui/HouseholdAlertBadge';
import { useFiguresWrap } from '#hooks/ui/useTextEnlarged';
import { useTranslation } from '#i18n';
import { useIsApiUnavailable } from '#store/useAppStore';
import { rowType } from '#theme/foundations/type';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { PackageCount } from './PackageCount';
import { useScannedRowCopy } from '#features/barcode/hooks/useScannedRowCopy';

interface ScannedProductRowProps {
  row: ListedProduct;
  pantryId: string | undefined;
  /** Where the whole list goes; null puts each where it is usually kept. */
  listState: StorageState | null;
  /** Its lookup got no answer. */
  hasFailed: boolean;
  onLookUpAgain: () => void;
  onOpen: () => void;
  onCount: (count: number) => void;
  /** Handed the name the row shows, for the message that offers it back. */
  onTakeOut: (name: string) => void;
  /**
   * The last one read, under the camera: lit for a moment at each reading, and
   * told to a screen reader as it changes.
   */
  atCamera?: { isLit: boolean; isTold: boolean };
}

/**
 * A scanned product, as the camera and the confirmation show it: what it is and
 * how many packages, what adding them does to the pantry, and what the
 * household avoids in it. A row of a form being filled in, so its close shows.
 */
export const ScannedProductRow: React.FC<ScannedProductRowProps> = ({
  row,
  pantryId,
  listState,
  hasFailed,
  onLookUpAgain,
  onOpen,
  onCount,
  onTakeOut,
  atCamera,
}) => {
  const { t } = useTranslation('barcode');
  const offline = useIsApiUnavailable();
  // Large text leaves the name no room beside the count, which then goes under it.
  const isCountUnder = useFiguresWrap();
  const product = useListedProduct(row, pantryId);
  const { alerts } = useProductDietaryAlerts(product.item?.id ?? null);
  const { title, subtitle, note } = useScannedRowCopy(row, product, {
    listState,
    hasFailed,
  });
  const avoided = householdAlertSummary(alerts, t);
  // The confirmation's heading says it of every row under it.
  const details = !atCamera && product.needsName ? undefined : subtitle;
  const isComing =
    product.name === null && !product.needsName && !hasFailed && !offline;

  // A code of digits says nothing: with no name yet, why it has none is read.
  const spoken = isComing
    ? undefined
    : accessibilityLabelOf(
        t('scanList.nameAndCount', {
          name: product.name ?? subtitle,
          number: row.count,
        }),
        avoided,
      );
  // Android reads the live region below; iOS has none.
  const isAnnounced = !!atCamera?.isTold && Platform.OS === 'ios';
  useEffect(() => {
    if (isAnnounced && spoken)
      AccessibilityInfo.announceForAccessibility(spoken);
  }, [isAnnounced, spoken]);

  const count = (
    <PackageCount
      key={row.id}
      label={t('scanList.packagesOf', { name: title })}
      count={row.count}
      onCount={onCount}
      testID={barcodeTestIDs.scannedRowCount(row.id)}
    />
  );
  // Under the row only where there is something to say.
  const says = [
    row.refusal && (
      <Text key="refusal" role="error" tone="error">
        {row.refusal.reason}
      </Text>
    ),
    note && (
      <Text key="note" role="caption" tone="secondary">
        {note}
      </Text>
    ),
    hasFailed && !offline && (
      <TextLink
        key="again"
        label={t('labels.tryAgain')}
        onPress={onLookUpAgain}
      />
    ),
    isCountUnder && count,
  ].filter(Boolean);
  return (
    <RowCard
      highlighted={atCamera?.isLit}
      testID={barcodeTestIDs.scannedRow(row.id)}
    >
      {atCamera ? (
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={spoken}
          style={styles.told}
        />
      ) : null}
      <ListItem
        title={title}
        subtitle={
          alerts.length > 0 ? (
            <View style={styles.details}>
              <Text role={rowType.subtitle} tone="secondary">
                {details}
              </Text>
              <HouseholdAlertBadge alerts={alerts} />
            </View>
          ) : (
            details
          )
        }
        accessibilityLabel={accessibilityLabelOf(title, details, avoided)}
        leftElement={<RowThumbnail uri={product.item?.imageUrl} />}
        onPress={onOpen}
        accessibilityHint={t('labels.tapToEdit')}
        trailingActions={
          <>
            {isCountUnder ? null : count}
            <IconButton
              name="close"
              size="sm"
              tone="textSecondary"
              pulled="end"
              onPress={() => onTakeOut(title)}
              accessibilityLabel={t('scanList.takeOut', { name: title })}
              testID={barcodeTestIDs.scannedRowTakeOut(row.id)}
            />
          </>
        }
      />
      {says.length > 0 ? <View style={styles.foot}>{says}</View> : null}
    </RowCard>
  );
};

const styles = StyleSheet.create(theme => ({
  // Read, not seen: the row under it says the same.
  told: {
    position: 'absolute',
    width: 1,
    height: 1,
  },
  // The size and the mark, on one line where they fit.
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: theme.spacing.sm,
    rowGap: theme.layout.rowTextGap,
  },
  foot: {
    gap: theme.spacing.xs,
    paddingHorizontal: theme.layout.rowInsetHorizontal,
    paddingBottom: theme.layout.rowInset,
  },
}));
