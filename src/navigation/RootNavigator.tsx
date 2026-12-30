import React, { Suspense, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { StaticParamList, Theme } from '@react-navigation/native';
import {
  createStaticNavigation,
  DefaultTheme,
  DarkTheme,
} from '@react-navigation/native';
import {
  createNativeStackNavigator,
  createNativeStackScreen,
  type NativeStackNavigationOptions,
} from '@react-navigation/native-stack';
import { StyleSheet } from 'react-native-unistyles';
import {
  useDeviceUpload,
  useIsHydrated,
  useUser,
  usePostLoginState,
  useUsesWithoutAccount,
  useVerificationSkipped,
} from '#store/useAppStore';
import { resolveNavTarget } from '#store/resolveNavTarget';
import type { NavigationState } from '#store/slices/appSlice';
import { SplashScreen } from '#screens/SplashScreen';
import { NotFoundScreen } from '#screens/NotFoundScreen';
import { AuthStack } from './stacks/AuthStack';
import { OnboardingStack } from './stacks/OnboardingStack';
import { HomeTabs } from './stacks/HomeTabs';
import { BarcodeStack } from './stacks/BarcodeStack';
import { ReceiptsStack } from './stacks/ReceiptsStack';
import { NotificationStack } from './stacks/NotificationStack';
import { VerificationGateScreen } from '#features/auth/screens/CodeVerificationScreen';
import { EmailVerificationDeepLinkScreen } from '#features/auth/screens/EmailVerificationDeepLinkScreen';
import { ResetPasswordScreen } from '#features/auth/screens/ResetPasswordScreen';
import { AcceptInvite } from '#features/shoppingList/screens/AcceptInvite';
import { JoinByShareCodeScreen } from '#features/shoppingList/screens/JoinByShareCodeScreen';
import { JoinHomeByCodeScreen } from '#features/home/screens/JoinHomeByCodeScreen';
import { JoinByLinkScreen } from '#features/home/screens/JoinByLinkScreen';
import { pantryDetailScreens } from '#features/pantry/screens/registration';
import { recipeDetailScreens } from '#features/recipes/screens/registration';
import { shoppingListDetailScreens } from '#features/shoppingList/screens/registration';
import { mealPlanDetailScreens } from '#features/mealPlan/screens/registration';
import { profileScreens } from '#features/profile/screens/registration';
import { notificationSettingsScreens } from '#features/notifications/screens/registration';
import { homeManagementScreens } from '#features/home/screens/registration';
import { catalogScreens } from '#features/catalog/screens/registration';

import {
  NavigationErrorBoundary,
  AuthErrorBoundary,
} from '#components/providers/ErrorBoundary';
import {
  topInsetScreenLayout,
  topInsetWith,
  navigatorScreenLayout,
} from '#navigation/layouts/TopInsetLayout';
import { PostLoginBiometricScreen } from '#features/auth/screens/PostLoginBiometricScreen';
import { DeviceUploadScreen } from '#features/auth/screens/DeviceUploadScreen';
import { useDeepLinkRouter } from '#hooks/deepLink/useDeepLinkRouter';
import { useCurrentTheme } from '#hooks/ui/useCurrentTheme';
import { useHoldsUnsavedInput } from '#hooks/ui/useUnsavedInput';
import { useResolvedLanguage } from '#i18n';
import {
  useIsAuth,
  useIsVerification,
  useIsBiometricSetup,
  useIsDeviceUpload,
  useIsOnboarding,
  useIsMainApp,
} from '#hooks/app/useNavigationGuards';
import NavigationService, { navigationRef } from '#services/NavigationService';
import { Telemetry } from '#services/telemetry';
import { NativePerformanceService } from '#services/performance/NativePerformanceService';
import { SousChefLoader } from '#components/atoms/SousChefLoader';
import { motion } from '#theme/motion';
import { rootLinking } from './linking';
import { startTodayClock } from '#services/telemetry/todayReady';
import { composedScreens } from './composedScreens';
import { stackScreenOptions } from './stackScreenOptions';

function RootLayout({ children }: { children: React.ReactNode }) {
  useDeepLinkRouter();
  return <>{children}</>;
}

/** `Home`'s registration: its tabs stay mounted under a pushed screen. */
type KeepsTabsMounted = Record<string, unknown> & {
  options: NativeStackNavigationOptions & { inactiveBehavior: 'none' };
};

const RootStack = createNativeStackNavigator({
  layout: RootLayout,
  screenOptions: ({ theme }) => ({
    ...stackScreenOptions(theme),
    animation: 'slide_from_right',
    animationDuration: motion.timing.STANDARD,
  }),
  groups: {
    Auth: {
      if: useIsAuth,
      screenLayout: ({ children }) => (
        <AuthErrorBoundary>{children}</AuthErrorBoundary>
      ),
      screens: {
        Auth: createNativeStackScreen({ screen: AuthStack }),
      },
    },
    Verification: {
      if: useIsVerification,
      // A per-screen/group layout REPLACES rather than nests a parent one in
      // react-navigation v8, so the inset and the boundary must be one function.
      screenLayout: topInsetWith(AuthErrorBoundary),
      screens: {
        Verification: createNativeStackScreen({
          screen: VerificationGateScreen,
          linking: 'verify/:email?',
        }),
      },
    },
    Onboarding: {
      if: useIsOnboarding,
      screenLayout: ({ children }) => (
        <NavigationErrorBoundary>{children}</NavigationErrorBoundary>
      ),
      screens: {
        Onboarding: createNativeStackScreen({ screen: OnboardingStack }),
      },
    },
    // Its own screen, not a modal over PantryMain, so it sits between auth and the
    // main app. New users enroll inside Onboarding instead.
    BiometricSetup: {
      if: useIsBiometricSetup,
      screenLayout: ({ children }) => (
        <NavigationErrorBoundary>{children}</NavigationErrorBoundary>
      ),
      screens: {
        BiometricSetup: createNativeStackScreen({
          screen: PostLoginBiometricScreen,
          // A gate the app decides to show, never a destination a URL asks for.
          linking: null,
        }),
      },
    },
    // Between sign-in and the account's own data: the phone's rows go first.
    DeviceUpload: {
      if: useIsDeviceUpload,
      screenLayout: topInsetWith(NavigationErrorBoundary),
      screens: {
        DeviceUpload: createNativeStackScreen({
          screen: DeviceUploadScreen,
          linking: null,
        }),
      },
    },
    MainApp: {
      if: useIsMainApp,
      // A nested navigator takes `navigatorScreenLayout`: its screens bring their own.
      screenLayout: topInsetScreenLayout,
      screens: {
        Home: createNativeStackScreen({
          screen: HomeTabs,
          layout: navigatorScreenLayout,
          // Keeps the tab subtree's effects alive under a pushed detail screen
          // instead of re-running every layout effect in one commit on pop. Only
          // bites from the second push down.
          options: { inactiveBehavior: 'none' },
        } satisfies KeepsTabsMounted),
        Barcode: createNativeStackScreen({
          screen: BarcodeStack,
          layout: navigatorScreenLayout,
        }),
        Receipts: createNativeStackScreen({
          screen: ReceiptsStack,
          layout: navigatorScreenLayout,
        }),
        Notifications: createNativeStackScreen({
          screen: NotificationStack,
          layout: navigatorScreenLayout,
        }),
        // Siblings of `Home`, so a pushed detail screen covers the floating tab
        // bar. The object spread keeps `StaticParamList` inference, so `navigate`
        // stays type-checked. One registration per screen, however many tabs reach it.
        ...composedScreens,
        ...pantryDetailScreens,
        ...shoppingListDetailScreens,
        ...recipeDetailScreens,
        ...mealPlanDetailScreens,
        ...profileScreens,
        ...notificationSettingsScreens,
        ...homeManagementScreens,
        ...catalogScreens,
      },
    },
    // Last, so the active conditional group's first screen is the initial route.
    DeepLinks: {
      screenLayout: topInsetScreenLayout,
      screens: {
        EmailVerification: createNativeStackScreen({
          screen: EmailVerificationDeepLinkScreen,
          linking: 'verify-email',
        }),
        ResetPassword: createNativeStackScreen({
          screen: ResetPasswordScreen,
          linking: 'reset-password',
        }),
        AcceptInvitation: createNativeStackScreen({
          screen: AcceptInvite,
          linking: 'accept-invitation',
        }),
        JoinByShareCode: createNativeStackScreen({
          screen: JoinByShareCodeScreen,
          linking: 'join-list/:shareCode',
        }),
        JoinHomeByCode: createNativeStackScreen({
          screen: JoinHomeByCodeScreen,
          linking: 'join-home/:joinCode?',
        }),
        // Resolves the code's type via shareLinkPreview, then replaces itself with
        // the matching join screen.
        JoinByLink: createNativeStackScreen({
          screen: JoinByLinkScreen,
          linking: 'join/:code',
        }),
        // Must be last.
        NotFound: createNativeStackScreen({
          screen: NotFoundScreen,
          linking: '*',
        }),
      },
    },
  },
});

export type RootStackParamList = StaticParamList<typeof RootStack>;

type RootStackType = typeof RootStack;
declare module '@react-navigation/core' {
  interface RootNavigator extends RootStackType {}
}

const StaticNavigation = createStaticNavigation(RootStack);

/**
 * The app's screens, started afresh where they were when the language changes:
 * a screen words dates and units outside React, so one left mounted, as
 * Android leaves it, would keep those it wrote in the old language. A whole
 * new container, since a navigator clears a remounted screen's header. A form
 * holding input not yet saved keeps its screens until it is saved or dropped.
 */
function ScreensInLanguage({ theme }: { theme: Theme }) {
  const language = useResolvedLanguage();
  const holdsInput = useHoldsUnsavedInput();
  const [started, setStarted] = useState<{
    language: string;
    from?: ReturnType<typeof navigationRef.getRootState>;
  }>({ language });
  if (started.language !== language && !holdsInput) {
    setStarted({
      language,
      from: navigationRef.isReady() ? navigationRef.getRootState() : undefined,
    });
  }

  // Each screen once: a gesture or a params-only change names no new one.
  const reported = useRef<string>(undefined);
  const reportScreen = () => {
    const name = navigationRef.getCurrentRoute()?.name;
    if (!name || name === reported.current) return;
    reported.current = name;
    Telemetry.trackScreen(name);
  };

  return (
    <StaticNavigation
      key={started.language}
      ref={navigationRef}
      theme={theme}
      onReady={() => {
        reportScreen();
        NavigationService.flushPendingNavigation();
      }}
      onStateChange={reportScreen}
      linking={rootLinking}
      initialState={started.from}
    />
  );
}

/**
 * States that wait on the user, so `app_fully_drawn_ms` is suppressed for a launch
 * that hits one — the interval would otherwise include however long they took.
 */
const INTERACTIVE_GATES = new Set<NavigationState>([
  'auth',
  'verification',
  'biometric_setup',
  'device_upload',
  'onboarding',
]);

export function Navigation() {
  // The native headers take their colours from React Navigation's `theme` prop.
  const { theme, themeName } = useCurrentTheme();
  const isHydrated = useIsHydrated();
  const user = useUser();
  const { navigationState, postLoginCredentials, setNavigationState } =
    usePostLoginState();
  const verificationSkipped = useVerificationSkipped();
  const withoutAccount = useUsesWithoutAccount();
  const uploading = useDeviceUpload() !== null;

  const hasInitialized = useRef(false);

  // A cold start never enters the post-login biometric gate — only an interactive
  // login sets it — so deriving straight from the user is correct here.
  useEffect(() => {
    if (isHydrated && !hasInitialized.current) {
      hasInitialized.current = true;
      const target = resolveNavTarget({
        user,
        verificationSkipped,
        withoutAccount,
        uploading,
      });

      // THIS launch's target, never the persisted `navigationState`, which
      // holds the PREVIOUS session's screen here; `noteInteractiveGate()` is a
      // one-way latch, so one such read would suppress the metric for good.
      if (INTERACTIVE_GATES.has(target)) {
        NativePerformanceService.noteInteractiveGate();
      }
      if (target === 'main_app') startTodayClock('launch');

      setNavigationState(target);
    }
  }, [
    isHydrated,
    user,
    verificationSkipped,
    withoutAccount,
    uploading,
    setNavigationState,
  ]);

  useEffect(() => {
    if (!isHydrated || !hasInitialized.current) return;
    const target = resolveNavTarget({
      user,
      verificationSkipped,
      withoutAccount,
      uploading,
    });
    // Sign-in opened over the app by a person with no account: it stays until
    // they sign in or go back.
    if (withoutAccount && navigationState === 'auth') return;
    // A user-prop change must not yank a pending post-login gate into main_app:
    // biometric enrollment and the RememberMe prompt own that transition, and
    // setAuth fires before the gate commits.
    if (
      target === 'main_app' &&
      (navigationState === 'biometric_setup' || postLoginCredentials != null)
    ) {
      return;
    }
    setNavigationState(target);
  }, [
    user,
    isHydrated,
    navigationState,
    postLoginCredentials,
    verificationSkipped,
    withoutAccount,
    uploading,
    setNavigationState,
  ]);

  const base = themeName === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: theme.colors.primary,
      background: theme.colors.background,
      card: theme.colors.surface,
      text: theme.colors.textPrimary,
      border: theme.colors.border,
      notification: theme.colors.error,
    },
  };

  if (!isHydrated || navigationState === 'loading') {
    return <SplashScreen />;
  }

  return (
    <NavigationErrorBoundary>
      <Suspense
        fallback={
          <View style={styles.suspenseFallback}>
            <SousChefLoader size="small" showBrand={false} />
          </View>
        }
      >
        <ScreensInLanguage theme={navigationTheme} />
      </Suspense>
    </NavigationErrorBoundary>
  );
}

const styles = StyleSheet.create(theme => ({
  suspenseFallback: {
    flex: 1,
    backgroundColor: theme.colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
}));
