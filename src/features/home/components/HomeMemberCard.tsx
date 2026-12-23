import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { useHomeMember } from '#entities/home/homeData';
import { useUser } from '#store/useAppStore';
import { RowCard } from '#components/atoms/RowCard';
import type { BadgeContent } from '#components/atoms/Badge';
import { ListItem } from '#components/molecules/ListItem';
import { formatRole } from '#utils/formatters/roleFormatters';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import type {
  MemberPermission,
  MembershipRole,
} from '#entities/home/domain/home';
import {
  canGrantFlag,
  canManageMember,
  getAssignableRoles,
  type HomeViewer,
} from '#features/home/domain/homePermissions';
import { MemberSettingsSheet } from './MemberSettingsSheet';

interface HomeMemberCardProps {
  memberId: string;
  displayName: string;
  isCurrentUser: boolean;
  /** The current user's own membership: decides which actions render. */
  viewer: HomeViewer | null;
  onChangeRole: (role: MembershipRole) => void;
  onRemove: () => void;
  onTransferOwnership?: () => void;
  transferDisabled?: boolean;
  onUpdatePermission?: (permission: MemberPermission, value: boolean) => void;
}

/**
 * One row per member; a member the viewer may manage opens its settings sheet.
 * Reads its membership row by id, so it re-renders alone when this member
 * changes.
 */
export const HomeMemberCard: React.FC<HomeMemberCardProps> = ({
  memberId,
  displayName,
  isCurrentUser,
  viewer,
  onChangeRole,
  onRemove,
  onTransferOwnership,
  transferDisabled,
  onUpdatePermission,
}) => {
  const { t } = useTranslation('home');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const member = useHomeMember(memberId);
  const ownEmail = useUser()?.email ?? null;

  if (!member) return null;

  const roleLabel = formatRole(member.role, t);
  const badge: BadgeContent = { text: roleLabel, variant: 'primary' };

  if (!viewer || !canManageMember(viewer, member.role, isCurrentUser)) {
    return (
      <RowCard>
        <ListItem
          title={displayName}
          titleNumberOfLines={1}
          badge={badge}
          accessibilityLabel={accessibilityLabelOf(displayName, roleLabel)}
        />
      </RowCard>
    );
  }

  return (
    <>
      <RowCard>
        <ListItem
          title={displayName}
          titleNumberOfLines={1}
          badge={badge}
          onPress={() => setSettingsOpen(true)}
        />
      </RowCard>
      <MemberSettingsSheet
        visible={settingsOpen}
        onDismiss={() => setSettingsOpen(false)}
        name={displayName}
        email={isCurrentUser ? ownEmail : null}
        role={member.role}
        roles={getAssignableRoles(viewer.role)}
        onChangeRole={onChangeRole}
        permissions={member}
        canGrant={permission => canGrantFlag(viewer, permission)}
        onUpdatePermission={onUpdatePermission}
        onTransferOwnership={
          viewer.role === 'OWNER' ? onTransferOwnership : undefined
        }
        transferDisabled={transferDisabled}
        onRemove={onRemove}
      />
    </>
  );
};
