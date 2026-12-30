import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Card } from '#components/atoms/Card';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { formatRole } from '#utils/formatters/roleFormatters';
import type { PendingInvite } from '#features/onboarding/domain/pendingInvite';
import { onboardingTestIDs } from '#features/onboarding/testIDs';

interface InviteCardProps {
  invite: PendingInvite;
  onAccept: () => void;
  accepting: boolean;
  /** An invitation is being accepted, this one or another. */
  disabled: boolean;
}

/** A home invitation waiting for the new account, and its accept. */
export const InviteCard = ({
  invite,
  onAccept,
  accepting,
  disabled,
}: InviteCardProps) => {
  const { t } = useTranslation('onboarding');

  return (
    <Card padding="none" style={styles.card}>
      <Text role="subheading" style={styles.homeName}>
        {invite.homeName}
      </Text>
      <View style={styles.details}>
        <Text role="caption">
          <Text role="bodyStrong" tone="secondary">
            {t('labels.from')}:{' '}
          </Text>
          <Text role="bodyStrong">
            {invite.inviterName ?? t('labels.someone')}
          </Text>
        </Text>
        <Text role="caption">
          <Text role="bodyStrong" tone="secondary">
            {t('labels.role')}:{' '}
          </Text>
          <Text role="bodyStrong" tone="accent">
            {formatRole(invite.role, t)}
          </Text>
        </Text>
      </View>
      <Button
        title={t('labels.accept')}
        onPress={onAccept}
        loading={accepting}
        disabled={disabled}
        testID={onboardingTestIDs.setupAcceptInvite(invite.id)}
        fullWidth
      />
    </Card>
  );
};

const styles = StyleSheet.create(theme => ({
  card: {
    padding: theme.spacing.lg,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
  },
  homeName: {
    marginBottom: theme.spacing.md,
  },
  details: {
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
}));
