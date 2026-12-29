import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { Card } from '#components/atoms/Card';
import type { HouseholdCheck } from '#domain/dietary';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { HouseholdAlertCaveat } from '#features/profile/ui/HouseholdAlertCaveat';
import { HouseholdUncheckedNote } from '#features/profile/ui/HouseholdUncheckedNote';

interface HouseholdCheckSectionProps {
  check: HouseholdCheck;
  /** Whether the label caveat shows, with an alert or with nothing matched. */
  caveat: boolean;
  /** Whether a restriction can alert, so a check that did not run is worth saying. */
  restrictionsApply: boolean;
  /** Asks again after a failed check. */
  onRetry: () => void;
}

/**
 * How far the product's check for the household can be trusted: to check the
 * label, or why it has no answer. What it found is the mark on the product.
 */
export const HouseholdCheckSection: React.FC<HouseholdCheckSectionProps> = ({
  check,
  caveat,
  restrictionsApply,
  onRetry,
}) =>
  caveat ? (
    <Card style={styles.card} testID={barcodeTestIDs.householdCaveat}>
      <HouseholdAlertCaveat isStale={check === 'stale'} />
    </Card>
  ) : (
    <HouseholdUncheckedNote
      check={check}
      restrictionsApply={restrictionsApply}
      onRetry={onRetry}
      testID={barcodeTestIDs.householdUnchecked}
    />
  );

const styles = StyleSheet.create(theme => ({
  card: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
  },
}));
