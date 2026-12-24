import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import {
  strictestFirst,
  type HouseholdAlert,
  type HouseholdCheck,
} from '#domain/dietary';
import { HouseholdAlertLine } from '#features/profile/ui/HouseholdAlertLine';
import { Card } from '#components/atoms/Card';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { ListItem } from '#components/molecules/ListItem';
import type { DietaryAlternative } from '#features/barcode/hooks/useProductDietaryAlerts';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { RowGroup } from '#components/atoms/RowGroup';

interface HouseholdAlertsSectionProps {
  check: HouseholdCheck;
  alerts: HouseholdAlert[];
  /** Whether the label caveat shows; on its own when nothing matched. */
  caveat: boolean;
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
  alternatives,
  onOpenAlternative,
  onRetry,
}) => {
  const { t } = useTranslation('barcode');

  if (check === 'unchecked' || check === 'failed') {
    return (
      <Card style={styles.card} testID={barcodeTestIDs.householdUnchecked}>
        <Text role="caption" tone="secondary">
          {t(
            check === 'failed'
              ? 'dietaryAlerts.checkFailed'
              : 'dietaryAlerts.needsConnection',
          )}
        </Text>
        {check === 'failed' ? (
          <View style={styles.retry}>
            <TextLink label={t('labels.tryAgain')} onPress={onRetry} />
          </View>
        ) : null}
      </Card>
    );
  }
  if (check !== 'checked' && check !== 'stale') return null;
  if (alerts.length === 0) {
    if (!caveat) return null;
    return (
      <Card style={styles.card} testID={barcodeTestIDs.householdCaveat}>
        {check === 'stale' && (
          <Text role="caption" tone="secondary">
            {t('dietaryAlerts.stale')}
          </Text>
        )}
        <Text role="caption" tone="secondary">
          {t('dietaryAlerts.checkLabel')}
        </Text>
      </Card>
    );
  }

  return (
    <Card style={styles.card} testID={barcodeTestIDs.householdAlerts}>
      <Text role="bodyStrong">{t('dietaryAlerts.title')}</Text>
      {strictestFirst(alerts).map(alert => (
        <HouseholdAlertLine key={alert.id} alert={alert} />
      ))}
      {check === 'stale' && (
        <Text role="caption" tone="secondary">
          {t('dietaryAlerts.stale')}
        </Text>
      )}
      <Text role="caption" tone="secondary">
        {t('dietaryAlerts.checkLabel')}
      </Text>
      {alternatives.length > 0 && (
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
      )}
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
  retry: {
    alignItems: 'flex-start',
  },
  alternativesTitle: {
    marginBottom: theme.spacing.xs,
  },
}));
