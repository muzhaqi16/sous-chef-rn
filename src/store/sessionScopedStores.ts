/**
 * Feature stores a session end must clear (`SESSION_SCOPED_STATE` reaches only
 * the ROOT store). With `inlineRequires` an unused module never registers, so
 * PERSISTED keys are declared as DATA below and deleted without their module.
 */
import { storage } from '#store/deviceStorage';
import { logger } from '#utils/environment';

type StoreReset = () => void;

const stores = new Map<string, StoreReset>();

/**
 * The `name` each feature store passes to `persistStore`, with what it holds.
 * `persistStore` takes no other key but a kept one, so a persisted store cannot
 * survive sign-out on a shared device unlisted.
 */
const SESSION_SCOPED_PERSISTED = {
  'sous-chef-recipe-captures':
    'features/recipes/store/recipeCaptureStore.ts: captured pages and recipes',
  'sous-chef-catalog-fetch-times':
    'features/recipes/store/catalogFetchTimes.ts: when catalog answers arrived',
  'sous-chef-opened-catalog-recipes':
    'features/recipes/store/openedCatalogRecipes.ts: the catalog recipes opened',
  'sous-chef-opened-suggestions':
    'features/recipes/store/openedSuggestions.ts: the suggested recipes opened',
  'sous-chef-receipt-draft':
    'features/receipts/store/receiptDraftStore.ts: the shop and what was bought',
  // No store reads it: the account records the answer.
  'sous-chef-receipt-photo-consent':
    "a removed store's: this user's receipt-photo answer, until a session end",
  'sous-chef-store-picker':
    'features/catalog/store/storePickerStore.ts: the zip stores were found near',
  'sous-chef-seen-items':
    'features/catalog/store/seenItemsStore.ts: the items searches answered',
  'sous-chef-onboarding-progress':
    'features/onboarding/store/onboardingProgressStore.ts: answers and the step reached',
  'sous-chef-stock-check-entry':
    'features/pantry/store/stockCheckEntryStore.ts: the stacks Not now put away',
  'sous-chef-scan-lists':
    'features/pantry/store/scanListStore.ts: the packages scanned and not saved yet',
  'sous-chef-list-share-offers':
    'features/shoppingList/store/shareOfferStore.ts: the lists offered to share',
  'sous-chef-shopping-trips':
    'features/shoppingList/store/tripStore.ts: the store each list is being shopped at',
  'sous-chef-unsent-events':
    'store/unsentEventsStore.ts: the product events not sent yet, anonymous',
  'sous-chef-made-lists':
    'features/mealPlan/store/madeLists.ts: the food left off lists made from a plan',
};

/** A persisted key a session end deletes. */
export type SessionScopedPersistedKey = keyof typeof SESSION_SCOPED_PERSISTED;

export const SESSION_SCOPED_PERSISTED_KEYS: string[] = Object.keys(
  SESSION_SCOPED_PERSISTED,
);

/** Last write wins, so a hot reload replaces rather than duplicates. */
export const registerSessionScopedStore = (
  name: string,
  reset: StoreReset,
): void => {
  stores.set(name, reset);
};

/**
 * One failure must not skip the rest: a store left populated is the previous
 * person's data on a shared device.
 */
export const resetSessionScopedStores = (): void => {
  for (const [name, reset] of stores) {
    try {
      reset();
    } catch (error) {
      logger.warn(`[sessionScopedStores] "${name}" failed to reset`, error);
    }
  }

  // Independent of the loop above: a store whose module was never evaluated has
  // no registration, but its persisted key is still on disk.
  for (const key of SESSION_SCOPED_PERSISTED_KEYS) {
    try {
      storage.remove(key);
    } catch (error) {
      logger.warn(`[sessionScopedStores] "${key}" failed to clear`, error);
    }
  }
};

/** @internal Test seam: the names currently registered. */
export const registeredSessionScopedStores = (): string[] => [...stores.keys()];
