import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { Card } from '#components/atoms/Card';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import type { HouseholdCheck } from '#domain/dietary';
import { useTranslation } from '#i18n';
import { useUsesWithoutAccount } from '#store/useAppStore';

/**
 * Why a food or recipe has no answer for the household, and what gets one: an
 * account, a connection, or asking again. Draws nothing once there is an answer.
 */
export const HouseholdUncheckedNote: React.FC<{
  check: HouseholdCheck;
  /** Whether a restriction can alert. */
  restrictionsApply: boolean;
  /** Asks again after a failed check. */
  onRetry: () => void;
  testID?: string;
}> = ({ check, restrictionsApply, onRetry, testID }) => {
  const { t } = useTranslation('profile');
  const withoutAccount = useUsesWithoutAccount();
  if (check !== 'unchecked' && check !== 'failed') return null;
  // With nothing to check for, an account would add nothing to say here.
  if (withoutAccount && !restrictionsApply) return null;
  return (
    <Card style={styles.card} testID={testID}>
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
};

const styles = StyleSheet.create(theme => ({
  card: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
    alignItems: 'flex-start',
  },
}));
