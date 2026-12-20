import React, { useState } from 'react';
import { View } from 'react-native';
import { Text } from '#components/atoms/Text';
import { alertService } from '#services/alertService';
import { useTranslation } from '#i18n';

import { useDataState } from '#hooks/app/useDataState';
import type { StaticScreenProps } from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';
import { useRemoveCollaborator } from '#features/shoppingList/hooks/useRemoveCollaborator';
import { isShoppingListOwner } from '#features/shoppingList/utils/ownershipHelpers';
import { getInvitableCollaboratorRoles } from '#features/shoppingList/utils/shoppingListPermissions';
import { INVITE_ROLES } from '#features/shoppingList/components/collaboratorRoles';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import CollaboratorPermissionsBottomSheet from '#features/shoppingList/components/CollaboratorPermissionsBottomSheet';
import { useUser, useUsesWithoutAccount } from '#store/useAppStore';
import { Button } from '#components/molecules/Button';
import { OfflineGate } from '#features/shoppingList/components/OfflineGate';
import { AlertBanner } from '#components/molecules/AlertBanner';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { CollaboratorMemberCard } from '#features/shoppingList/components/CollaboratorMemberCard';
import { ShareCodeSection } from '#features/shoppingList/components/ShareCodeSection';
import { ShareInviteSection } from '#features/shoppingList/components/ShareInviteSection';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { SubScreen } from '#components/templates/SubScreen';
import { NeedsAccountState } from '#components/organisms/NeedsAccountState';
import type {
  CollaboratorRole,
  ListCollaborator,
} from '#entities/shoppingList/domain/collaborator';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { executeRefreshWithFinally } from '#utils/finallyHelpers';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';

/** Sharing is the owner's; a collaborator invites only as far as their own row allows. */
function invitableRoles(
  isOwner: boolean,
  self: ListCollaborator | undefined,
): readonly CollaboratorRole[] {
  if (isOwner) return INVITE_ROLES;
  if (self?.status !== 'ACTIVE') return [];
  return getInvitableCollaboratorRoles(self, INVITE_ROLES);
}

const ShareListContent: React.FC<StaticScreenProps<{ listId: string }>> = ({
  route,
}) => {
  const { t } = useTranslation();
  const { goBack, toHomeDetail } = useAppNavigation();
  const { listId } = route.params;

  const [editingMember, setEditingMember] = useState<ListCollaborator | null>(
    null,
  );

  // Get current user to check if they are owner
  const currentUser = useUser();

  const {
    shoppingList,
    loading,
    hasResult,
    collaborators,
    ownerships,
    name: listName,
    refetch,
  } = useShoppingListDetails(listId);
  // Set by this screen's refresh only: a resync refetches the list unseen.
  const [refreshing, setRefreshing] = useState(false);

  const isHomeLinked = !!shoppingList?.homeId;

  const { removeCollaborator, leaveList, leaving } = useRemoveCollaborator();

  // Ownership is a ShoppingListOwnership record, not the collaborator `role`
  // (the creator's row need not be OWNER); `ownerships` is the signal
  // ListSettings reads too, so both screens agree.
  const isOwner = isShoppingListOwner({ ownerships }, currentUser?.id);
  const ownerUserIds = new Set(ownerships.map(o => o.userId));

  // The leave flow removes this entry by id. The email arm is guarded, as a
  // null-to-null comparison would match an arbitrary collaborator as "me".
  const currentUserCollaborator = collaborators.find(
    c =>
      (!!currentUser?.email && c.email === currentUser.email) ||
      c.collaboratorId === currentUser?.id,
  );

  const inviteRoles = invitableRoles(isOwner, currentUserCollaborator);

  const activeCollaborators = collaborators.filter(
    c => c.status === 'ACTIVE' || c.status === 'PENDING',
  );

  const isPublic = !!shoppingList?.isPublic;
  const shareCode = shoppingList?.shareCode;

  const handleRemoveMember = (memberId: string) => {
    alertService.alert(
      t('confirmations.removeMemberTitle'),
      t('labels.areYouSureYouWantToRemoveThisMember'),
      // No refetch needed: the hook removes the collaborator from the
      // cached connection in place, and alerts a refusal itself.
      destructiveConfirm(t('labels.remove'), () => {
        void removeCollaborator(memberId);
      }),
    );
  };

  // Offered only to a collaborator: an owner is never shown the way out.
  const handleLeaveList = () => {
    alertService.alert(
      t('shoppingListScreens.leaveListTitle'),
      t('shoppingListScreens.leaveListMessage', {
        name: listName || t('shoppingListScreens.thisList'),
      }),
      destructiveConfirm(t('labels.leaveList'), () => {
        if (!currentUserCollaborator?.id) {
          alertService.alert(
            t('labels.error'),
            t('shoppingListScreens.couldNotDetermineMembership'),
          );
          return;
        }

        void leaveList(currentUserCollaborator.id, {
          onSuccess: goBack,
          onError: () =>
            alertService.alert(
              t('labels.error'),
              t('shoppingListScreens.failedToLeave'),
            ),
        });
      }),
    );
  };

  const dataState = useDataState({ loading, hasResult, isEmpty: false });

  return (
    <SubScreen
      title={t('shoppingListScreens.shareTitle')}
      scrollTestID={shoppingListTestIDs.shareListScroll}
      refresh={{
        refreshing,
        onRefresh: () => {
          void executeRefreshWithFinally(refetch, setRefreshing);
        },
      }}
      state={{
        value: dataState,
        onRetry: () => {
          void refetch();
        },
      }}
    >
      <OfflineGate
        message={t('shoppingListScreens.sharingOfflineMessage')}
        description={t('shoppingListScreens.sharingOfflineDescription')}
      >
        <View style={styles.content}>
          {isHomeLinked ? (
            <View style={styles.homeLinkedSection}>
              <AlertBanner
                title={t('shoppingListScreens.shareHomeLinkedNotice', {
                  name: shoppingList.home?.name ?? t('labels.unknown'),
                })}
                icon="home-outline"
                iconLibrary="Ionicons"
                variant="warning"
              />
              <Button
                title={t('shoppingListScreens.manageHome')}
                onPress={() =>
                  toHomeDetail({
                    homeId: shoppingList.homeId ?? '',
                  })
                }
                variant="secondary"
                icon="people-outline"
              />
            </View>
          ) : (
            <>
              {isOwner ? (
                <ShareCodeSection
                  listId={listId}
                  isPublic={isPublic}
                  shareCode={shareCode}
                  shareLinkUrl={shoppingList?.shareLink}
                />
              ) : null}

              {inviteRoles.length > 0 ? (
                <ShareInviteSection listId={listId} roles={inviteRoles} />
              ) : null}
            </>
          )}

          {activeCollaborators.length > 0 && (
            <View>
              <SectionHeader style={styles.sectionTitleSpacing}>
                {t('shoppingListScreens.currentMembers')}
              </SectionHeader>
              <View style={styles.members}>
                {activeCollaborators.map(member => (
                  <CollaboratorMemberCard
                    key={member.id}
                    member={member}
                    currentUserId={currentUser?.id}
                    isHomeLinked={isHomeLinked}
                    canManage={isOwner}
                    isOwner={
                      !!member.collaboratorId &&
                      ownerUserIds.has(member.collaboratorId)
                    }
                    onPress={() => setEditingMember(member)}
                    onRemove={() => handleRemoveMember(member.id)}
                  />
                ))}
              </View>
            </View>
          )}

          {/* Leave List section - only show for non-owners who are collaborators on non-home-linked lists */}
          {!!currentUserCollaborator && !isOwner && !isHomeLinked && (
            <View style={styles.leaveSection}>
              <SectionHeader>{t('labels.dangerZone')}</SectionHeader>
              <Text role="caption" style={styles.leaveDescription}>
                {t('shoppingListScreens.leaveDescription')}
              </Text>
              <Button
                title={t('labels.leaveList')}
                onPress={handleLeaveList}
                variant="danger"
                loading={leaving}
              />
            </View>
          )}
        </View>

        <CollaboratorPermissionsBottomSheet
          collaborator={editingMember}
          onDismiss={() => setEditingMember(null)}
          shoppingListId={listId}
          onSuccess={refetch}
        />
      </OfflineGate>
    </SubScreen>
  );
};
export const ShareList: typeof ShareListContent = props => {
  const { t } = useTranslation();
  const { goBack } = useAppNavigation();
  const withoutAccount = useUsesWithoutAccount();
  if (withoutAccount) {
    return (
      <SubScreen title={t('shoppingListScreens.shareTitle')} scroll="none">
        <NeedsAccountState
          title={t('shoppingListScreens.sharingNeedsAccount')}
        />
      </SubScreen>
    );
  }
  return (
    <HeldDataGate
      header={{ title: t('shoppingListScreens.shareTitle'), back: goBack }}
    >
      <ShareListContent {...props} />
    </HeldDataGate>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    flexGrow: 1,
    gap: theme.layout.sectionGap,
  },
  homeLinkedSection: {
    gap: theme.layout.stackGap,
  },
  members: {
    gap: theme.layout.rowGap,
  },
  // Held to the foot of a short page.
  leaveSection: {
    marginTop: 'auto',
    gap: theme.layout.stackGap,
  },
  leaveDescription: {
    color: theme.colors.textSecondary,
  },
  sectionTitleSpacing: {
    marginBottom: theme.spacing.base,
  },
}));
