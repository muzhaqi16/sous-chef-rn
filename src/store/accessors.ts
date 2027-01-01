import type { MirroredSettings } from '#domain/serverSettings';
import { useStore } from './index';
import { viewerOf } from './slices/authSlice';
import { effectiveUsageConsent } from './slices/telemetrySlice';
import type { PendingTabAdd } from './slices/uiSlice';

// The store OUTSIDE React, by name. Read while rendering, one never re-renders
// when its value changes: a component or hook reads `useAppStore`'s named hooks.
// Each reads when called, never as a module loads.

/** The signed-in account's id; null when no one is signed in. */
export const signedInUserId = (): string | null =>
  useStore.getState().user?.id ?? null;

/** The id of the person using the app, who owns its rows, account or not. */
export const viewerId = (): string | null =>
  viewerOf(useStore.getState())?.id ?? null;

/** The app is in use without an account: its data is only on this phone. */
export const usesWithoutAccount = (): boolean =>
  !!useStore.getState().deviceProfile;

/** Whether usage data may name this device: the answer given, or its default. */
export const usageDataConsented = (): boolean =>
  effectiveUsageConsent(useStore.getState());

/** The account's settings as the store mirrors them. */
export const mirroredSettings = (): MirroredSettings => {
  const {
    isTutorialsEnabled,
    isStoreModeEnabled,
    isBudgetAndPricesEnabled,
    preferredCurrency,
  } = useStore.getState();
  return {
    isTutorialsEnabled,
    isStoreModeEnabled,
    isBudgetAndPricesEnabled,
    preferredCurrency,
  };
};

/** Mirrors the settings given; the others keep their values. */
export const mirrorSettings = (values: Partial<MirroredSettings>): void => {
  useStore.getState().mirrorSettings(values);
};

/** Opens Fix the count for a pantry item, over whatever is on screen. */
export const openFixCount = (pantryItemId: string): void => {
  useStore.getState().setCountBeingFixed(pantryItemId);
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

/** A week of dinners was planned here: how many that makes for the account. */
export const recordPlannedWeek = (userId: string): number => {
  useStore.getState().recordPlannedWeek(userId);
  return useStore.getState().plannedWeekCounts[userId] ?? 0;
};

/** The account answered the ask to turn on expiry pushes: it is not asked again. */
export const answerPushAsk = (userId: string): void => {
  useStore.getState().answerPushAsk(userId);
};

/** The account is shown the pantry check: it is not asked again for a while. */
export const recordPantryCheckShown = (userId: string, at: number): void => {
  useStore.getState().recordPantryCheckShown(userId, at);
};

/** The account answered the pantry check or put it away. */
export const recordPantryCheckSettled = (userId: string, at: number): void => {
  useStore.getState().recordPantryCheckSettled(userId, at);
};

/** When the account was last shown the pantry check; null for never. */
export const pantryCheckShownAt = (userId: string): number | null =>
  useStore.getState().pantryChecks[userId]?.shownAt ?? null;

/** The list the Shopping tab shows; null before one is picked. */
export const selectedShoppingListId = (): string | null =>
  useStore.getState().selectedShoppingListId;

/** The person opened none: the Shopping tab shows no list, or one it chose. */
export const isListShownUnasked = (): boolean => {
  const { selectedShoppingListId: shown, isListShownUnasked: unasked } =
    useStore.getState();
  return shown === null || unasked;
};

/** Shows the list on the Shopping tab. */
export const showShoppingList = (listId: string): void => {
  useStore.getState().setSelectedShoppingListId(listId);
};

/** The plan the Plan tab shows; null before one is picked. */
export const selectedMealPlanId = (): string | null =>
  useStore.getState().selectedMealPlanId;

/** The plan left the device: if it was the one shown, the current plan shows. */
export const unselectMealPlan = (planId: string): void => {
  const store = useStore.getState();
  if (store.selectedMealPlanId === planId) store.setSelectedMealPlanId(null);
};

/** The pantry the app shows; null before one is picked. */
export const selectedPantryId = (): string | null =>
  useStore.getState().selectedPantryId;

/** A scan asked the pantry to open at its top; reading the ask spends it. */
export const takePantryScrollToTop = (): boolean => {
  const store = useStore.getState();
  if (!store.pendingPantryScrollToTop) return false;
  store.setPendingPantryScrollToTop(false);
  return true;
};

/** Records the person's answer: usage data names this device, or does not. */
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
