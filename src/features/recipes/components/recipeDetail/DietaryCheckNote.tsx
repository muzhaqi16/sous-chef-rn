import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Card } from '#components/atoms/Card';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import type { HouseholdCheck } from '#domain/dietary';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { useUsesWithoutAccount } from '#store/useAppStore';

interface DietaryCheckNoteProps {
  check: HouseholdCheck;
  /** An ingredient shows an alert, which an earlier answer may have overtaken. */
  flagged: boolean;
  /** Whether a restriction can alert, so a stale empty answer is worth noting. */
  restrictionsApply: boolean;
  /** Asks again after a failed check. */
  onRetry: () => void;
}

/**
 * When the ingredients' alerts cannot be relied on: the check could not run, or
 * its answer is from earlier. Each alert sits on its ingredient, so a settled
 * check shows no note, never wording that calls the recipe safe.
 */
export const DietaryCheckNote: React.FC<DietaryCheckNoteProps> = ({
  check,
  flagged,
  restrictionsApply,
  onRetry,
}) => {
  const { t } = useTranslation('recipes');
  const withoutAccount = useUsesWithoutAccount();

  // With nothing to check for, an account would add nothing to say here.
  if (withoutAccount && !restrictionsApply) return null;

  if (check === 'unchecked' || check === 'failed') {
    return (
      <Card style={styles.card} testID={recipesTestIDs.householdUnchecked}>
        <Text role="caption" tone="secondary">
          {t(
            check === 'failed'
              ? 'dietaryAlerts.checkFailed'
              : withoutAccount
              ? 'dietaryAlerts.needsAccount'
              : 'dietaryAlerts.needsConnection',
          )}
        </Text>
        {check === 'failed' ? (
          <TextLink label={t('labels.tryAgain')} onPress={onRetry} />
        ) : null}
      </Card>
    );
  }
  if (check !== 'stale' || (!flagged && !restrictionsApply)) return null;

  return (
    <Card style={styles.card} testID={recipesTestIDs.householdStale}>
      <Text role="caption" tone="secondary">
        {t('dietaryAlerts.stale')}
      </Text>
    </Card>
  );
};

const styles = StyleSheet.create(theme => ({
  card: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
    alignItems: 'flex-start',
  },
}));
