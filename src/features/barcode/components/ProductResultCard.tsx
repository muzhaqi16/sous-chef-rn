import React from 'react';
import { View } from 'react-native';
import { useMoney } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { CachedImage } from '#components/atoms/CachedImage';
import { IconButton } from '#components/atoms/IconButton';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import {
  formatQuantityWithUnit,
  type QuantityDisplayOptions,
  formatReading,
} from '#utils/formatQuantity';
import {
  readingOf,
  type MeasureShape,
  type ReadingSystem,
} from '#domain/measure';
import { Card } from '#components/atoms/Card';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { PhotoCredit } from '#features/catalog/ui/PhotoCredit';
import type { PhotoCreditValue } from '#domain/attribution';
import type { NetWeightKind } from '#domain/items/createItemMapping';
import type { BrandListing } from '#features/barcode/hooks/useProductBrandListings';

interface Item {
  id: string;
  name: string;
  brandName?: string;
  netWeight?: number;
  netWeightKind?: NetWeightKind;
  displayUnit?: {
    name?: string;
    symbol?: string;
  };
  /** A PACKAGE figure read in each unit system, which the card shows instead. */
  packageSize?: MeasureShape;
  price?: number;
  upc: string;
  image?: { url: string; credit?: PhotoCreditValue };
}

// The photo's side: big enough to tell the product, small enough to keep the
// add in view.
const THUMBNAIL_SIZE = 96;

// A pack size reads as a label prints it: 1.5 lb, never 1 1/2 lb.
const AS_DECIMAL: QuantityDisplayOptions = { notation: 'decimal' };

interface ItemCardProps {
  item: Item;
  /** The unit system the pack size reads in. */
  readingSystem: ReadingSystem;
  format?: string;
  onEditItem?: () => void;
  onCreateVariant?: () => void;
  /** "Suggest Edit" for a public catalog item, "Edit" when this user can write
   *  through. Falls back to the suggestion wording — the safe assumption. */
  editActionLabel?: string;
  /**
   * The user's lists the brand is on, and the way to put it on one, drawn at
   * the brand. Absent when the scan names no brand of its own.
   */
  brandLists?: {
    listings: readonly BrandListing[];
    onAddToList: () => void;
  };
  /** The mark of what the household avoids in it, beside its size. */
  alerts?: React.ReactNode;
}

export const ProductResultCard: React.FC<ItemCardProps> = ({
  item,
  readingSystem,
  format,
  onEditItem,
  onCreateVariant,
  editActionLabel,
  brandLists,
  alerts,
}) => {
  const { t } = useTranslation('barcode');
  const money = useMoney();
  const showActions = !!onEditItem || !!onCreateVariant;
  const { image, packageSize } = item;
  const amount = packageSize
    ? formatReading(readingOf(packageSize, readingSystem))
    : item.netWeight == null
    ? null
    : formatQuantityWithUnit(item.netWeight, item.displayUnit, AS_DECIMAL);
  // Only a PACKAGE figure is the pack's size; the others say what they measure.
  const netWeightLine =
    amount === null
      ? null
      : item.netWeightKind === 'SERVING'
      ? t('barcode.servingAmount', { amount })
      : item.netWeightKind === 'REFERENCE'
      ? t('barcode.referenceAmount', { amount })
      : amount;

  return (
    <Card padding="none" style={styles.itemCard}>
      <View style={styles.header}>
        {image ? (
          <CachedImage
            uri={image.url}
            style={styles.thumbnail}
            displaySize={THUMBNAIL_SIZE}
          />
        ) : null}
        <View style={styles.headerText}>
          <Text role="title">{item.name}</Text>
          {!!item.brandName && (
            <View style={styles.brandRow}>
              <Text role="body" tone="secondary" style={styles.brandName}>
                {item.brandName}
              </Text>
              {brandLists ? (
                <IconButton
                  name={
                    brandLists.listings.length > 0
                      ? 'bookmark'
                      : 'bookmark-outline'
                  }
                  size="sm"
                  tone="primary"
                  pulled
                  onPress={brandLists.onAddToList}
                  accessibilityLabel={t('barcode.brandLists.addToList', {
                    brand: item.brandName,
                  })}
                  testID={barcodeTestIDs.addBrandToList}
                />
              ) : null}
            </View>
          )}
          {/* A list is the user's record, never a fact about the product: an
              unlisted brand shows no "not listed" line. */}
          {brandLists && brandLists.listings.length > 0 ? (
            <View
              style={styles.brandListings}
              testID={barcodeTestIDs.brandListings}
            >
              {brandLists.listings.map(listing => (
                <View key={listing.key}>
                  <Text role="caption" tone="accent">
                    {t('barcode.brandLists.onList', { list: listing.listName })}
                  </Text>
                  {!!listing.viaParent && (
                    <Text role="caption" tone="secondary">
                      {t('barcode.brandLists.viaParent', {
                        parent: listing.viaParent,
                      })}
                    </Text>
                  )}
                  {!!listing.reason && (
                    <Text role="caption" tone="secondary">
                      {listing.reason}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.size}>
            {netWeightLine !== null && (
              <Text role="body" tone="secondary">
                {netWeightLine}
              </Text>
            )}
            {alerts}
          </View>
          {item.price != null && (
            <Text role="subheading" tone="success">
              {money(item.price)}
            </Text>
          )}
        </View>
      </View>
      {image?.credit ? <PhotoCredit credit={image.credit} /> : null}

      <View style={styles.itemDetails}>
        <Text role="caption" tone="secondary" style={styles.itemBarcode}>
          {t('barcode.barcodeValue', { barcode: item.upc })}
        </Text>
        {format ? (
          <Text role="caption" tone="tertiary" style={styles.itemFormat}>
            {format}
          </Text>
        ) : null}
      </View>

      {showActions ? (
        <View style={styles.actionsRow}>
          {!!onEditItem && (
            <TextLink
              label={editActionLabel ?? t('labels.suggestEdit')}
              onPress={onEditItem}
              testID={barcodeTestIDs.productEditAction}
            />
          )}
          {!!onEditItem && !!onCreateVariant && (
            <Text role="body" tone="tertiary" style={styles.actionSeparator}>
              ·
            </Text>
          )}
          {!!onCreateVariant && (
            <TextLink
              label={t('barcode.newVersion')}
              onPress={onCreateVariant}
            />
          )}
        </View>
      ) : null}
    </Card>
  );
};
const styles = StyleSheet.create(theme => ({
  itemCard: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.md,
  },
  thumbnail: {
    width: THUMBNAIL_SIZE,
    height: THUMBNAIL_SIZE,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  headerText: {
    flex: 1,
    gap: theme.spacing.xs,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  brandName: {
    flexShrink: 1,
  },
  brandListings: {
    gap: theme.spacing.xs,
  },
  size: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: theme.spacing.sm,
  },
  // One line: the barcode, its format trailing quietly at the far end.
  itemDetails: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: theme.spacing.sm,
  },
  itemBarcode: {
    fontFamily: 'monospace',
  },
  itemFormat: {
    textTransform: 'uppercase',
    marginLeft: 'auto',
  },
  // 16 either side of the rule, measured to the text: the card's own gap adds
  // 8 above, and a link's 44pt box carries 12 above its text.
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: theme.spacing.sm,
    paddingTop: theme.spacing.xs,
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.borderLight,
  },
  actionSeparator: {
    marginHorizontal: theme.spacing.xs,
  },
}));
