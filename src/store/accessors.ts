import type { MirroredSettings } from '#domain/serverSettings';
import { useStore } from './index';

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
