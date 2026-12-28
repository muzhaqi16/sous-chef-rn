import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import {
  formatInviteStatus,
  getInviteStatusKey,
} from '#features/home/utils/inviteFormatters';
import { INVITE_STATUS_TONE } from './inviteStatusTone';
import { Text } from '#components/atoms/Text';
import type { HomeInvite } from '#entities/home/domain/home';
import { useTranslation } from '#i18n';

interface HomeInviteCardProps {
  invite: HomeInvite;
  displayName: string;
  canRevoke?: boolean;
  onRevoke: () => void;
}

export const HomeInviteCard: React.FC<HomeInviteCardProps> = ({
  invite,
  displayName,
  canRevoke,
  onRevoke,
}) => {
  const { t } = useTranslation('home');
  const variantStyles = styles.useVariants({
    status: getInviteStatusKey(invite.status),
  });

  return (
    <View style={variantStyles.inviteCard}>
      <View style={variantStyles.inviteInfo}>
        <Text role="bodyStrong" style={variantStyles.inviteName}>
          {displayName}
        </Text>
        <Text role="caption" tone="secondary">
          {invite.email}
        </Text>
      </View>
      <View style={variantStyles.inviteActions}>
        <View style={variantStyles.inviteStatusBadge}>
          <Text role="label" tone={INVITE_STATUS_TONE[invite.status]}>
            {formatInviteStatus(invite.status, t)}
          </Text>
        </View>
        {!!canRevoke && invite.status === 'PENDING' && (
          <IconButton
            name="close"
            size="sm"
            onPress={onRevoke}
            accessibilityLabel={t('a11y.revokeInvite')}
            filled={{ size: 'sm', tone: 'error', shape: 'rounded' }}
            pulled
          />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  inviteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    padding: theme.spacing.md,
    borderWidth: theme.borderWidth.hairline,
    borderStyle: 'dashed',
    backgroundColor: theme.colors.surface,
    variants: {
      status: {
        pending: { borderColor: theme.colors.status.pending },
        accepted: { borderColor: theme.colors.status.accepted },
        declined: { borderColor: theme.colors.status.declined },
        expired: { borderColor: theme.colors.status.expired },
      },
    },
  },
  inviteInfo: {
    flex: 1,
  },
  inviteName: {
    marginBottom: theme.spacing['2xs'],
  },
  inviteActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  inviteStatusBadge: {
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    variants: {
      status: {
        pending: { backgroundColor: theme.colors.status.pending + '20' },
        accepted: { backgroundColor: theme.colors.status.accepted + '20' },
        declined: { backgroundColor: theme.colors.status.declined + '20' },
        expired: { backgroundColor: theme.colors.status.expired + '20' },
      },
    },
  },
}));
