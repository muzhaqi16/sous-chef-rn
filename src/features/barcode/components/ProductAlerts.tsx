import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { RowCard } from '#components/atoms/RowCard';
import { RowGroup } from '#components/atoms/RowGroup';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import { ListItem } from '#components/molecules/ListItem';
import type { HouseholdAlert } from '#domain/dietary';
import type { DietaryAlternative } from '#features/barcode/hooks/useProductDietaryAlerts';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { HouseholdAlerts } from '#features/profile/ui/HouseholdAlerts';
import { useTranslation } from '#i18n';

interface ProductAlertsProps {
  name: string;
  alerts: readonly HouseholdAlert[];
  isStale: boolean;
  /** Products of the same kind that meet no member's restriction. */
  alternatives: readonly DietaryAlternative[];
  /** Opens an alternative's own result; absent, the alternatives only list. */
  onOpenAlternative?: (alternative: DietaryAlternative) => void;
}

/** What the household avoids in the product on the page, and what to take instead. */
export const ProductAlerts: React.FC<ProductAlertsProps> = ({
  alternatives,
  onOpenAlternative,
  ...product
}) => {
  const { t } = useTranslation('barcode');
  return (
    <HouseholdAlerts {...product} testID={barcodeTestIDs.householdAlerts}>
      {close =>
        alternatives.length > 0 ? (
          <View style={styles.alternatives}>
            <Text role="bodyStrong" tone="secondary">
              {t('barcode.household.alternatives')}
            </Text>
            <RowGroup>
              {alternatives.map(alternative => (
                <RowCard
                  key={alternative.id}
                  testID={barcodeTestIDs.householdAlternative(alternative.id)}
                >
                  <ListItem
                    title={alternative.name}
                    leftElement={<RowThumbnail uri={alternative.imageUrl} />}
                    onPress={
                      onOpenAlternative && alternative.primaryUpc
                        ? () => {
                            close();
                            onOpenAlternative(alternative);
                          }
                        : undefined
                    }
                    accessibilityLabel={t('barcode.household.openAlternative', {
                      name: alternative.name,
                    })}
                  />
                </RowCard>
              ))}
            </RowGroup>
          </View>
        ) : null
      }
    </HouseholdAlerts>
  );
};

const styles = StyleSheet.create(theme => ({
  alternatives: {
    gap: theme.spacing.xs,
  },
}));
