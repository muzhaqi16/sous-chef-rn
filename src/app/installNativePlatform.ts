import { AccessibilityInfo, AppState, Platform } from 'react-native';
import { getVersion, isEmulatorSync, isTablet } from 'react-native-device-info';
import NetInfo from '@react-native-community/netinfo';
import { installPlatform } from '#platform/install';
import type { AppLifecycleState } from '#platform/ports';
import { generatedEnv } from '#native/generatedEnv';
import { mmkvKeyValueStore } from '#native/storage/keyValueStore';
import { mmkvBackedUpStore } from '#native/storage/backedUpStore';
import { keychainSecureStore } from '#native/storage/secureStore';
import { createSqliteRowDatabase } from '#native/storage/rowDatabase';
import {
  applyAppearanceToRuntime,
  applyThemeToRuntime,
} from '#theme/applyAppearance';
import { preloadImages } from '#components/atoms/CachedImage';
import { alertService } from '#services/alertService';
import { presentNativeAlert } from '#native/nativeAlert';
import { reactNavigationScreenHooks } from '#hooks/navigation/screenHooks';
import { streamedFileParts } from '#native/fileParts';
import { HapticService } from '#services/haptic/HapticService';
import { ReviewPrompt } from '#native/ReviewPrompt';
import { InstallReferrer } from '#native/InstallReferrer';
import { ApproximateLocation } from '#native/ApproximateLocation';
import { AppLanguage } from '#native/AppLanguage';
import { PermissionService } from '#services/permissions/PermissionService';

// `currentState` is typed as any string, and Android reports none until its
// first change: a state the port does not name is 'unknown'.
const lifecycleState = (status: string | null | undefined): AppLifecycleState =>
  status === 'active' || status === 'inactive' || status === 'background'
    ? status
    : 'unknown';

type AccessibilitySettingEvent =
  | 'screenReaderChanged'
  | 'highTextContrastChanged'
  | 'darkerSystemColorsChanged';

/**
 * Reports `read`'s answer soon after, then each `event`; returns the
 * unsubscribe. A change reported before the read answers is the newer state.
 */
const followAccessibilitySetting =
  (event: AccessibilitySettingEvent, read: () => Promise<boolean>) =>
  (listener: (on: boolean) => void): (() => void) => {
    let changed = false;
    let live = true;
    const subscription = AccessibilityInfo.addEventListener(event, on => {
      changed = true;
      listener(on);
    });
    read().then(
      on => {
        if (live && !changed) listener(on);
      },
      () => {},
    );
    return () => {
      live = false;
      subscription.remove();
    };
  };

// Every adapter delegates through an arrow or a getter: Metro's inline requires
// then load each native module at its first use, not during this install,
// which runs before the rest of the app has started.
installPlatform({
  environment: generatedEnv,
  keyValueStore: mmkvKeyValueStore,
  backedUpStore: mmkvBackedUpStore,
  secureStore: keychainSecureStore,
  platformInfo: {
    get os() {
      return Platform.OS === 'ios' ? 'ios' : 'android';
    },
    get appVersion() {
      return getVersion();
    },
    get isEmulator() {
      return isEmulatorSync();
    },
    get isTablet() {
      return isTablet();
    },
  },
  appLifecycle: {
    current: () => lifecycleState(AppState.currentState),
    subscribe: listener => {
      const subscription = AppState.addEventListener('change', status =>
        listener(lifecycleState(status)),
      );
      return () => subscription.remove();
    },
  },
  connectivity: {
    subscribe: listener =>
      NetInfo.addEventListener(state =>
        listener({
          isConnected: state.isConnected,
          isInternetReachable: state.isInternetReachable,
          type: state.type,
        }),
      ),
  },
  appearance: {
    applyTheme: theme => applyThemeToRuntime(theme),
    apply: settings => applyAppearanceToRuntime(settings),
    // Android's high-contrast text; iOS's Increase Contrast.
    subscribeHighContrast: listener =>
      Platform.OS === 'ios'
        ? followAccessibilitySetting('darkerSystemColorsChanged', () =>
            AccessibilityInfo.isDarkerSystemColorsEnabled(),
          )(listener)
        : followAccessibilitySetting('highTextContrastChanged', () =>
            AccessibilityInfo.isHighTextContrastEnabled(),
          )(listener),
  },
  imagePrefetch: { prefetch: uris => preloadImages(uris) },
  haptics: {
    selection: () => HapticService.selection(),
    success: () => HapticService.success(),
    warning: () => HapticService.warning(),
  },
  screenReader: {
    announce: message => AccessibilityInfo.announceForAccessibility(message),
    subscribe: followAccessibilitySetting('screenReaderChanged', () =>
      AccessibilityInfo.isScreenReaderEnabled(),
    ),
    // Android's "Time to take action" setting; iOS answers `ms` itself.
    recommendedTimeout: (ms, listener) => {
      let live = true;
      AccessibilityInfo.getRecommendedTimeoutMillis(ms).then(
        recommended => {
          if (live) listener(Math.max(ms, recommended));
        },
        () => {
          if (live) listener(ms);
        },
      );
      return () => {
        live = false;
      };
    },
  },
  reviewPrompt: { request: () => ReviewPrompt.request() },
  installReferrer: { read: () => InstallReferrer.read() },
  approximateLocation: ApproximateLocation,
  appLanguage: {
    get setsInApp() {
      return Platform.OS === 'android';
    },
    set: tag => AppLanguage.set(tag),
    openSettings: () => {
      void PermissionService.openSettings();
    },
  },
  fileParts: streamedFileParts,
  screen: reactNavigationScreenHooks,
  rowDatabase: createSqliteRowDatabase(() => mmkvKeyValueStore.isRecovery()),
});

// Until AlertProvider mounts and takes over, an alert is the OS's own.
alertService.init(presentNativeAlert);
