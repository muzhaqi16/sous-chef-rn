/**
 * The shared-device guarantee: signing out removes the previous person's data.
 *
 * The review that motivated this found two sign-out paths that each cleared a
 * different subset of state, so what survived depended on which one the caller
 * happened to use. The profile screen's button — the one people actually press
 * — used the weaker one, and left the notification inbox, the scanner's recent
 * list and the item-autocomplete suggestions on disk for whoever signed in
 * next.
 *
 * Fixing those three fields is not what this file is for. It enumerates the
 * REAL persistence allowlist and requires every key in it to be either cleared
 * by a session end or named below with a reason. Add a persisted key and this
 * test fails until someone decides which it is — which is the mechanism the
 * original defect existed for lack of, not a list of the fields that were
 * wrong that day.
 *
 * ## What this file cannot see
 *
 * It static-imports the four feature stores below, and importing one is what
 * runs its `registerSessionScopedStore` call — so for the REGISTRY it supplies
 * the very condition it then asserts. That makes it a valid check of the loaded
 * case and no check at all of the unloaded one, which is the case that actually
 * leaked: under Metro's `inlineRequires` a user who never opens the scanner
 * never evaluates its module, so nothing registers and a registration-based
 * reset clears nothing.
 *
 * The unloaded case, and the completeness of the persisted-key list, live in
 * `sessionEndClearsPersistedFeatureStores.test.ts`, which imports none of them.
 */

jest.mock('#native/storage/keychain', () => ({
  clearSessionTokens: jest.fn(() => Promise.resolve()),
  loadSessionTokens: jest.fn(() => Promise.resolve({ status: 'absent' })),
  saveSessionTokens: jest.fn(() => Promise.resolve()),
  clearCredentials: jest.fn(() => Promise.resolve()),
}));

import { useNotificationStore } from '#features/notifications/store/notificationStore';
import { useBarcodeScannerStore } from '#features/barcode/store/barcodeScannerStore';
import { useRecipeCaptureStore } from '#features/recipes/store/recipeCaptureStore';
import {
  catalogFetchedAt,
  catalogFetchKey,
  recordCatalogFetch,
} from '#features/recipes/store/catalogFetchTimes';
import { useOpenedCatalogRecipesStore } from '#features/recipes/store/openedCatalogRecipes';
import {
  recordOpenedSuggestion,
  useOpenedSuggestionsStore,
} from '#features/recipes/store/openedSuggestions';
import {
  updateMadeList,
  useMadeList,
} from '#features/mealPlan/store/madeLists';
import { useOnboardingProgressStore } from '#features/onboarding/store/onboardingProgressStore';
import { addPackage } from '#features/pantry/domain/scanList';
import {
  changeScanList,
  unsavedPackagesNow,
} from '#features/pantry/store/scanListStore';
import { useStorePickerStore } from '#features/catalog/store/storePickerStore';
import {
  useNoteSeenItems,
  useSeenItems,
} from '#features/catalog/store/seenItemsStore';
import { act, renderHook } from '@testing-library/react-native';
import { registeredSessionScopedStores } from '#store/sessionScopedStores';
import { useStore, PERSISTED_KEYS } from '#store';

/**
 * Persisted keys a session end deliberately keeps, each with the reason.
 *
 * The bar is "cannot identify the previous person or show their content to the
 * next one". A key belongs here only if that holds — not merely because
 * clearing it would be inconvenient. The replica's REFERENCE scope meets it
 * too, and is kept (`localReplica.test.ts`).
 */
const KEPT_ON_PURPOSE: Record<string, string> = {
  // Sign-in affordances, scoped per account by design.
  hasStoredCredentials:
    'whether ANY account has biometric credentials enrolled; the credentials ' +
    'are keyed by email and removed for the account signing out',
  // The budget these hold off is the SERVER's, and it is per device, not per
  // account — it does not reset because somebody signed out. Neither key names
  // an account: one is a deadline, the other a count.
  biometricRetryAt:
    'wall-clock deadline for the next device-credential exchange; names no account',
  biometricAttempts:
    'consecutive refusal count behind that deadline; names no account',

  // Keyed by user id: the previous person's entry is unreachable without
  // signing in as them again, and it is what makes onboarding progress and
  // biometric prompt counts resume correctly for that account. Both hold only
  // per-account UI flags — no names, items, or messages.
  userPreferences: 'Record keyed by user id; per-account UI flags only',
  userNavigationStates: 'Record keyed by user id; per-account UI flags only',
  loginCounts: 'Record keyed by user id; a count, and nothing else',
  plannedWeekCounts: 'Record keyed by user id; a count, and nothing else',
  pushAskAnswered:
    'Record keyed by user id; whether the reminder ask was answered, not how',
  pantryChecks:
    'Record keyed by user id; when the pantry question was asked, not the answer',

  // The route-level state machine. Set to 'auth' by the sign-out itself, so it
  // never carries a signed-in route forward.
  navigationState: "reset to 'auth' by the sign-out itself",

  // A consent decision about telemetry, recorded per device.
  userConsent: 'device-level telemetry consent, not account content',
};

/**
 * A value distinguishable from any legitimate post-sign-out value, planted in
 * every persisted key so "cleared" can be told from "happened to already be
 * empty" — the vacuity trap these checks exist to close.
 */
const MARKER = '__previous-person__';

const plantMarkers = () => {
  const planted: Record<string, unknown> = {};
  for (const key of PERSISTED_KEYS) {
    planted[key] = [MARKER];
  }
  useStore.setState(planted as never);
};

/** Every persisted key still holding the planted marker after a sign-out. */
const keysStillHoldingMarker = (): string[] => {
  const state = useStore.getState() as unknown as Record<string, unknown>;
  return PERSISTED_KEYS.filter(key => {
    const value = state[key];
    return Array.isArray(value) && value[0] === MARKER;
  });
};

describe('a session end leaves no data belonging to the previous person', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('clears every persisted key that is not deliberately kept', async () => {
    plantMarkers();

    await useStore.getState().endSession('signed_out');

    const survivors = keysStillHoldingMarker();
    const unexplained = survivors.filter(key => !(key in KEPT_ON_PURPOSE));

    expect(unexplained).toEqual([]);
  });

  it('clears the personal state a shared device would otherwise show', async () => {
    // The specific fields the review found. Named separately from the sweep
    // above so a regression reads as what it is, rather than as an unclassified
    // new key.
    const seen = renderHook(() => ({
      seen: useSeenItems(),
      note: useNoteSeenItems(),
      madeList: useMadeList('list-1'),
    }));
    await act(async () =>
      seen.result.current.note([{ id: 'i1', as: 'suggestion' }]),
    );
    await act(() =>
      updateMadeList('list-1', () => ({
        lineIds: ['line-1'],
        atHome: [],
        toCheck: [],
        pantryId: null,
        inDoubt: [],
        isCheckOffered: false,
        isPartlyChecked: false,
      })),
    );
    expect(seen.result.current.seen).toHaveLength(1);
    expect(seen.result.current.madeList).toBeDefined();
    useStore.setState({
      selectedHomeId: 'home-1',
      selectedPantryId: 'pantry-1',
      selectedShoppingListId: 'list-1',
      selectedMealPlanId: 'plan-1',
      mealPlanPickedOn: '2026-03-10',
      user: { id: 'u1', email: 'first@example.com' },
    } as never);

    await act(() => useStore.getState().endSession('signed_out'));

    expect(seen.result.current.seen).toEqual([]);
    expect(seen.result.current.madeList).toBeUndefined();
    const state = useStore.getState();
    expect(state.selectedHomeId).toBeNull();
    expect(state.selectedPantryId).toBeNull();
    expect(state.selectedShoppingListId).toBeNull();
    expect(state.selectedMealPlanId).toBeNull();
    expect(state.mealPlanPickedOn).toBeNull();
    expect(state.user).toBeNull();
  });

  // A feature that owns its own store falls outside `PERSISTED_KEYS`, so the
  // marker sweep above cannot reach it. Feature stores register a reset
  // instead; this asserts the registry is wired and that a populated feature
  // store is actually emptied.
  it('clears feature-owned stores, which the persisted-key sweep cannot see', async () => {
    useNotificationStore.getState().noteOpenedFromPush('notif-1');
    expect(useNotificationStore.getState().openedFromPush).toBe('notif-1');

    await useStore.getState().endSession('signed_out');

    expect(useNotificationStore.getState().openedFromPush).toBeNull();
    expect(registeredSessionScopedStores()).toContain('notifications');
  });

  it('resets the scanner; what it found lives in the cache a session end clears', async () => {
    useBarcodeScannerStore.getState().setScanning(true);
    useBarcodeScannerStore.getState().showBottomSheet();

    await useStore.getState().endSession('signed_out');

    expect(useBarcodeScannerStore.getState()).toMatchObject({
      isScanning: false,
      scannerSheetVisible: false,
    });
    expect(registeredSessionScopedStores()).toContain('barcodeScanner');
  });

  it('forgets the recipes this account was capturing', async () => {
    useRecipeCaptureStore.getState().addReading({
      id: 'capture-1',
      source: 'url',
      label: 'example-cooking.com',
      createdAt: new Date().toISOString(),
    });
    useRecipeCaptureStore.getState().settle('capture-1', 'recipe-1');

    await useStore.getState().endSession('signed_out');

    expect(useRecipeCaptureStore.getState()).toMatchObject({
      entries: [],
      held: [],
    });
    expect(registeredSessionScopedStores()).toContain('recipeCaptures');
  });

  it('lets go of the packages this account scanned and did not save', async () => {
    changeScanList('pantry-1', list =>
      addPackage(list, { value: '051500255162', format: 'ean-13' }, 'row-1'),
    );
    expect(unsavedPackagesNow()).toBe(1);

    await useStore.getState().endSession('signed_out');

    expect(unsavedPackagesNow()).toBe(0);
    expect(registeredSessionScopedStores()).toContain('scanLists');
  });

  it("forgets what this account's onboarding did", async () => {
    useOnboardingProgressStore.getState().recordReceiptItems(5);
    useOnboardingProgressStore.getState().recordCooksFor(4);

    await useStore.getState().endSession('signed_out');

    expect(useOnboardingProgressStore.getState()).toMatchObject({
      receiptItems: 0,
      cooksFor: null,
    });
    expect(registeredSessionScopedStores()).toContain('onboardingProgress');
  });

  it('forgets the zip code this account found stores near', async () => {
    useStorePickerStore.getState().setLastZip('15220');
    expect(useStorePickerStore.getState().lastZip).toBe('15220');

    await useStore.getState().endSession('signed_out');

    expect(useStorePickerStore.getState().lastZip).toBeNull();
    expect(registeredSessionScopedStores()).toContain('storePicker');
  });

  it('forgets when this account fetched catalog recipes', async () => {
    const key = catalogFetchKey('randomCatalogRecipes', { first: 25 });
    recordCatalogFetch(key, Date.now());

    await useStore.getState().endSession('signed_out');

    expect(catalogFetchedAt(key)).toBeUndefined();
    expect(registeredSessionScopedStores()).toContain('catalogFetchTimes');
  });

  it('forgets which catalog recipes and suggestions this account opened', async () => {
    useOpenedCatalogRecipesStore.setState({ recipeIds: { 'a:1': 'r1' } });
    await recordOpenedSuggestion(
      { recipeId: 'r1' },
      { surface: 'today', filtered: false },
    );
    expect(useOpenedSuggestionsStore.getState().opened).toHaveLength(1);

    await useStore.getState().endSession('signed_out');

    expect(useOpenedCatalogRecipesStore.getState().recipeIds).toEqual({});
    expect(useOpenedSuggestionsStore.getState().opened).toEqual([]);
    expect(registeredSessionScopedStores()).toEqual(
      expect.arrayContaining(['openedCatalogRecipes', 'openedSuggestions']),
    );
  });

  it('Signing out and back in: what the account was asked stays answered', async () => {
    const asked = {
      pushAskAnswered: { u1: true },
      pantryChecks: { u1: { shownAt: 1, settledAt: 2 } },
    };
    useStore.setState(asked);

    await useStore.getState().endSession('signed_out');

    expect(useStore.getState()).toMatchObject(asked);
  });

  it('every deliberately-kept key is still persisted, so the list cannot rot', () => {
    // A key removed from PERSISTED_KEYS but left here would quietly turn into
    // a stale exemption that outlives its subject — the failure mode this
    // whole change is about.
    const stale = Object.keys(KEPT_ON_PURPOSE).filter(
      key => !(PERSISTED_KEYS as readonly string[]).includes(key),
    );

    expect(stale).toEqual([]);
  });
});
