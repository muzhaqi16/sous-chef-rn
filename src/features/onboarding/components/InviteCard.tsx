import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Card } from '#components/atoms/Card';
import { Text } from '#components/atoms/Text';
import { formatRole } from '#utils/formatters/roleFormatters';
import type { PendingInvite } from '#features/onboarding/domain/pendingInvite';

/** A home invitation waiting for the new account, redeemed by its link. */
export const InviteCard = ({ invite }: { invite: PendingInvite }) => {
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
      <Text role="caption" tone="secondary">
        {t('onBoarding.inviteOpenFromNotifications')}
      </Text>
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
