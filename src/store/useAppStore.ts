import { useStoreWithEqualityFn } from 'zustand/traditional';
import { useShallow } from 'zustand/react/shallow';
import type { RootState } from './index';
import { storeApi } from './index';
import { selectUnitsFetchedAt } from './slices/appSlice';
import { holdsSessionTokens, isSignedIn } from './slices/authSlice';
import type { UserPreferences } from './slices/preferencesSlice';
import { isApiUnavailable } from './slices/networkSlice';
import type { TipFact } from './slices/tutorialSlice';
import { mirroredFrom, type MirroredSettings } from '#domain/serverSettings';

/** Core store hook. Prefer the named hooks below; use this for one-offs. */
export function useAppStore<T>(
  selector: (state: RootState) => T,
  equalityFn?: (a: T, b: T) => boolean,
): T {
  return useStoreWithEqualityFn(storeApi, selector, equalityFn);
}

const selectUser = (state: RootState) => state.user;
const selectUserId = (state: RootState) => state.user?.id;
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
const selectSetIsPantryQueryComplete = (state: RootState) =>
  state.setIsPantryQueryComplete;
const selectIsPantryQueryComplete = (state: RootState) =>
  state.isPantryQueryComplete;

const selectSetHomeAndPantry = (state: RootState) => state.setHomeAndPantry;

const selectIsOnline = (state: RootState) => state.isOnline;
const selectSetNetworkStatus = (state: RootState) => state.setNetworkStatus;
const selectOfflineBannerCause = (state: RootState) => state.offlineBannerCause;
const selectTutorialResetGeneration = (state: RootState) =>
  state.tutorialResetGeneration;
const selectSetUserPreference = (state: RootState) => state.setUserPreference;
const selectResetUserPreferences = (state: RootState) =>
  state.resetUserPreferences;
const selectClientUpgradeRequired = (state: RootState) =>
  state.clientUpgradeRequired;
const selectCachedUnits = (state: RootState) => state.cachedUnits;
const selectCachedCategories = (state: RootState) => state.cachedCategories;
const selectCachedBrands = (state: RootState) => state.cachedBrands;
const selectCachedItemSuggestions = (state: RootState) =>
  state.cachedItemSuggestions;
const selectAddCachedItemSuggestions = (state: RootState) =>
  state.addCachedItemSuggestions;
const selectPreferredCurrency = (state: RootState) => state.preferredCurrency;
const selectCurrencyDecimals = (state: RootState) => state.currencyDecimals;

// No user means the auth navigator in the SAME render: the stored value only
// catches up in RootNavigator's effect, and that commit would re-render the
// signed-in tree signed-out, un-flattening views as the stack animates it out.
const selectNavigationState = (state: RootState) =>
  state.user == null && state.navigationState !== 'loading'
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
  state.user != null && !state.user.emailVerified;

const selectTheme = (state: RootState) => state.theme;
const selectShowNavigationLabels = (state: RootState) =>
  state.showNavigationLabels;
const selectShowTutorials = (state: RootState) => state.showTutorials;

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

const selectPantrySort = (state: RootState) => ({
  pantrySortOption: state.pantrySortOption,
  pantrySortDirection: state.pantrySortDirection,
});

const selectHomeState = (state: RootState) => ({
  selectedHomeId: state.selectedHomeId,
  setSelectedHomeId: state.setSelectedHomeId,
});

const selectPreferences = (state: RootState) => ({
  theme: state.theme,
  language: state.language,
  setTheme: state.setTheme,
  setLanguage: state.setLanguage,
});

const selectNavigationUtils = (state: RootState) => ({
  getUserNavigationState: state.getUserNavigationState,
  setUserNavigationState: state.setUserNavigationState,
  setOnboarded: state.setOnboarded,
});

const selectThemePreferences = (state: RootState) => ({
  primaryColorOverride: state.primaryColorOverride,
  densityPreference: state.densityPreference,
  fontScalePreference: state.fontScalePreference,
  highContrast: state.highContrast,
  setPrimaryColorOverride: state.setPrimaryColorOverride,
  setDensityPreference: state.setDensityPreference,
  setFontScalePreference: state.setFontScalePreference,
  setHighContrast: state.setHighContrast,
});

export const useUser = () => useAppStore(selectUser);
export const useUserId = () => useAppStore(selectUserId);
export const useIsSignedIn = () => useAppStore(isSignedIn);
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
/** The server refuses this build: nothing works until the user updates. */
export const useIsClientUpgradeRequired = () =>
  useAppStore(selectClientUpgradeRequired);
/** The units held on the device for offline autocomplete and lookups. */
export const useCachedUnits = () => useAppStore(selectCachedUnits);
/** When the held units were fetched; null when they are due again. */
export const useUnitsFetchedAt = () => useAppStore(selectUnitsFetchedAt);
export const useCachedCategories = () => useAppStore(selectCachedCategories);
/** The brands held on the device for offline autocomplete. */
export const useCachedBrands = () => useAppStore(selectCachedBrands);
export const useCachedItemSuggestions = () =>
  useAppStore(selectCachedItemSuggestions);
export const useAddCachedItemSuggestions = () =>
  useAppStore(selectAddCachedItemSuggestions);
export const useCanAccessDevTools = () => useAppStore(selectCanAccessDevTools);
export const useIsHomeSelectionReady = () =>
  useAppStore(selectIsHomeSelectionReady);
export const useSetIsHomeSelectionReady = () =>
  useAppStore(selectSetIsHomeSelectionReady);
export const useSetIsPantryQueryComplete = () =>
  useAppStore(selectSetIsPantryQueryComplete);
export const useIsPantryQueryComplete = () =>
  useAppStore(selectIsPantryQueryComplete);
export const useSetHomeAndPantry = () => useAppStore(selectSetHomeAndPantry);
export const useNavigationState = () => useAppStore(selectNavigationState);
export const useVerificationSkipped = () =>
  useAppStore(selectVerificationSkipped);
export const useHasUnverifiedEmail = () =>
  useAppStore(selectHasUnverifiedEmail);
export const useTheme = () => useAppStore(selectTheme);
export const useShowNavigationLabels = () =>
  useAppStore(selectShowNavigationLabels);
export const useShowTutorials = () => useAppStore(selectShowTutorials);
/** The account's currency as mirrored; empty until the account says. */
export const useStoredCurrency = () => useAppStore(selectPreferredCurrency);
/** Each currency's `decimalPlaces`, once the device holds the table. */
export const useCurrencyDecimalPlaces = () =>
  useAppStore(selectCurrencyDecimals);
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
/** How the pantry's rows are ordered. */
export const usePantrySort = () => useAppStore(useShallow(selectPantrySort));
export const usePreferences = () => useAppStore(useShallow(selectPreferences));
export const useNavigationUtils = () =>
  useAppStore(useShallow(selectNavigationUtils));
export const useThemePreferences = () =>
  useAppStore(useShallow(selectThemePreferences));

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
/** The account met its tours on another device before its first sign-in here. */
export const useToursMetElsewhere = (userId: string | undefined) =>
  useAppStore(state =>
    userId ? state.toursMetElsewhere[userId] === true : false,
  );
/** When the account's last unasked prompt showed, on any session. */
export const useLastUnpromptedTipAt = (userId: string | undefined) =>
  useAppStore(state =>
    userId ? state.lastUnpromptedTipAt[userId] : undefined,
  );
/** The account's own preferences; undefined until it sets one. */
export const useStoredUserPreferences = (userId: string | undefined) =>
  useAppStore(state => (userId ? state.userPreferences[userId] : undefined));
/** One of the account's preferences, re-rendering only when it changes. */
export const useStoredUserPreference = <K extends keyof UserPreferences>(
  userId: string | undefined,
  key: K,
) =>
  useAppStore(state =>
    userId ? state.userPreferences[userId]?.[key] : undefined,
  );
export const useSetUserPreference = () => useAppStore(selectSetUserPreference);
export const useResetUserPreferences = () =>
  useAppStore(selectResetUserPreferences);

/** The account answered the ask to turn on expiry pushes, either way. */
export const usePushAskAnswered = (userId: string | undefined) =>
  useAppStore(state => (userId ? state.pushAskAnswered[userId] : undefined));

/** The plan the Plan tab shows; null lets the current plan show. */
export const useSelectedMealPlanId = () =>
  useAppStore(state => state.selectedMealPlanId);
export const useSetSelectedMealPlanId = () =>
  useAppStore(state => state.setSelectedMealPlanId);
/** What the account's Getting started card holds on this device. */
export const useGettingStartedRecord = (userId: string | undefined) =>
  useAppStore(state => (userId ? state.gettingStarted[userId] : undefined));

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

/** The signed-in account has done `fact`. */
export const useTipFactNoted = (fact: TipFact) =>
  useAppStore(state => {
    const userId = state.user?.id;
    return !!userId && (state.tipFacts[userId] ?? []).includes(fact);
  });

/** The person keeps haptic feedback on. */
export const useHapticFeedbackOn = () =>
  useAppStore(state => state.hapticFeedbackEnabled);

/** Whether the person shares usage data; null until asked. */
export const useUsageDataConsent = () =>
  useAppStore(state => state.userConsent);

/** Core data has loaded app-wide, so reference data may warm. */
export const useHasInitializedHomeData = () =>
  useAppStore(state => state.hasInitializedHomeData);
/** When the held categories were fetched; null when they are due again. */
export const useCategoriesFetchedAt = () =>
  useAppStore(state => state.lastCategoriesFetchedAt);
/** When the held brands were fetched; null when they are due again. */
export const useBrandsFetchedAt = () =>
  useAppStore(state => state.lastBrandsFetchedAt);
