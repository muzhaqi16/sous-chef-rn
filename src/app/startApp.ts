import { Platform } from 'react-native';
import { startCore } from '#bootstrap/startCore';
import { navigationRef } from '#services/NavigationService';
import { homeTabOnScreen } from '#navigation/homeTabOnScreen';
import { setupGlobalErrorHandler } from '#app/globalErrorHandler';
import { setPushTokenProvider } from '#services/push/pushTokenProvider';
import { nativePushProvider } from '#services/push/nativePushProvider';
import { iosPushProvider } from '#services/push/iosPushProvider';
import { registerMobileSessionHost } from '#app/mobileSessionHost';
import { buildAppClient } from '#app/apolloClient';

let started = false;

/**
 * Starts the app, once per JS context, before its root first renders: the
 * error handlers, the push-token provider, the session host, then the core
 * over the client built here. Android asks for the root again when it
 * recreates the activity, so a second call does nothing.
 */
export function startApp(): void {
  if (started) return;
  started = true;

  // Global JS exception and promise rejection handlers, before any component renders.
  setupGlobalErrorHandler();

  // APNs (no Firebase) on iOS, FCM on Android; with no native module, no token.
  setPushTokenProvider(
    Platform.OS === 'ios' ? iosPushProvider : nativePushProvider,
  );

  // Device registration and the biometric slot, which a session runs on this
  // device beyond the core. Before the first sign-in.
  registerMobileSessionHost();

  // The core's start: its persisted stores and the client's resync triggers
  // (`src/apollo/refetchEvents.ts`); navigation paces the catch-ups, and a
  // resync re-asks only the home tab on screen.
  startCore({
    client: buildAppClient(),
    onNavigation: listener => navigationRef.addListener('state', listener),
    scopeOnScreen: homeTabOnScreen,
  });
}
