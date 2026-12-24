import { useStoreWithEqualityFn } from 'zustand/traditional';
import { useShallow } from 'zustand/react/shallow';
import type { RootState } from './index';
import { storeApi } from './index';
import { holdsSessionTokens, isSignedIn, viewerOf } from './slices/authSlice';
import type { UserPreferences } from './slices/preferencesSlice';
import { effectiveUsageConsent } from './slices/telemetrySlice';
import {
  isApiOutOfReach,
  isApiUnavailable,
  type UnavailableReason,
  unavailableReasonOf,
} from './slices/networkSlice';
import { hasUploadUnderWay } from './deviceProfile';
import { mirroredFrom, type MirroredSettings } from '#domain/serverSettings';
import {
  useDisplayStore,
  type DisplayActions,
  type DisplaySettings,
} from './displayStore';

/** What the named hooks below are built on: a selection without one gets one here. */
export function useAppStore<T>(
  selector: (state: RootState) => T,
  equalityFn?: (a: T, b: T) => boolean,
): T {
  return useStoreWithEqualityFn(storeApi, selector, equalityFn);
}

const selectUser = (state: RootState) => viewerOf(state);
const selectUserId = (state: RootState) => viewerOf(state)?.id;
const selectAccountUser = (state: RootState) => state.user;
const selectUsesWithoutAccount = (state: RootState) =>
  state.deviceProfile !== null;
const selectUpdateUser = (state: RootState) => state.updateUser;
const selectHasStoredCredentials = (state: RootState) =>
  state.hasStoredCredentials;
const selectHydrated = (state: RootState) => state.isHydrated;
const selectCanAccessDevTools = (state: RootState) =>
  state.user?.canAccessDevTools === true;

const selectSelectedHomeId = (state: RootState) => state.selectedHomeId;
const selectSelectedPantryId = (state: RootState) => state.selectedPantryId;
const selectSelectedShoppingListId = (state: RootState) =>
  state.selectedShoppingListId;
const selectSetSelectedShoppingListId = (state: RootState) =>
  state.setSelectedShoppingListId;
const selectSetSelectedPantryId = (state: RootState) =>
  state.setSelectedPantryId;
const selectSetPendingTabAdd = (state: RootState) => state.setPendingTabAdd;
const selectSetPendingPantryScrollToTop = (state: RootState) =>
  state.setPendingPantryScrollToTop;
const selectPendingTabAdd = (state: RootState) => state.pendingTabAdd;

const selectIsHomeSelectionReady = (state: RootState) =>
  state.isHomeSelectionReady;
const selectSetIsHomeSelectionReady = (state: RootState) =>
  state.setIsHomeSelectionReady;

const selectSetHomeAndPantry = (state: RootState) => state.setHomeAndPantry;

const selectIsOnline = (state: RootState) => state.isOnline;
const selectSetNetworkStatus = (state: RootState) => state.setNetworkStatus;
// With no account nothing waits for a connection, so its loss is no news.
const selectOfflineBannerCause = (state: RootState) =>
  state.deviceProfile ? null : state.offlineBannerCause;
const selectTutorialResetGeneration = (state: RootState) =>
  state.tutorialResetGeneration;
const selectSetUserPreference = (state: RootState) => state.setUserPreference;
const selectClientUpgradeRequired = (state: RootState) =>
  state.clientUpgradeRequired;
const selectPreferredCurrency = (state: RootState) => state.preferredCurrency;

// No one using the app means the auth navigator in the SAME render: the stored
// value only catches up in RootNavigator's effect, and that commit would
// re-render the app's tree with no one in it, un-flattening views as the stack
// animates it out.
const selectNavigationState = (state: RootState) =>
  viewerOf(state) == null && state.navigationState !== 'loading'
    ? 'auth'
    : state.navigationState;

// Plain boolean rather than the nav-state object, so consumers re-render only
// when the "skip for now" flag itself flips.
const selectVerificationSkipped = (state: RootState) => {
  const userId = state.user?.id;
  return userId
    ? state.userNavigationStates[userId]?.verificationSkipped === true
    : false;
};

const selectHasUnverifiedEmail = (state: RootState) =>
  state.user != null && !state.user.isEmailVerified;

const selectShowTutorials = (state: RootState) => state.isTutorialsEnabled;

// Grouped selectors return fresh object literals — always via useShallow.

const selectPostLoginState = (state: RootState) => ({
  navigationState: state.navigationState,
  postLoginCredentials: state.postLoginCredentials,
  setNavigationState: state.setNavigationState,
  setPostLoginCredentials: state.setPostLoginCredentials,
});

const selectPantryState = (state: RootState) => ({
  selectedPantryId: state.selectedPantryId,
  setSelectedPantryId: state.setSelectedPantryId,
  selectedHomeId: state.selectedHomeId,
  setSelectedHomeId: state.setSelectedHomeId,
});

const selectShoppingListState = (state: RootState) => ({
  selectedShoppingListId: state.selectedShoppingListId,
  setSelectedShoppingListId: state.setSelectedShoppingListId,
});

const selectHomeState = (state: RootState) => ({
  selectedHomeId: state.selectedHomeId,
  setSelectedHomeId: state.setSelectedHomeId,
});

const selectNavigationUtils = (state: RootState) => ({
  getUserNavigationState: state.getUserNavigationState,
  setUserNavigationState: state.setUserNavigationState,
  setOnboarded: state.setOnboarded,
});

const selectThemePreferences = (state: DisplaySettings & DisplayActions) => ({
  theme: state.theme,
  setTheme: state.setTheme,
  primaryColorOverride: state.primaryColorOverride,
  densityPreference: state.densityPreference,
  fontScalePreference: state.fontScalePreference,
  highContrast: state.highContrast,
  setPrimaryColorOverride: state.setPrimaryColorOverride,
  setDensityPreference: state.setDensityPreference,
  setFontScalePreference: state.setFontScalePreference,
  setHighContrast: state.setHighContrast,
});

/** The person using the app, who owns its rows: an account, or no account. */
export const useUser = () => useAppStore(selectUser);
export const useUserId = () => useAppStore(selectUserId);
/** The account signed in; null for a person using the app without one. */
export const useAccountUser = () => useAppStore(selectAccountUser);
/** The app is in use without an account: its data is only on this phone. */
export const useUsesWithoutAccount = () =>
  useAppStore(selectUsesWithoutAccount);
/** The phone's rows wait part-way to an account for its next sign-in. */
export const useUploadUnderWay = () => useAppStore(hasUploadUnderWay);
export const useIsSignedIn = () => useAppStore(isSignedIn);
/** Where the phone's own rows stand on their way to the account signed in. */
export const useDeviceUpload = () => useAppStore(state => state.deviceUpload);
export const useUpdateUser = () => useAppStore(selectUpdateUser);
/** Null until a slot check has answered; false once one is proven unusable. */
export const useHasStoredCredentials = () =>
  useAppStore(selectHasStoredCredentials);
export const useSelectedHomeId = () => useAppStore(selectSelectedHomeId);
export const useSelectedPantryId = () => useAppStore(selectSelectedPantryId);
export const useSetSelectedPantryId = () =>
  useAppStore(selectSetSelectedPantryId);
/** Leaves an add for another tab to start once it has focus. */
export const useSetPendingTabAdd = () => useAppStore(selectSetPendingTabAdd);
/** Asks the pantry to scroll to its top when it next shows. */
export const useSetPendingPantryScrollToTop = () =>
  useAppStore(selectSetPendingPantryScrollToTop);
/** The add another tab left for its tab to start. */
export const usePendingTabAdd = () => useAppStore(selectPendingTabAdd);
export const useSelectedShoppingListId = () =>
  useAppStore(selectSelectedShoppingListId);
/** Shows a list in the Shopping tab; null lets the default list show. */
export const useSetSelectedShoppingListId = () =>
  useAppStore(selectSetSelectedShoppingListId);
export const useIsHydrated = () => useAppStore(selectHydrated);
export const useIsOnline = () => useAppStore(selectIsOnline);
/** True when the server cannot be reached: the device is offline or the
 *  reachability breaker is open. The one offline decision for features, reactive
 *  over the predicate `offlineReadLink` gates on, so a screen calls "offline"
 *  what the link did. */
export const useIsApiUnavailable = (): boolean => useAppStore(isApiUnavailable);
/** Why the server cannot be asked, for copy that says so; null when it can. */
export const useUnavailableReason = (): UnavailableReason | null =>
  useAppStore(unavailableReasonOf);
/** No connection, or the API proven down, whether or not there is an account. */
export const useIsApiOutOfReach = (): boolean => useAppStore(isApiOutOfReach);
/** The server refuses this build: nothing works until the user updates. */
export const useIsClientUpgradeRequired = () =>
  useAppStore(selectClientUpgradeRequired);
export const useCanAccessDevTools = () => useAppStore(selectCanAccessDevTools);
export const useIsHomeSelectionReady = () =>
  useAppStore(selectIsHomeSelectionReady);
export const useSetIsHomeSelectionReady = () =>
  useAppStore(selectSetIsHomeSelectionReady);
export const useSetHomeAndPantry = () => useAppStore(selectSetHomeAndPantry);
export const useNavigationState = () => useAppStore(selectNavigationState);
export const useVerificationSkipped = () =>
  useAppStore(selectVerificationSkipped);
export const useHasUnverifiedEmail = () =>
  useAppStore(selectHasUnverifiedEmail);
export const useTheme = () => useDisplayStore(state => state.theme);
export const useFontScalePreference = () =>
  useDisplayStore(state => state.fontScalePreference);
export const useShowNavigationLabels = () =>
  useDisplayStore(state => state.showNavigationLabels);
export const useShowTutorials = () => useAppStore(selectShowTutorials);
/** The account's currency as mirrored; empty until the account says. */
export const useStoredCurrency = () => useAppStore(selectPreferredCurrency);
/** A setting the account keeps, as the store mirrors it (`MIRRORED_SETTINGS`). */
export const useMirroredSetting = <K extends keyof MirroredSettings>(key: K) =>
  useAppStore(state => state[key]);
/** Every mirrored setting, re-rendering only when one of them changes. */
export const useMirroredSettings = () =>
  useAppStore(useShallow((state: RootState) => mirroredFrom(state)));

export const usePostLoginState = () =>
  useAppStore(useShallow(selectPostLoginState));
export const usePantryState = () => useAppStore(useShallow(selectPantryState));
export const useShoppingListState = () =>
  useAppStore(useShallow(selectShoppingListState));
export const useHomeState = () => useAppStore(useShallow(selectHomeState));
export const useNavigationUtils = () =>
  useAppStore(useShallow(selectNavigationUtils));
export const useThemePreferences = () =>
  useDisplayStore(useShallow(selectThemePreferences));

/** The device holds a session's tokens, whether or not its user is known yet. */
export const useHoldsSessionTokens = () => useAppStore(holdsSessionTokens);
/** Feeds the host's connectivity in. */
export const useSetNetworkStatus = () => useAppStore(selectSetNetworkStatus);
/** Why the offline banner shows, held for its minimum-visible window. */
export const useOfflineBannerCause = () =>
  useAppStore(selectOfflineBannerCause);
/** Moves on each "Replay tips". */
export const useTutorialResetGeneration = () =>
  useAppStore(selectTutorialResetGeneration);
/** One of the account's preferences, re-rendering only when it changes. */
export const useStoredUserPreference = <K extends keyof UserPreferences>(
  userId: string | undefined,
  key: K,
) =>
  useAppStore(state =>
    userId ? state.userPreferences[userId]?.[key] : undefined,
  );
export const useSetUserPreference = () => useAppStore(selectSetUserPreference);

/** The account answered the ask to turn on expiry pushes, either way. */
export const usePushAskAnswered = (userId: string | undefined) =>
  useAppStore(state => (userId ? state.pushAskAnswered[userId] : undefined));

/** The plan the Plan tab shows; null lets the current plan show. */
export const useSelectedMealPlanId = () =>
  useAppStore(state => state.selectedMealPlanId);
export const useSetSelectedMealPlanId = () =>
  useAppStore(state => state.setSelectedMealPlanId);

/** Shows a home; its pantry, list and plan are picked apart. */
export const useSetSelectedHomeId = () =>
  useAppStore(state => state.setSelectedHomeId);

/** Leaves a cropped photo for the screen that asked for the crop. */
export const useSetPendingCroppedImage = () =>
  useAppStore(state => state.setPendingCroppedImage);

/** The cropped photo left for this screen, once: taking it clears it. */
export const useTakePendingCroppedImage = () =>
  useAppStore(state => state.takePendingCroppedImage);

/** A sign-in or sign-up is with the server. */
export const useAuthIsLoading = () => useAppStore(state => state.authIsLoading);

/** When a refused stored sign-in may be tried again; past it, at once. */
export const useBiometricHeldUntil = () =>
  useAppStore(state => state.biometricRetryAt);

/** The session holds an access token; a rotation does not change it. */
export const useHasSessionAccessToken = () =>
  useAppStore(state => !!state.accessToken);

/** The token requests carry, each rotation included; null when none is held. */
export const useSessionAccessToken = () =>
  useAppStore(state => state.accessToken);

/** Holds a join link a signed-out visitor opened, for after sign-in. */
export const useSetPendingDeepLinkAction = () =>
  useAppStore(state => state.setPendingDeepLinkAction);

/** A join link held for after sign-in; null when none waits. */
export const usePendingDeepLinkAction = () =>
  useAppStore(state => state.pendingDeepLinkAction);

/** The held join link opened, or went stale. */
export const useClearPendingDeepLinkAction = () =>
  useAppStore(state => state.clearPendingDeepLinkAction);

/** The person keeps haptic feedback on. */
export const useHapticFeedbackOn = () =>
  useDisplayStore(state => state.hapticFeedbackEnabled);

/** Records whether the phone asks for higher contrast. */
export const useSetPhoneAsksHighContrast = () =>
  useDisplayStore(state => state.setPhoneAsksHighContrast);

/** Whether usage data may name this device: the answer given, or its default. */
export const useUsageDataConsent = () => useAppStore(effectiveUsageConsent);

/** This device needs an answer on usage data, and has none yet. */
export const useUsageDataUnanswered = () =>
  useAppStore(
    state =>
      state.isHydrated &&
      state.usageOptInRequired &&
      state.userConsent === null,
  );

/** Core data has loaded app-wide, so reference data may warm. */
/** When the held brands were fetched; null when they are due again. */
