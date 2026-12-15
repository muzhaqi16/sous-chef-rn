import type { StateCreator } from 'zustand';
import type { RootState } from '../index';
import {
  MIRRORED_SETTINGS,
  type MirroredSettings,
} from '#domain/serverSettings';

// Per-user preferences (keyed by userId)
export interface UserPreferences {
  /** Onboarding went past setup with the account unread; finish it when read. */
  accountSetupOwed?: boolean;
}

export const defaultUserPreferences: Required<UserPreferences> = {
  accountSetupOwed: false,
};

export interface PreferencesState extends MirroredSettings {
  // Settings the server owns, mirrored so a first paint does not wait on
  // `GetUserSettings` (`MIRRORED_SETTINGS`). The currency is read by every
  // money surface: a row read per list cell would be a watcher per row.
  mirrorSettings: (settings: Partial<MirroredSettings>) => void;
  setPreferredCurrency: (code: string) => void;

  // Per-user preferences
  userPreferences: Record<string, UserPreferences>;
  setUserPreference: (userId: string, prefs: Partial<UserPreferences>) => void;
  getUserPreferences: (userId: string) => UserPreferences;
}

const initialPreferencesState = {
  ...MIRRORED_SETTINGS,
} satisfies Partial<PreferencesState>;

export const createPreferencesSlice: StateCreator<
  RootState,
  [['zustand/immer', never]],
  [],
  PreferencesState
> = (set, get) => ({
  ...initialPreferencesState,
  userPreferences: {},

  mirrorSettings: settings => set(settings),
  setPreferredCurrency: code => set({ preferredCurrency: code }),

  setUserPreference: (userId, prefs) => {
    set(state => {
      const existing = state.userPreferences[userId] ?? {
        ...defaultUserPreferences,
      };
      state.userPreferences[userId] = { ...existing, ...prefs };
    });
  },

  getUserPreferences: userId => {
    return get().userPreferences[userId] ?? defaultUserPreferences;
  },
});
