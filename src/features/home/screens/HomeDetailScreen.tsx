import React, { useState, useEffect } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import type { StaticScreenProps } from '@react-navigation/native';
import { alertService } from '#services/alertService';
import { StyleSheet, withUnistyles } from 'react-native-unistyles';
import Clipboard from '@react-native-clipboard/clipboard';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useHomeDetailManagement } from '#features/home/screens/useHomeDetailManagement';

import { DetailTemplate } from '#components/templates/DetailTemplate';
import { EditableField } from '#features/home/components/EditableField';
import { NavigationRow } from '#features/home/components/NavigationRow';

const ThemedNavigationRow = withUnistyles(NavigationRow, theme => ({
  iconColor: theme.colors.primaryText,
}));
import { HomeMembersSection } from '#features/home/components/HomeMembersSection';
import { SettingSwitch } from '#components/molecules/SettingSwitch';
import { useUser } from '#store/useAppStore';
import { Button } from '#components/molecules/Button';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import {
  executeRefreshWithFinally,
  executeWriteWithFinally,
} from '#utils/finallyHelpers';
import { logger } from '#utils/environment';
import { DataStateView } from '#components/organisms/DataStateView';
import { Text } from '#components/atoms/Text';
import { getInviteDisplayName } from '#features/home/utils/inviteFormatters';
import { getMemberDisplayName } from '#utils/formatters/memberFormatters';
import { buildJoinHomeUrl } from '#utils/deepLinkUrls';
import { shareUrl } from '#native/share';
import { trackInviteShared } from '#domain/growthEvents';
import { MembershipRole } from '#graphql/generated/schemaTypes';
import { canManageHome } from '#features/home/utils/homePermissions';
import { homeTestIDs } from '#features/home/testIDs';
import { fieldError, homeNameRule } from '#utils/validation/common';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { HeldDataGate } from '#components/templates/HeldDataGate';

type RouteParams = {
  homeId: string;
};

const HomeDetailScreenContent: React.FC<StaticScreenProps<RouteParams>> = ({
  route,
}) => {
  useScreenTransition('HomeDetailScreen');
  const { t } = useTranslation();
  const { goBack, toStorageLocations, toHomeDietaryNeeds, toUsualStores } =
    useAppNavigation();
  const { homeId } = route.params;
  // PERFORMANCE: Use selective selector instead of full store subscription
  const currentUser = useUser();

  const [copied, setCopied] = useState(false);
  const [joinCodeLoading, setJoinCodeLoading] = useState(false);

  const [refreshing, setRefreshing] = useState(false);

  const {
    home,
    homeState,
    inviteSurfaceHeld,
    leaving,
    deleting,
    refetch,
    saveName,
    changeRole,
    removeMember,
    revokeInvite,
    leaveHome,
    deleteHome,
    toggleJoinCode,
    rotateJoinCode,
    rotatingJoinCode,
    transferOwnership,
    transferringOwnership,
    updateMemberPermission,
  } = useHomeDetailManagement(homeId);

  const handleRefresh = () => {
    void executeRefreshWithFinally(() => refetch(), setRefreshing);
  };

  // Reset copied state after 2 seconds
  useEffect(() => {
    if (copied) {
      const timeout = setTimeout(() => setCopied(false), 2000);
      return () => clearTimeout(timeout);
    }
  }, [copied]);

  const handleCopyJoinCode = () => {
    if (home?.joinCode) {
      Clipboard.setString(home.joinCode);
      // A tap while the last copy still shows is the same invite.
      if (!copied) trackInviteShared('home', 'code');
      setCopied(true);
    }
  };

  const handleShareJoinLink = () => {
    if (home?.joinCode) {
      // Prefer the server-built link; fall back to the client builder.
      const url = home.joinLink?.universal ?? buildJoinHomeUrl(home.joinCode);
      void shareUrl(url, t('homeDetail.shareLinkMessage')).then(shared => {
        if (shared) trackInviteShared('home', 'link');
      });
    }
  };

  // Transferring ownership is irreversible from this side (the new owner must
  // hand it back) — confirm with the target member's name.
  const handleTransferOwnership = (memberUserId: string, name: string) => {
    alertService.alert(
      t('homeDetail.transferOwnershipTitle'),
      t('homeDetail.transferOwnershipMessage', { name }),
      destructiveConfirm(t('homeDetail.transferOwnershipConfirm'), () => {
        void transferOwnership(memberUserId);
      }),
    );
  };

  // Rotating the code invalidates every link already shared — confirm first.
  const handleRotateJoinCode = () => {
    alertService.alert(
      t('homeDetail.rotateJoinCodeTitle'),
      t('homeDetail.rotateJoinCodeMessage'),
      [
        { text: t('labels.cancel'), style: 'cancel' },
        {
          text: t('homeDetail.rotateJoinCodeConfirm'),
          onPress: () => {
            void rotateJoinCode();
          },
        },
      ],
    );
  };

  const handleToggleJoinCode = (enabled: boolean) => {
    // A write, so the throw has to be surfaced: there is no query error state
    // behind this switch, and swallowing left the toggle snapping back with no
    // explanation.
    void executeWriteWithFinally(
      () => toggleJoinCode(enabled),
      setJoinCodeLoading,
      error => {
        logger.error('Join-code toggle threw', { enabled, error });
        alertService.alert(t('labels.error'), t('errors.saveFailed'));
      },
    );
  };

  const currentUserMembership = home?.myMembership;
  const isOwner = currentUserMembership?.role === MembershipRole.Owner;
  const canManage = canManageHome(currentUserMembership);

  const handleLeaveHome = async () => {
    if (!home) return;
    if (await leaveHome(home.name)) goBack();
  };

  const handleDeleteHome = async () => {
    if (!home) return;
    if (await deleteHome(home.name)) goBack();
  };

  // Gate on the absence of the home, never `loading`: Apollo reports `loading:
  // true` on EVERY mount (useQuery builds a new ObservableQuery each time), so
  // gating on it shows a spinner over the cached home.
  if (!home) {
    return (
      <DetailTemplate
        title={t('homeDetail.title')}
        onBack={goBack}
        headerActions={[]}
        sections={[
          {
            content: (
              <DataStateView
                state={homeState}
                onRetry={() => {
                  void refetch();
                }}
                empty={{
                  icon: 'home-outline',
                  title: t('errors.homeNotFound'),
                }}
              />
            ),
          },
        ]}
      />
    );
  }

  // Edges from masked connections; node refs flow into the section's card
  // components which call `useFragment` per row for cache-subscribed updates.
  const memberNodes = home.membersConnection.edges.map(e => e.node);
  const inviteNodes = home.invitesConnection.edges.map(e => e.node);

  const sections = [
    {
      title: t('homeDetail.sectionHomeInformation'),
      content: (
        <>
          <EditableField
            label={t('labels.homeName')}
            value={home.name}
            onSave={saveName}
            placeholder={t('labels.enterHomeName')}
            readOnly={!canManage}
            validation={value => fieldError(homeNameRule, value)}
          />
          {/* Its state is the online read's: offline it is unknown, not off. */}
          {canManage && inviteSurfaceHeld ? (
            <SettingSwitch
              title={t('homeDetail.labelAllowJoinCode')}
              description={t('homeDetail.descriptionAllowJoinCode')}
              value={home.allowJoinCode}
              onValueChange={handleToggleJoinCode}
              disabled={joinCodeLoading}
              loading={joinCodeLoading}
              containerStyle={styles.joinCodeSwitch}
            />
          ) : null}
          {canManage && !!home.allowJoinCode && !!home.joinCode ? (
            <View style={styles.joinCodeRow}>
              <View style={styles.joinCodeContent}>
                <Text
                  role="caption"
                  tone="secondary"
                  style={styles.joinCodeLabel}
                >
                  {t('homeDetail.labelJoinCode')}
                </Text>
                <Text role="heading" style={styles.joinCodeValue}>
                  {home.joinCode}
                </Text>
              </View>
              <IconButton
                name={copied ? 'checkmark-circle' : 'copy-outline'}
                size="sm"
                tone={copied ? 'success' : 'textPrimary'}
                onPress={handleCopyJoinCode}
                accessibilityLabel={t('homeDetail.labelJoinCode')}
                pulled="start"
              />
              <IconButton
                name="share-outline"
                size="sm"
                tone="primary"
                onPress={handleShareJoinLink}
                accessibilityLabel={t('labels.shareLink')}
              />
              <IconButton
                name="refresh-outline"
                size="sm"
                tone="textPrimary"
                onPress={handleRotateJoinCode}
                accessibilityLabel={t('homeDetail.rotateJoinCodeConfirm')}
                disabled={rotatingJoinCode}
                pulled="end"
              />
            </View>
          ) : null}
        </>
      ),
    },
    {
      title: t('homeDetail.sectionMembersInvites'),
      content: (
        <HomeMembersSection
          members={memberNodes}
          invites={inviteNodes}
          viewer={currentUserMembership ?? null}
          viewerUserId={currentUser?.id}
          resolveMemberLabel={member => {
            const isCurrentUser =
              !!currentUser?.id && member.userId === currentUser.id;
            return {
              isCurrentUser,
              displayName: isCurrentUser
                ? t('homeDetail.youLabel')
                : getMemberDisplayName(
                    {
                      id: member.id,
                      role: member.role,
                      displayName: member.displayName,
                    },
                    t,
                    currentUser?.id,
                  ),
            };
          }}
          resolveInviteLabel={invite => getInviteDisplayName(invite, t)}
          onChangeRole={changeRole}
          onRemove={removeMember}
          onTransferOwnership={handleTransferOwnership}
          transferringOwnership={transferringOwnership}
          onUpdatePermission={updateMemberPermission}
          onRevokeInvite={revokeInvite}
        />
      ),
    },
    // Only a home with someone besides the user has dietary needs to share.
    ...((home.membersConnection.totalCount ?? memberNodes.length) > 1
      ? [
          {
            title: t('homeDietaryNeeds.title'),
            content: (
              <ThemedNavigationRow
                icon="nutrition-outline"
                title={t('homeDetail.dietaryNeedsRowTitle')}
                subtitle={t('homeDetail.dietaryNeedsRowSubtitle')}
                onPress={() => toHomeDietaryNeeds({ homeId })}
                testID={homeTestIDs.dietaryNeedsRow}
              />
            ),
          },
        ]
      : []),
    {
      title: t('labels.storage'),
      content: (
        <ThemedNavigationRow
          icon="folder-open"
          title={t('labels.storageLocations')}
          subtitle={t('homeDetail.storageLocationsSubtitle')}
          onPress={() => toStorageLocations({ homeId })}
        />
      ),
    },
    {
      title: t('homeDetail.storesSectionTitle'),
      content: (
        <ThemedNavigationRow
          icon="storefront-outline"
          title={t('usualStores.title')}
          subtitle={t('homeDetail.usualStoresRowSubtitle')}
          onPress={() => toUsualStores({ homeId })}
          testID={homeTestIDs.usualStoresRow}
        />
      ),
    },
    // The server lets only the OWNER delete a home — the role, not the
    // canManageHome flag ADMINs hold — and an owner cannot leave one.
    {
      title: t('labels.dangerZone'),
      content: isOwner ? (
        <View style={styles.dangerZone}>
          <Text role="caption" tone="secondary">
            {t('homeDetail.deleteHomeDescription')}
          </Text>
          <Button
            title={t('confirmations.deleteHomeTitle')}
            onPress={handleDeleteHome}
            variant="danger"
            loading={deleting}
            disabled={deleting}
          />
        </View>
      ) : (
        <View style={styles.dangerZone}>
          <Text role="caption" tone="secondary">
            {t('homeDetail.leaveHomeDescription')}
          </Text>
          <Button
            title={t('labels.leaveHome')}
            onPress={handleLeaveHome}
            variant="danger"
            loading={leaving}
            disabled={leaving}
          />
        </View>
      ),
    },
  ];

  return (
    <DetailTemplate
      title={t('homeDetail.title')}
      onBack={goBack}
      headerActions={[]}
      sections={sections}
      refreshing={refreshing}
      onRefresh={handleRefresh}
    />
  );
};

const styles = StyleSheet.create(theme => ({
  joinCodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  joinCodeContent: {
    flex: 1,
  },
  joinCodeLabel: {
    marginBottom: theme.spacing.xs,
  },
  joinCodeValue: {
    letterSpacing: 2,
  },
  joinCodeSwitch: {
    paddingHorizontal: 0,
    backgroundColor: 'transparent',
    borderBottomWidth: theme.borderWidth.none,
  },
  dangerZone: {
    gap: theme.layout.stackGap,
  },
}));

export const HomeDetailScreen: typeof HomeDetailScreenContent = props => {
  const { t } = useTranslation();
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate header={{ title: t('homeDetail.title'), back: goBack }}>
      <HomeDetailScreenContent {...props} />
    </HeldDataGate>
  );
};
