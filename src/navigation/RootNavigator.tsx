import React, { Suspense, useEffect, useRef } from 'react';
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
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import {
  useDeviceUpload,
  useIsHydrated,
  useUser,
  usePostLoginState,
  useUsesWithoutAccount,
  useVerificationSkipped,
} from '#store/useAppStore';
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
        ...pantryDetailScreens,
        ...shoppingListDetailScreens,
        ...recipeDetailScreens,
        ...mealPlanDetailScreens,
        ...profileScreens,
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

/**
 * The state the user and their stored email-verification deferral imply. The
 * post-login `biometric_setup` gate is not derivable from them, so
 * `authService.handleLogin` sets it and the effect below must not clobber it.
 */
function resolveNavTarget(
  user: ReturnType<typeof useUser>,
  verificationSkipped: boolean,
  withoutAccount: boolean,
  uploading: boolean,
): NavigationState {
  if (!user) return 'auth';
  if (uploading) return 'device_upload';
  // No account, so no email to verify.
  if (withoutAccount) return user.isOnboarded ? 'main_app' : 'onboarding';
  // `verificationSkipped` lets an unverified account past this gate; re-opening
  // the verification screen clears it, so this derive agrees with where the user
  // already is in both directions.
  if (!user.isEmailVerified && !verificationSkipped) return 'verification';
  if (!user.isOnboarded) return 'onboarding';
  return 'main_app';
}

export function Navigation() {
  // React Navigation's `theme` prop must be a plain object, so `useUnistyles()` is
  // required. Reads are narrowed to `theme.colors.*` so its Proxy subscriptions
  // fire on color changes only, not on every runtime tick.
  const { theme, rt } = useUnistyles();
  const isHydrated = useIsHydrated();
  const user = useUser();
  const { navigationState, postLoginCredentials, setNavigationState } =
    usePostLoginState();
  const verificationSkipped = useVerificationSkipped();
  const withoutAccount = useUsesWithoutAccount();
  const uploading = useDeviceUpload() !== null;

  // Emits only when the route NAME changes; animation, gesture and params-only
  // state ticks are filtered out.
  useEffect(() => {
    let lastRouteName: string | undefined;
    const unsubscribe = navigationRef.addListener('state', () => {
      if (!navigationRef.isReady()) return;
      const route = navigationRef.getCurrentRoute();
      if (route && route.name !== lastRouteName) {
        lastRouteName = route.name;
        Telemetry.trackScreen(route.name);
      }
    });
    return unsubscribe;
  }, []);

  const hasInitialized = useRef(false);

  // A cold start never enters the post-login biometric gate — only an interactive
  // login sets it — so deriving straight from the user is correct here.
  useEffect(() => {
    if (isHydrated && !hasInitialized.current) {
      hasInitialized.current = true;
      const target = resolveNavTarget(
        user,
        verificationSkipped,
        withoutAccount,
        uploading,
      );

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
    const target = resolveNavTarget(
      user,
      verificationSkipped,
      withoutAccount,
      uploading,
    );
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

  const base = rt.themeName === 'dark' ? DarkTheme : DefaultTheme;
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
        <StaticNavigation
          ref={navigationRef}
          theme={navigationTheme}
          onReady={NavigationService.flushPendingNavigation}
          linking={rootLinking}
        />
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
