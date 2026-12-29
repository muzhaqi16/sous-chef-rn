import { DataStateView } from '#components/organisms/DataStateView';
import React, { useState, useEffect } from 'react';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { logger } from '#utils/environment';
import {
  useAccountUser,
  useNavigationUtils,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import { authService } from '#services/authService';
import { biometricService } from '#services/biometric/deviceCredential';
import type { SettingItem } from '#components/organisms/SettingRow';

import {
  PROFILE_SETTINGS_CONFIG,
  settingSectionsFor,
  type SettingItemConfig,
} from './settingsConfig';
import { SUPPORTED_LANGUAGES } from '#i18n/config';
import { BiometricSetupModal } from '#features/profile/components/BiometricSetupModal';
import { authoritativeBiometryName } from '#components/organisms/biometric/biometryLabel';
import { errorService } from '#services/errorService';
import { useAuthPreferences } from '#hooks/auth/useAuthPreferences';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { unsavedPackagesNow } from '#features/pantry/store/scanListStore';
import { useCurrencyPreference } from '#features/profile/hooks/useCurrencyPreference';
import { useLanguagePreference } from '#features/profile/hooks/useLanguagePreference';
import { destructiveConfirm } from '#services/destructiveConfirm';

/**
 * Builds the profile screen's setting rows. Takes no profile — every row here
 * navigates, toggles biometrics, changes language or signs out; the rows that
 * render UserProfile fields live in PersonalInformationScreen.
 */
export const useConfigurableSettings = () => {
  const { t } = useTranslation('profile');
  const user = useAccountUser();
  const withoutAccount = useUsesWithoutAccount();
  const { getUserNavigationState } = useNavigationUtils();
  const {
    toPersonalInformation,
    toNotificationSettings,
    toDietaryProfile,
    toAppSettings,
    toDataSources,
    toMyReports,
    toBrandLists,
    toAppearance,
    toDebugInfo,
    toPerformanceDashboard,
    toChangePassword,
  } = useAppNavigation();
  const { language, picksInApp, selectLanguage, openPhoneSettings } =
    useLanguagePreference();
  const {
    preferredCurrency,
    currentLabel: currencyLabel,
    options: currencyOptions,
    optionsState: currencyOptionsState,
    retryOptions: retryCurrencyOptions,
    selectCurrency,
  } = useCurrencyPreference();
  const { checkStoredCredentials, getBiometricInfo } = biometricService;
  const { markBiometricEnabled } = useAuthPreferences();

  // Biometric state
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricType, setBiometricType] = useState<string | null>(null);
  const [biometricLoading, setBiometricLoading] = useState(!!user?.email);

  // Load biometric info on mount
  useEffect(() => {
    if (!user?.email) return;

    const loadBiometricInfo = async () => {
      setBiometricLoading(true);

      // The try body stays plain statements — a `&&`/`?.`/ternary inside a try
      // makes the React Compiler bail out of this whole hook.
      const email = user.email;
      let loaded:
        | [Awaited<ReturnType<typeof getBiometricInfo>>, boolean]
        | undefined;
      try {
        loaded = await Promise.all([
          getBiometricInfo(),
          checkStoredCredentials(email),
        ]);
      } catch (error) {
        // Leaving `loaded` undefined keeps the biometric flags at their
        // defaults — an unreadable keychain must not present biometrics as
        // available.
        errorService.reportError(error, {
          operation: 'Error loading biometric info',
        });
      }

      if (loaded) {
        const [biometricInfo, hasCredentials] = loaded;
        setBiometricAvailable(biometricInfo.isAvailable);
        setBiometricType(biometricInfo.biometryType);
        setBiometricEnabled(hasCredentials && biometricInfo.isAvailable);
      }

      setBiometricLoading(false);
    };

    void loadBiometricInfo();
  }, [user?.email, getBiometricInfo, checkStoredCredentials]);

  // BiometricSetupModal state
  const [showBiometricModal, setShowBiometricModal] = useState(false);

  const handleBiometricModalComplete = async (enabled: boolean) => {
    setShowBiometricModal(false);
    if (enabled) {
      setBiometricEnabled(true);
      markBiometricEnabled();
    } else {
      // Ensure the toggle reflects the current state if setup failed/cancelled
      const hasCredentials = await checkStoredCredentials(user?.email);
      setBiometricEnabled(hasCredentials && biometricAvailable);
    }
  };

  const disableBiometrics = async () => {
    const email = user?.email;
    try {
      if (email) {
        // An unread false flips the toggle over a slot still there to be
        // offered next launch.
        const removed = await biometricService.forgetStoredSignIn(email);
        if (!removed) {
          alertService.alert(t('labels.error'), t('biometrics.disableFailed'));
          return;
        }
        setBiometricEnabled(false);
      }
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Failed to disable biometric authentication',
      });
      alertService.alert(t('labels.error'), t('biometrics.disableFailed'));
    }
  };

  const createSettingItem = (config: SettingItemConfig): SettingItem => {
    // Row ids are assigned by `ProfileScreen`, beside the handlers it wires.
    const base = { key: config.key, label: t(config.labelKey) };

    // Map configuration keys to actual implementation
    switch (config.key) {
      // The personal-information fields (firstName, gender, bio, …) belong
      // to PERSONAL_INFO_CONFIG, which PersonalInformationScreen renders with its
      // own builder; this hook only ever sees PROFILE_SETTINGS_CONFIG.

      case 'language':
        if (!picksInApp) {
          return {
            ...base,
            type: 'navigation',
            subtitle: SUPPORTED_LANGUAGES.find(
              option => option.value === language,
            )?.label,
            onPress: openPhoneSettings,
          };
        }
        if (config.type === 'modal') {
          return {
            ...base,
            type: 'modal',
            // Unpicked, the app follows the device: show what it is in.
            value: language,
            options: [...SUPPORTED_LANGUAGES],
            onSave: (v: string) => {
              selectLanguage(v);
            },
          };
        }
        break;

      case 'currency':
        if (config.type === 'modal') {
          return {
            ...base,
            type: 'modal',
            value: preferredCurrency,
            valueLabel: currencyLabel,
            subtitle: t('settings.currencySubtitle'),
            options: currencyOptions,
            unavailable:
              currencyOptionsState === 'error' ||
              currencyOptionsState === 'offline' ? (
                <DataStateView
                  state={currencyOptionsState}
                  onRetry={retryCurrencyOptions}
                />
              ) : undefined,
            onSave: selectCurrency,
          };
        }
        break;

      // Security Settings
      case 'biometricAuthentication':
        if (config.type === 'switch') {
          const navState = user?.id ? getUserNavigationState(user.id) : null;
          const wasDeclined = navState?.biometricDeclinedPermanently;

          let subtitle: string;
          // The device's sensor name is trusted only where the platform has
          // one sensor, else it may not name the reader the prompt accepts. It
          // stays untranslated: the sentence around it carries the locale.
          const method =
            authoritativeBiometryName(biometricType) ??
            t('biometrics.genericMethod');
          if (biometricLoading) {
            subtitle = t('biometrics.checkingAvailability');
          } else if (!biometricAvailable) {
            subtitle = t('biometrics.notAvailable');
          } else if (wasDeclined && !biometricEnabled) {
            subtitle = t('biometrics.tapToEnable', { method });
          } else {
            subtitle = t('biometrics.useToLogin', { method });
          }

          return {
            ...base,
            type: 'switch',
            value: biometricEnabled,
            disabled: biometricLoading || !biometricAvailable,
            subtitle,
            onPress: () => {
              if (!biometricAvailable) return;

              if (!biometricEnabled) {
                setShowBiometricModal(true);
              } else {
                alertService.alert(
                  t('biometrics.disableTitle'),
                  t('biometrics.disableBody'),
                  destructiveConfirm(t('biometrics.disable'), () => {
                    void disableBiometrics();
                  }),
                );
              }
            },
          };
        }
        break;

      // Navigation items: each row carries its own destination.
      case 'personalInformation':
        return { ...base, type: 'navigation', onPress: toPersonalInformation };
      case 'notifications':
        return { ...base, type: 'navigation', onPress: toNotificationSettings };
      case 'dietaryProfile':
        return { ...base, type: 'navigation', onPress: toDietaryProfile };
      case 'appSettings':
        return { ...base, type: 'navigation', onPress: toAppSettings };
      case 'dataSources':
        return { ...base, type: 'navigation', onPress: toDataSources };
      case 'myReports':
        return { ...base, type: 'navigation', onPress: toMyReports };
      case 'brandLists':
        return { ...base, type: 'navigation', onPress: toBrandLists };
      case 'appearance':
        return { ...base, type: 'navigation', onPress: toAppearance };
      case 'debugInfo':
        return { ...base, type: 'navigation', onPress: toDebugInfo };
      case 'performanceDashboard':
        return { ...base, type: 'navigation', onPress: toPerformanceDashboard };
      case 'changePassword':
        return { ...base, type: 'navigation', onPress: toChangePassword };

      default:
        logger.warn(`Unhandled setting key: ${config.key}`);
    }

    // An unknown key shows its label and does nothing.
    return { ...base, type: 'info' };
  };

  const logout = () => {
    // `authService.logout`, never the store's `logout`, which only resets
    // state: no server revoke, no queue owner change, no persisted keys removed.
    const signOut = () => {
      // Keeps the biometric credential: signing back in after a
      // deliberate sign-out is exactly what it exists for, and the
      // refresh-token lineage this revokes cannot serve that.
      void authService.logout({ keepBiometricCredentials: true });
      logger.debug('User logged out');
    };

    // A deliberate sign-out DELETES the queue
    // (`queueManager.onLogout`), so prompt only when there is something
    // to lose; an empty queue stays a one-tap sign-out.
    const pendingCount =
      queueStore.getPendingCount() + queueStore.getRefusedCount();
    const unsavedPackages = unsavedPackagesNow();
    if (pendingCount === 0 && unsavedPackages === 0) {
      signOut();
      return;
    }
    const losses = [
      pendingCount > 0 &&
        t('confirmations.logoutWithPending', { count: pendingCount }),
      unsavedPackages > 0 &&
        t('confirmations.logoutWithScans', { count: unsavedPackages }),
    ].filter(Boolean);

    alertService.alert(
      t('profile.labels.logout'),
      losses.join('\n\n'),
      destructiveConfirm(t('profile.labels.logout'), signOut),
    );
  };

  const sections = (() => {
    return settingSectionsFor(PROFILE_SETTINGS_CONFIG, withoutAccount).map(
      configSection => ({
        // Stable id, independent of the user-visible (translated) title.
        key: configSection.id,
        title: configSection.titleKey ? t(configSection.titleKey) : '',
        items: configSection.items.map(createSettingItem),
      }),
    );
  })();

  const BiometricModal = (
    <BiometricSetupModal
      visible={showBiometricModal}
      onComplete={handleBiometricModalComplete}
      userEmail={user?.email ?? ''}
      mode="settings"
    />
  );

  return {
    sections,
    BiometricModal,
    logout,
  };
};
