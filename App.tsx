import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { ApolloProvider } from '@apollo/client/react';
import { appClient } from '#app/apolloClient';
import { useCoreReady } from '#bootstrap/useCoreReady';
import { Navigation } from '#navigation/RootNavigator';
import { SplashScreen } from '#screens/SplashScreen';
import { ToastProvider } from '#components/molecules/Toast';
import { OfflineTransitionAnnouncer } from '#components/atoms/OfflineTransitionAnnouncer';
import { ThemedStatusBar } from '#components/atoms/ThemedStatusBar';
import { AppErrorBoundary } from '#components/providers/ErrorBoundary';
import { useAppLifecycle } from '#app/useAppLifecycle';
import { UpdateRequiredGate } from '#app/UpdateRequiredGate';
import { NotificationProvider } from '#features/notifications/components/NotificationProvider';
import { AlertProvider } from '#components/providers/AlertProvider';
import { CoreDataProvider } from '#bootstrap/CoreDataProvider';
import { OwedAccountSetup } from '#features/onboarding/ui/OwedAccountSetup';
import { FixCountSheet } from '#features/pantry/components/modals/FixCountSheet';
import { UsageConsentPrompt } from '#features/profile/ui/UsageConsentPrompt';
import { FieldRendererProvider } from '#components/molecules/fieldRenderers';
import { catalogFieldRenderers } from '#features/catalog/ui/catalogFieldRenderers';
import { CoreSubscriptionProvider } from '#bootstrap/CoreSubscriptionProvider';
import {
  OverlayBackdropProvider,
  GlobalBackdrop,
  BackdropCoveredView,
} from '#components/providers/OverlayBackdropProvider';
import { KeyboardProvider } from 'react-native-keyboard-controller';

/** The app's root, over the client `startApp` built before its first render. */
const App = () => {
  // Restores the persisted cache once storage is ready, before ApolloProvider
  // below mounts and any query runs.
  const isReady = useCoreReady();
  useAppLifecycle();

  if (!isReady) {
    return <SplashScreen />;
  }

  return (
    <AppErrorBoundary>
      {/* By default GestureHandlerRootView applies flex: 1, do not set style on it */}
      <GestureHandlerRootView>
        <KeyboardProvider>
          <ApolloProvider client={appClient()}>
            {/* Which named form fields exist is an app decision, not the form
                renderer's — see `#components/molecules/fieldRenderers`. */}
            <FieldRendererProvider renderers={catalogFieldRenderers}>
              <CoreDataProvider>
                <CoreSubscriptionProvider>
                  <SafeAreaProvider initialMetrics={initialWindowMetrics}>
                    <OverlayBackdropProvider>
                      <BottomSheetModalProvider>
                        {/* Render order matters for stacking (no zIndex used):
                        1. App content. The top safe-area inset is NOT applied
                           here — it's applied per screen via `TopInsetLayout`
                           (so screens like Recipe Detail can draw their hero
                           edge-to-edge behind the status bar). The offline
                           indicator is `OfflineStatusPill`, rendered inline in
                           each screen's header — nothing global occupies the
                           top inset.
                        1b. UpdateRequiredGate - draws its dialog over the app
                            content once the server refuses this build. In the
                            tree, so a native-stack modal or an alert covers it
                            until closed; a native Modal there would be lost.
                        1c. UsageConsentPrompt - inside that gate, so a required
                            update stays in front of it.
                        2. OfflineTransitionAnnouncer - renders null; reads the
                           offline/online transition to a screen reader once.
                        2b. OwedAccountSetup - renders null; finishes a setup
                            onboarding went past offline.
                        2c. FixCountSheet - a portal, opened from any screen or
                            from the message after a change to stock
                        3. GlobalBackdrop - covers everything including status bar
                        3b. ToastProvider - a LEAF, mounted last so the toast is
                            last in the native order; it exposes no context, so
                            nothing needs to sit inside it
                        4. BottomSheetModal portals (including ActionTray) render on top via @gorhom/bottom-sheet */}
                        <ThemedStatusBar />
                        <BackdropCoveredView style={styles.container}>
                          <UpdateRequiredGate>
                            <UsageConsentPrompt>
                              <AlertProvider>
                                <NotificationProvider>
                                  <Navigation />
                                </NotificationProvider>
                              </AlertProvider>
                            </UsageConsentPrompt>
                          </UpdateRequiredGate>
                          <OfflineTransitionAnnouncer />
                          <OwedAccountSetup />
                        </BackdropCoveredView>
                        <FixCountSheet />
                        <GlobalBackdrop />
                        {/* Last, so the card composites above every screen's
                            header — including the ones on liquid glass. */}
                        <ToastProvider />
                      </BottomSheetModalProvider>
                    </OverlayBackdropProvider>
                  </SafeAreaProvider>
                </CoreSubscriptionProvider>
              </CoreDataProvider>
            </FieldRendererProvider>
          </ApolloProvider>
        </KeyboardProvider>
      </GestureHandlerRootView>
    </AppErrorBoundary>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});

export default App;
