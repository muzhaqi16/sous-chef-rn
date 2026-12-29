import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import type { HouseholdAlert, HouseholdCheck } from '#domain/dietary';
import { HouseholdAlertDetails } from '#features/profile/ui/HouseholdAlertDetails';
import { HouseholdUncheckedNote } from '#features/profile/ui/HouseholdUncheckedNote';
import { Card } from '#components/atoms/Card';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import { ListItem } from '#components/molecules/ListItem';
import type { DietaryAlternative } from '#features/barcode/hooks/useProductDietaryAlerts';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { RowGroup } from '#components/atoms/RowGroup';

interface HouseholdAlertsSectionProps {
  check: HouseholdCheck;
  alerts: HouseholdAlert[];
  /** Whether the label caveat shows; on its own when nothing matched. */
  caveat: boolean;
  /** Whether a restriction can alert, so a check that did not run is worth saying. */
  restrictionsApply: boolean;
  alternatives: DietaryAlternative[];
  /** Opens an alternative's own result; absent, the alternatives only list. */
  onOpenAlternative?: (alternative: DietaryAlternative) => void;
  /** Asks again after a failed check. */
  onRetry: () => void;
}

/**
 * What a scanned product means for the household, above the card's actions.
 * Nothing found shows only the label caveat: the app never calls a product safe.
 */
export const HouseholdAlertsSection: React.FC<HouseholdAlertsSectionProps> = ({
  check,
  alerts,
  caveat,
  restrictionsApply,
  alternatives,
  onOpenAlternative,
  onRetry,
}) => {
  const { t } = useTranslation('barcode');

  if (check === 'unchecked' || check === 'failed') {
    return (
      <HouseholdUncheckedNote
        check={check}
        restrictionsApply={restrictionsApply}
        onRetry={onRetry}
        testID={barcodeTestIDs.householdUnchecked}
      />
    );
  }
  if (check !== 'checked' && check !== 'stale') return null;
  const isFlagged = alerts.length > 0;
  if (!isFlagged && !caveat) return null;

  return (
    <Card
      style={styles.card}
      testID={
        isFlagged
          ? barcodeTestIDs.householdAlerts
          : barcodeTestIDs.householdCaveat
      }
    >
      {isFlagged ? (
        <Text role="bodyStrong">{t('dietaryAlerts.title')}</Text>
      ) : null}
      <HouseholdAlertDetails alerts={alerts} isStale={check === 'stale'} />
      {isFlagged && alternatives.length > 0 ? (
        <View style={styles.alternatives}>
          <Text
            role="bodyStrong"
            tone="secondary"
            style={styles.alternativesTitle}
          >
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
                      ? () => onOpenAlternative(alternative)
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
      ) : null}
    </Card>
  );
};

const styles = StyleSheet.create(theme => ({
  card: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
  },
  alternatives: {
    marginTop: theme.spacing.sm,
  },
  alternativesTitle: {
    marginBottom: theme.spacing.xs,
  },
}));
