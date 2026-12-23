import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { RowCard } from '#components/atoms/RowCard';
import { StatusLine, type StatusTone } from '#components/atoms/StatusLine';
import { ROLE_PERMISSIONS } from '#features/shoppingList/components/collaboratorRoles';
import { knownEntry } from '#utils/closedEnum';
import { commonStyles } from '#styles/commonStyles';
import { rowType } from '#theme/foundations/type';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { getCollaboratorDisplayName } from '#utils/formatters/memberFormatters';
import type { Translate } from '#i18n/types';
import { formatShortDate } from '#utils/formatters/date';
import type {
  CollaboratorStatus,
  ListCollaborator,
} from '#entities/shoppingList/domain/collaborator';

const getFormatStatus =
  (t: Translate<'shoppingList'>) => (status: CollaboratorStatus) => {
    switch (status) {
      case 'ACTIVE':
        return t('shoppingListScreens.statusActive');
      case 'PENDING':
        return t('shoppingListScreens.statusInvited');
      case 'REMOVED':
        return t('shoppingListScreens.statusRemoved');
    }
  };

/** An invite waits on an answer; every other status is a plain fact. */
const statusTone = (status: CollaboratorStatus): StatusTone =>
  status === 'PENDING' ? 'pending' : 'neutral';

interface CollaboratorMemberCardProps {
  member: ListCollaborator;
  currentUserId: string | undefined;
  /** When true (home-linked list), the remove button is hidden. */
  isHomeLinked: boolean;
  /** The viewer owns the list, so may remove members and change their permissions. */
  canManage: boolean;
  /** When true, this member owns the list — shows an Owner tag, hides remove. */
  isOwner?: boolean;
  /** Open the permissions sheet for this member. */
  onPress: () => void;
  /** Remove this member from the list. */
  onRemove: () => void;
}

export const CollaboratorMemberCard: React.FC<CollaboratorMemberCardProps> = ({
  member,
  currentUserId,
  isHomeLinked,
  canManage,
  isOwner = false,
  onPress,
  onRemove,
}) => {
  const { t } = useTranslation('shoppingList');
  const formatStatus = getFormatStatus(t);

  const roleText = isOwner
    ? t('shoppingListScreens.owner')
    : t(
        knownEntry(ROLE_PERMISSIONS, member.role)?.labelKey ?? 'labels.unknown',
      );
  const invitedOn = member.sentAt
    ? t('shoppingListScreens.invitedOn', {
        date: formatShortDate(new Date(member.sentAt)),
      })
    : null;
  // A waiting invite's date already says it is one.
  const statusText =
    member.status === 'PENDING' && invitedOn
      ? invitedOn
      : [formatStatus(member.status), invitedOn].filter(Boolean).join(' · ');
  const displayName = getCollaboratorDisplayName(member, t, currentUserId);
  const memberEmail = member.collaborator?.email ?? member.email ?? '';
  const showEmailRow = !!memberEmail && memberEmail !== displayName;

  // The owner can't be removed, and you leave the list via the dedicated Leave
  // button rather than removing your own row here.
  const isCurrentUser =
    !!currentUserId && member.collaboratorId === currentUserId;
  const canRemove = canManage && !isHomeLinked && !isOwner && !isCurrentUser;

  return (
    // The remove control sits beside the card's press: inside it, the press
    // would take its tap and a screen reader would never reach it.
    <RowCard>
      <View style={[commonStyles.rowSurface, styles.row]}>
        <AppPressable
          style={[commonStyles.rowContent, styles.member]}
          onPress={canManage ? onPress : undefined}
        >
          <View style={styles.avatar}>
            <Text role="bodyStrong" style={styles.avatarText}>
              {displayName[0]?.toUpperCase() ?? '?'}
            </Text>
          </View>
          <View style={styles.memberDetails}>
            <Text role={rowType.title}>{displayName}</Text>
            {showEmailRow ? (
              <Text role={rowType.subtitle} tone="secondary">
                {memberEmail}
              </Text>
            ) : null}
            <Text role={rowType.subtitle} tone="secondary">
              {roleText}
            </Text>
            <StatusLine tone={statusTone(member.status)}>
              {statusText}
            </StatusLine>
          </View>
        </AppPressable>
        {!!canRemove && (
          <IconButton
            name="close"
            size="sm"
            tone="error"
            onPress={onRemove}
            accessibilityLabel={t('shoppingListScreens.removeMemberA11y')}
          />
        )}
      </View>
    </RowCard>
  );
};

const styles = StyleSheet.create(theme => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  member: {
    flex: 1,
  },
  memberDetails: {
    flex: 1,
    gap: theme.layout.rowTextGap,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: theme.colors.onPrimary,
  },
}));
