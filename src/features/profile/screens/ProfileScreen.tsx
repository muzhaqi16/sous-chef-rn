import React from 'react';
import { useTranslation } from '#i18n';

import {
  useSharedValue,
  useAnimatedScrollHandler,
} from 'react-native-reanimated';
import { ProfileHero } from '#features/profile/components/ProfileHero';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { useProfileData } from '#features/profile/hooks/useProfileData';
import { useConfigurableSettings } from '#features/profile/screens/useConfigurableSettings';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { goToAccount } from '#services/auth/accountOffer';
import { deletePhoneData } from '#services/auth/deviceProfile';
import { Telemetry } from '#services/telemetry';
import { Environment } from '#utils/environment';
import { DEVELOPER_SECTION_ID } from './settingsConfig';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { useScreenTelemetry } from '#hooks/performance/useScreenTelemetry';
import { ProfileSkeleton } from '#features/profile/components/ProfileSkeleton';
import {
  useCanAccessDevTools,
  useHasUnverifiedEmail,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import { AlertBanner } from '#components/molecules/AlertBanner';
import { useChangesNotSaved } from '#features/profile/hooks/useChangesNotSaved';
import { SubScreen } from '#components/templates/SubScreen';
import { profileTestIDs } from '#features/profile/testIDs';
import { firstNonBlank } from '#domain/firstNonBlank';

export const ProfileScreen = () => {
  const { t } = useTranslation('profile');
  useScreenTransition('ProfileScreen');
  const canAccessDevTools = useCanAccessDevTools();
  const hasUnverifiedEmail = useHasUnverifiedEmail();
  const withoutAccount = useUsesWithoutAccount();
  const {
    toProfilePhotoUpload,
    toDeleteAccount,
    toVerifyEmail,
    toChangesNotSaved,
    goBack,
  } = useAppNavigation();
  const changesNotSaved = useChangesNotSaved().changes.length;
  const { profile, email, loading } = useProfileData();
  const { sections, BiometricModal, logout } = useConfigurableSettings();
  const scrollY = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler({
    onScroll: event => {
      scrollY.set(event.contentOffset.y);
    },
  });

  useScreenTelemetry(
    'ProfileScreen',
    () => ({ has_profile: !!profile, has_avatar: !!profile?.avatar }),
    !(loading && !profile),
  );

  const handleAvatarPress = () => {
    Telemetry.trackEvent('avatar_upload_clicked', { source: 'ProfileScreen' });
    toProfilePhotoUpload();
  };

  const handleLogout = () => {
    Telemetry.trackEvent('logout_clicked', { source: 'ProfileScreen' });
    logout();
  };

  const handleDeleteAccount = () => {
    Telemetry.trackEvent('delete_account_clicked');
    toDeleteAccount();
  };

  const fullName = `${profile?.firstName ?? ''} ${
    profile?.lastName ?? ''
  }`.trim();
  const headerName = firstNonBlank(profile?.displayName, fullName) ?? '';

  // Cached data renders immediately; only a total absence shows the skeleton.
  if (loading && !profile) {
    return <ProfileSkeleton onBack={() => goBack()} />;
  }
  return (
    <SubScreen
      onScroll={scrollHandler}
      scrollTestID={profileTestIDs.profileScrollView}
      testID={profileTestIDs.profileScreen}
      actions={[
        {
          icon: 'ellipsis-vertical',
          menu: withoutAccount
            ? [
                {
                  icon: 'trash-outline',
                  label: t('withoutAccount.deleteData'),
                  onPress: deletePhoneData,
                  destructive: true,
                },
              ]
            : [
                {
                  icon: 'log-out-outline',
                  label: t('profile.labels.logout'),
                  onPress: handleLogout,
                },
                {
                  icon: 'trash-outline',
                  label: t('account.deleteTitle'),
                  onPress: handleDeleteAccount,
                  destructive: true,
                },
              ],
          accessibilityLabel: t('labels.moreOptions'),
          testID: profileTestIDs.moreButton,
        },
      ]}
    >
      <ProfileHero
        avatarUrl={profile?.avatar}
        name={headerName}
        subtitle={email ?? ''}
        onAvatarPress={handleAvatarPress}
        scrollY={scrollY}
      />
      {withoutAccount ? (
        <>
          <AlertBanner
            title={t('withoutAccount.keptHereTitle')}
            subtitle={t('withoutAccount.keptHereBody')}
            icon="phone-portrait-outline"
            iconLibrary="Ionicons"
            variant="info"
            testID={profileTestIDs.keptOnPhoneNote}
          />
          <SettingsSection
            items={[
              {
                key: 'account',
                label: t('withoutAccount.createOrSignIn'),
                type: 'navigation',
                onPress: goToAccount,
                testID: profileTestIDs.accountRow,
              },
            ]}
          />
        </>
      ) : null}
      {!!hasUnverifiedEmail && (
        <AlertBanner
          title={t('auth.verifyEmailBannerTitle')}
          subtitle={t('auth.verifyEmailBannerSubtitle')}
          icon="mail-unread-outline"
          iconLibrary="Ionicons"
          variant="warning"
          onPress={toVerifyEmail}
          testID={profileTestIDs.verifyEmailBanner}
        />
      )}
      {changesNotSaved > 0 && (
        <AlertBanner
          title={t('changesNotSaved.title')}
          subtitle={t('changesNotSaved.bannerSubtitle', {
            count: changesNotSaved,
          })}
          icon="alert-circle-outline"
          iconLibrary="Ionicons"
          variant="warning"
          onPress={toChangesNotSaved}
          testID={profileTestIDs.changesNotSavedBanner}
        />
      )}
      {sections
        .filter(section => {
          // Filter out Developer section if debug features are not enabled.
          // Compare against the stable `key` so the filter still works in
          // non-English locales where `title` is translated. The id is
          // imported rather than spelled out, so a rename cannot leave the
          // comparison matching nothing while the section renders to
          // everyone.
          if (section.key === DEVELOPER_SECTION_ID) {
            return Environment.shouldEnableDebugFeatures() || canAccessDevTools;
          }
          return true;
        })
        .map((section, index) => (
          <SettingsSection
            key={`section-${index}`}
            title={section.title}
            items={section.items.map(item =>
              item.type === 'navigation'
                ? { ...item, testID: profileTestIDs.menuItem(item.key) }
                : item,
            )}
          />
        ))}
      <SettingsSection
        items={[
          withoutAccount
            ? {
                key: 'deletePhoneData',
                label: t('withoutAccount.deleteData'),
                type: 'action',
                onPress: deletePhoneData,
                testID: profileTestIDs.deletePhoneDataRow,
              }
            : {
                key: 'logout',
                label: t('profile.labels.logout'),
                type: 'action',
                onPress: handleLogout,
                testID: profileTestIDs.logoutRow,
              },
        ]}
      />
      {BiometricModal}
    </SubScreen>
  );
};
