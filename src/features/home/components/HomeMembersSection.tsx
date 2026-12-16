import React from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { HomeMemberCard } from './HomeMemberCard';
import { HomeInviteCard } from './HomeInviteCard';
import { Text } from '#components/atoms/Text';
import type {
  HomeInvite,
  HomeMember,
  MemberPermission,
  MembershipRole,
} from '#entities/home/domain/home';
import {
  canManageHome,
  type HomeViewer,
} from '#features/home/domain/homePermissions';
import { RowGroup } from '#components/atoms/RowGroup';

interface HomeMembersSectionProps {
  members: readonly HomeMember[];
  invites: readonly HomeInvite[];
  /** The current user's own membership: decides which actions render. */
  viewer: HomeViewer | null;
  /** The current user's id: whoever sent an invite may withdraw it. */
  viewerUserId: string | undefined;
  /** Resolve a member's label (display name + isCurrentUser flag). The screen
   *  owns the user-store dependency so this component stays presentational. */
  resolveMemberLabel: (member: HomeMember) => {
    isCurrentUser: boolean;
    displayName: string;
  };
  resolveInviteLabel: (invite: HomeInvite) => string;
  onChangeRole: (membershipId: string, role: MembershipRole) => void;
  onRemove: (membershipId: string, name: string) => void;
  onTransferOwnership: (memberUserId: string, name: string) => void;
  /** A transfer is in flight, so no member's "Make owner" can start another. */
  transferringOwnership?: boolean;
  onUpdatePermission: (
    membershipId: string,
    permission: MemberPermission,
    value: boolean,
  ) => void;
  onRevokeInvite: (inviteId: string, email: string) => void;
}

/** HomeMembersSection - Members + pending invites for HomeDetailScreen. */
export const HomeMembersSection: React.FC<HomeMembersSectionProps> = ({
  members,
  invites,
  viewer,
  viewerUserId,
  resolveMemberLabel,
  resolveInviteLabel,
  onChangeRole,
  onRemove,
  onTransferOwnership,
  transferringOwnership,
  onUpdatePermission,
  onRevokeInvite,
}) => {
  const { t } = useTranslation();
  const pendingInvites = invites.filter(inv => inv.status !== 'ACCEPTED');

  return (
    <View>
      {/* Active Members */}
      {members.length > 0 ? (
        <RowGroup>
          {members.map(member => {
            const { isCurrentUser, displayName } = resolveMemberLabel(member);

            return (
              <HomeMemberCard
                key={member.id}
                memberId={member.id}
                displayName={displayName}
                isCurrentUser={isCurrentUser}
                viewer={viewer}
                onChangeRole={role => onChangeRole(member.id, role)}
                onRemove={() => onRemove(member.id, displayName)}
                onTransferOwnership={() =>
                  onTransferOwnership(member.userId, displayName)
                }
                transferDisabled={transferringOwnership}
                onUpdatePermission={(permission, value) =>
                  onUpdatePermission(member.id, permission, value)
                }
              />
            );
          })}
        </RowGroup>
      ) : (
        <View style={styles.emptyInset}>
          <Icon name="people-outline" size="md" tone="textSecondary" />
          <Text role="caption" tone="secondary">
            {t('homeMembers.noMembers')}
          </Text>
        </View>
      )}

      {/* Pending Invites */}
      {pendingInvites.length > 0 && (
        <View style={styles.invitesSection}>
          <Text
            role="label"
            tone="secondary"
            style={styles.invitesSectionTitle}
          >
            {t('labels.pendingInvitations')}
          </Text>
          {pendingInvites.map(invite => (
            <HomeInviteCard
              key={invite.id}
              invite={invite}
              displayName={resolveInviteLabel(invite)}
              canRevoke={
                canManageHome(viewer) ||
                (!!viewerUserId && invite.inviterId === viewerUserId)
              }
              onRevoke={() => onRevokeInvite(invite.id, invite.email)}
            />
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  emptyInset: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  invitesSection: {
    marginTop: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.border,
  },
  invitesSectionTitle: {
    marginBottom: theme.spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
}));
