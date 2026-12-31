import { useState } from 'react';
import { LogBox } from 'react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { LaunchArguments } from 'react-native-launch-arguments';
import { logger, Environment } from '#utils/environment';
import { signedInUserId } from '#store/accessors';
import { recordStoredCredentials } from '#store/biometricAccessors';
import { enterAppStage } from '#store/navigationAccessors';
import { liveSessionUserId, startSession } from '#store/sessionAccessors';
import { replayTips } from '#entities/account/tutorialProgressData';
import { getApolloClient } from '#apollo/clientRegistry';
import { addPackage, EMPTY_SCAN_LIST } from '#features/pantry/domain/scanList';
import { changeScanList } from '#features/pantry/store/scanListStore';
import { suppressFeatureHintsForE2E } from '#hooks/settings/useFeatureHint';
import { tutorialSession } from '#hooks/app/tutorialSession';
import { HapticService } from '#services/haptic/HapticService';
import { NativePerformanceService } from '#services/performance/NativePerformanceService';
import { MemoryMonitor } from '#services/performance/MemoryMonitor';
import {
  hasCredentials,
  getLastBiometricEmail,
} from '#native/storage/keychain';
import { registerDeviceInBackground } from '#services/device/deviceRegistration';
import type { AuthUserInput } from '#store/slices/authSlice';
import type { StartupHost } from '#bootstrap/startupHost';
import { setChangesNotSavedOpener } from '#apollo/offlineQueue/queueFailureHandler';
import NavigationService from '#services/NavigationService';
import { generateEntityId } from '#utils/generateEntityId';

/** What an end-to-end run's launch arguments asked of this start. */
interface EndToEndFlags {
  backgroundServicesDisabled: boolean;
  telemetryEnabled: boolean;
}

/** The launch argument is harness-supplied JSON; only a user-shaped value is injected. */
function isInjectedUser(value: unknown): value is AuthUserInput {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string'
  );
}

/** A package an end-to-end run scans for a pantry: a simulator has no camera. */
interface InjectedScan {
  pantryId: string;
  barcode: string;
}

function isInjectedScan(value: unknown): value is InjectedScan {
  return (
    typeof value === 'object' &&
    value !== null &&
    'pantryId' in value &&
    typeof value.pantryId === 'string' &&
    'barcode' in value &&
    typeof value.barcode === 'string'
  );
}

/**
 * Reads Detox-injected launch arguments to bypass the login UI in E2E runs.
 * Module-level so the try/catch is safe — the React Compiler does not reach
 * outside hook bodies.
 */
function injectDetoxLaunchArgs(flags: EndToEndFlags): void {
  try {
    // react-native-launch-arguments JSON.parses any value it can, so the
    // detoxUser payload arrives as an object (a plain string on older lib
    // versions) — handle both.
    const args = LaunchArguments.value<{
      detoxServer?: string;
      detoxUserToken?: string;
      detoxRefreshToken?: string;
      detoxUser?: string | Record<string, unknown>;
      detoxDisableBackgroundServices?: string;
      detoxEnableTelemetry?: string;
      /** A guide to run, with this account's tips fresh and tips left on. */
      detoxGuide?: string;
      /** An `InjectedScan`, all its pantry's scan list holds. */
      detoxScan?: unknown;
      /** An e2e run's test proxy in front of the API; a debug build only. */
      detoxApiUrl?: string;
    }>();
    if (args.detoxApiUrl) Environment.overrideApiUrl(args.detoxApiUrl);
    // LogBox overlays the floating tab bar and breaks visibility checks; the
    // feature-hint tutorial dims the screen and swallows taps on a 2s delay.
    if (args.detoxServer) {
      LogBox.ignoreAllLogs();
      // A run that drives a guide needs its tips; every other run hides them.
      if (!args.detoxGuide) suppressFeatureHintsForE2E();
    }
    if (args.detoxUserToken && args.detoxRefreshToken && args.detoxUser) {
      const user: unknown =
        typeof args.detoxUser === 'string'
          ? JSON.parse(args.detoxUser)
          : args.detoxUser;
      if (isInjectedUser(user)) {
        startSession(user, args.detoxUserToken, args.detoxRefreshToken);
        // The root navigator gates on navigationState, which the real login
        // flow sets separately from setAuth — without this the auth group renders.
        enterAppStage('main_app');
        logger.debug('[Detox] Auth injected via launchArgs');
      } else {
        logger.warn(
          '[Detox] detoxUser launch argument is not a user; not injected',
        );
      }
    }
    const client = getApolloClient();
    if (args.detoxServer && args.detoxGuide && signedInUserId() && client) {
      void replayTips(client);
      tutorialSession.startGuide(args.detoxGuide);
      logger.debug('[Detox] Guide started via launchArgs');
    }
    const { detoxScan } = args;
    if (isInjectedScan(detoxScan)) {
      // Stated, not added: strict mode and a reload start the app again.
      changeScanList(detoxScan.pantryId, () =>
        addPackage(
          EMPTY_SCAN_LIST,
          { value: detoxScan.barcode, format: '' },
          generateEntityId(),
        ),
      );
      logger.debug('[Detox] Package scanned via launchArgs');
    }
    if (args.detoxDisableBackgroundServices) {
      flags.backgroundServicesDisabled = true;
      logger.debug('[Detox] Background services disabled for E2E tests');
    }
    // Separate from the flag above: that one stops timers blocking Detox's idle
    // detection, while this keeps the e2e suite — the repo's only deterministic
    // workload — able to produce a measurement. A measuring run passes both.
    if (args.detoxEnableTelemetry) {
      flags.telemetryEnabled = true;
      logger.debug('[Detox] Telemetry kept ON for this E2E run');
    }
  } catch (error) {
    // Loud on purpose, or E2E auth silently degrades to the slow UI login.
    logger.warn('[Detox] Launch-arg injection failed:', error);
  }
}

/**
 * What start-up does on this device beyond the core: an end-to-end run's
 * launch arguments first, then the stored biometric sign-in, haptics, native performance marks, the memory
 * monitor and push registration. One per root mount, which holds the flags an
 * end-to-end run set for `stop` to read.
 */
export function createMobileStartupHost(
  setHasStoredCredentials: (stored: boolean) => void,
): StartupHost {
  const flags: EndToEndFlags = {
    backgroundServicesDisabled: false,
    telemetryEnabled: false,
  };
  // Only a run that disabled background services without asking to keep
  // telemetry goes unmeasured.
  const measures = () =>
    !flags.backgroundServicesDisabled || flags.telemetryEnabled;

  return {
    beforeStart: () => {
      if (Environment.allowsLaunchArgAuth()) injectDetoxLaunchArgs(flags);
      return { telemetry: measures() };
    },
    afterStart: () => {
      setChangesNotSavedOpener(() => {
        NavigationService.navigate('ChangesNotSaved');
      });

      void getLastBiometricEmail().then(email => {
        if (!email) {
          setHasStoredCredentials(false);
          return;
        }
        void hasCredentials(email).then(setHasStoredCredentials);
      });

      requestIdleCallback(() => {
        HapticService.initialize();
        if (measures()) NativePerformanceService.initialize();
        // The monitor's 10 s interval is the app's only repeating timer, which
        // blocks Detox's idle detection even on a measuring run.
        if (!flags.backgroundServicesDisabled && !__DEV__) {
          MemoryMonitor.start();
        }
      });

      if (liveSessionUserId() !== null && !flags.backgroundServicesDisabled) {
        requestIdleCallback(() => registerDeviceInBackground());
      }
    },
    launchProperties: () => ({ theme: UnistylesRuntime.themeName }),
    stop: () => {
      if (measures()) {
        NativePerformanceService.cleanup();
        MemoryMonitor.stop();
      }
    },
  };
}

/** The mobile start-up host, created once for the root's lifetime. */
export function useMobileStartupHost(): StartupHost {
  const [host] = useState(() =>
    createMobileStartupHost(recordStoredCredentials),
  );
  return host;
}
