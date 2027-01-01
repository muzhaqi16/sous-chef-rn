import type { StateCreator } from 'zustand';
import { todayKey } from '#utils/dateUtils';
import type { RootState } from '../index';

/**
 * A join link `useJoinLinkAuthGate` queued for a logged-out visitor, replayed
 * by `useDeepLinkRouter` after sign-in. Held in memory only, never persisted.
 */
export interface DeepLinkAction {
  /** `join_link`: what it opens is the server's to say, asked after sign-in. */
  type: 'join_home' | 'join_list' | 'join_link';
  code: string;
  /** A home join link's `list`: the list the new member opens on. */
  landingListId?: string;
  timestamp: number;
}

interface UserNavigationState {
  /** The device-region currency default has been applied once for this account. */
  currencyDefaultApplied?: boolean;
  biometricDeclinedPermanently?: boolean;
  credentialPromptDeclined?: boolean;
  // User chose "skip for now" on the email verification screen. Lets an
  // unverified account reach the app instead of being parked on a screen it
  // can't leave when the verification email never arrives. Cleared on every
  // interactive login so each new session prompts once more.
  verificationSkipped?: boolean;
}

export interface NavigationState {
  // Selected resources
  selectedHomeId: string | null;
  selectedPantryId: string | null;
  selectedShoppingListId: string | null;
  /** The app put the selected list on screen by itself: nobody opened it. */
  isListShownUnasked: boolean;
  selectedMealPlanId: string | null;
  /** The day the selected plan was picked, as a `LocalDate` key. */
  mealPlanPickedOn: string | null;

  // Home selection ready flag - true when home selection is complete and valid
  // Gates pantry queries to prevent race conditions on first login
  isHomeSelectionReady: boolean;

  // User-specific navigation states
  userNavigationStates: Record<string, UserNavigationState>;

  // Deep link state
  pendingDeepLinkAction: DeepLinkAction | null;

  // Actions
  setSelectedHomeId: (id: string | null) => void;
  setSelectedPantryId: (id: string | null) => void;
  setSelectedShoppingListId: (id: string | null) => void;
  /** Selects the list for a person who has opened none. */
  showListUnasked: (id: string) => void;
  setSelectedMealPlanId: (id: string | null) => void;
  setIsHomeSelectionReady: (value: boolean) => void;
  setHomeAndPantry: (homeId: string | null, pantryId: string | null) => void;
  setUserNavigationState: (
    userId: string,
    state: Partial<UserNavigationState>,
  ) => void;
  getUserNavigationState: (userId: string) => UserNavigationState | null;
  clearUserNavigationState: (userId: string) => void;
  setPendingDeepLinkAction: (action: DeepLinkAction | null) => void;
  clearPendingDeepLinkAction: () => void;
}

const initialNavigationState = {
  selectedHomeId: null,
  selectedPantryId: null,
  selectedShoppingListId: null,
  isListShownUnasked: false,
  selectedMealPlanId: null,
  mealPlanPickedOn: null,
  isHomeSelectionReady: false,
  userNavigationStates: {},
  pendingDeepLinkAction: null,
};

export const createNavigationSlice: StateCreator<
  RootState,
  [['zustand/immer', never]],
  [],
  NavigationState
> = (set, get) => ({
  ...initialNavigationState,

  setSelectedHomeId: id => {
    set(state => {
      state.selectedHomeId = id;
    });
  },

  setSelectedPantryId: id => {
    set(state => {
      state.selectedPantryId = id;
    });
  },

  setSelectedShoppingListId: id => {
    set(state => {
      state.selectedShoppingListId = id;
      state.isListShownUnasked = false;
    });
  },

  showListUnasked: id => {
    set(state => {
      state.selectedShoppingListId = id;
      state.isListShownUnasked = true;
    });
  },

  setSelectedMealPlanId: id => {
    set(state => {
      state.selectedMealPlanId = id;
      state.mealPlanPickedOn = id === null ? null : todayKey();
    });
  },

  // Atomic update for home and pantry to prevent race conditions
  // When switching homes, both values must update in a single re-render
  setHomeAndPantry: (homeId, pantryId) => {
    set(state => {
      state.selectedHomeId = homeId;
      state.selectedPantryId = pantryId;
    });
  },

  setIsHomeSelectionReady: value => {
    set(state => {
      state.isHomeSelectionReady = value;
    });
  },

  setUserNavigationState: (userId, navState) => {
    set(state => {
      state.userNavigationStates[userId] ??= {};
      Object.assign(state.userNavigationStates[userId], navState);
    });
  },

  getUserNavigationState: userId => {
    const state = get();
    return state.userNavigationStates[userId] ?? null;
  },

  clearUserNavigationState: userId => {
    set(state => {
      delete state.userNavigationStates[userId];
    });
  },

  setPendingDeepLinkAction: action => {
    set(state => {
      state.pendingDeepLinkAction = action;
    });
  },

  clearPendingDeepLinkAction: () => {
    set(state => {
      state.pendingDeepLinkAction = null;
    });
  },
});
