import type { MirroredSettings } from '#domain/serverSettings';
import type { AppearanceSettings } from '#platform/ports';
import { useStore } from './index';
import type { PendingTabAdd } from './slices/uiSlice';

// The store OUTSIDE React, by name. Read while rendering, one never re-renders
// when its value changes: a component or hook reads `useAppStore`'s named hooks.
// Each reads when called, never as a module loads.

/** The signed-in account's id; null when no one is signed in. */
export const signedInUserId = (): string | null =>
  useStore.getState().user?.id ?? null;

/** The person declined usage data; null (not asked yet) is no refusal. */
export const isUsageDataDeclined = (): boolean =>
  useStore.getState().userConsent === false;

/** The account's settings as the store mirrors them. */
export const mirroredSettings = (): MirroredSettings => {
  const { showTutorials, storeMode, budgetAndPrices } = useStore.getState();
  return { showTutorials, storeMode, budgetAndPrices };
};

/** Mirrors the settings given; the others keep their values. */
export const mirrorSettings = (values: Partial<MirroredSettings>): void => {
  useStore.getState().mirrorSettings(values);
};

/** The home the app shows; null before one is picked. */
export const selectedHomeId = (): string | null =>
  useStore.getState().selectedHomeId;

/**
 * Shows `homeId` in place of the selected home, and clears every pick that may
 * name what the old one held: its pantry, list and meal plan.
 */
export const replaceSelectedHome = (homeId: string | null): void => {
  const store = useStore.getState();
  store.setSelectedHomeId(homeId);
  store.setSelectedPantryId(null);
  store.setSelectedShoppingListId(null);
  store.setSelectedMealPlanId(null);
};

/** The account's unasked prompt showed at `at`: no other shows this session. */
export const recordUnpromptedTip = (userId: string, at: number): void => {
  useStore.getState().recordUnpromptedTip(userId, at);
};

/** The account answered the ask to turn on expiry pushes: it is not asked again. */
export const answerPushAsk = (userId: string): void => {
  useStore.getState().answerPushAsk(userId);
};

/** The list the Shopping tab shows; null before one is picked. */
export const selectedShoppingListId = (): string | null =>
  useStore.getState().selectedShoppingListId;

/** The plan the Plan tab shows; null before one is picked. */
export const selectedMealPlanId = (): string | null =>
  useStore.getState().selectedMealPlanId;

/** The plan left the device: if it was the one shown, the current plan shows. */
export const unselectMealPlan = (planId: string): void => {
  const store = useStore.getState();
  if (store.selectedMealPlanId === planId) store.setSelectedMealPlanId(null);
};

/** These Getting started items are done for the account; none comes undone. */
export const markGettingStartedDone = (
  userId: string,
  items: string[],
): void => {
  useStore.getState().markGettingStartedDone(userId, items);
};

/** Every Getting started item is done and said so: the card retires. */
export const retireGettingStarted = (userId: string): void => {
  useStore.getState().retireGettingStarted(userId);
};

/** The account put the Getting started card away on this device until Replay tips. */
export const hideGettingStarted = (userId: string): void => {
  useStore.getState().hideGettingStarted(userId);
};

/** The pantry the app shows; null before one is picked. */
export const selectedPantryId = (): string | null =>
  useStore.getState().selectedPantryId;

/** The session can read its data: the reference-data warmers may start. */
export const markHomeDataInitialized = (): void => {
  const store = useStore.getState();
  if (!store.hasInitializedHomeData) store.setHasInitializedHomeData(true);
};

/** A scan asked the pantry to open at its top; reading the ask spends it. */
export const takePantryScrollToTop = (): boolean => {
  const store = useStore.getState();
  if (!store.pendingPantryScrollToTop) return false;
  store.setPendingPantryScrollToTop(false);
  return true;
};

/** Each currency's decimal places, as the server states them, for money shown here. */
export const recordCurrencyDecimals = (
  decimals: Record<string, number>,
): void => {
  useStore.getState().setCurrencyDecimals(decimals);
};

/** The appearance the person chose, as the device holds it now. */
export const storedAppearance = (): AppearanceSettings => {
  const state = useStore.getState();
  return {
    primaryColorOverride: state.primaryColorOverride,
    densityPreference: state.densityPreference,
    fontScalePreference: state.fontScalePreference,
    highContrast: state.highContrast,
  };
};

/** Shows or hides the tab bar's labels. */
export const setNavigationLabelsShown = (shown: boolean): void => {
  useStore.getState().setShowNavigationLabels(shown);
};

/** Records whether the person shares usage data. */
export const recordUsageDataConsent = (consent: boolean): void => {
  useStore.getState().setUserConsent(consent);
};

/** The add a tab was asked to start and has not; null when none waits. */
export const pendingTabAdd = (): PendingTabAdd | null =>
  useStore.getState().pendingTabAdd;

/** Drops the add asked of a tab: it started, or the person left it. */
export const dropPendingTabAdd = (): void => {
  useStore.getState().clearPendingTabAdd();
};
