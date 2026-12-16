/**
 * How this device shows the app: theme, accent, density, text size, contrast,
 * haptics and the tab bar's labels. Its own unencrypted file, which the OS
 * backup carries to a new phone, so nothing secret or an account's goes in;
 * a session end leaves it.
 */
import { create } from 'zustand';
import {
  createJSONStorage,
  subscribeWithSelector,
  type StateStorage,
} from 'zustand/middleware';
import { requirePlatform } from '#platform/install';
import type { AppearanceSettings } from '#platform/ports';
import { DISPLAY_STORAGE_KEY } from './persistedKeys';
import { hydrateWhenStarted, persistStore } from './persistedStores';
import {
  PREFERENCE_DEFAULTS,
  type DensityPreference,
  type FontScalePreference,
  type ThemePreference,
} from './slices/preferenceTypes';

export interface DisplaySettings {
  theme: ThemePreference;
  primaryColorOverride: string | null;
  densityPreference: DensityPreference;
  fontScalePreference: FontScalePreference;
  highContrast: boolean;
  hapticFeedbackEnabled: boolean;
  showNavigationLabels: boolean;
}

/** What the phone asks for now; read again at every launch, never saved. */
interface PhoneDisplay {
  phoneAsksHighContrast: boolean;
}

export interface DisplayActions {
  setTheme: (theme: ThemePreference) => void;
  setPrimaryColorOverride: (color: string | null) => void;
  setDensityPreference: (density: DensityPreference) => void;
  setFontScalePreference: (scale: FontScalePreference) => void;
  setHighContrast: (enabled: boolean) => void;
  setHapticFeedbackEnabled: (enabled: boolean) => void;
  setShowNavigationLabels: (enabled: boolean) => void;
  setPhoneAsksHighContrast: (on: boolean) => void;
}

type DisplayState = DisplaySettings & PhoneDisplay & DisplayActions;

export const DISPLAY_DEFAULTS: DisplaySettings = {
  theme: PREFERENCE_DEFAULTS.theme,
  primaryColorOverride: null,
  densityPreference: PREFERENCE_DEFAULTS.density,
  fontScalePreference: PREFERENCE_DEFAULTS.fontScale,
  highContrast: false,
  hapticFeedbackEnabled: true,
  showNavigationLabels: true,
};

// Synchronous, so the store hydrates as the host starts it, before the root
// store's hydration applies its theme.
const backedUpStorage: StateStorage = {
  getItem: name => requirePlatform('backedUpStore').getString(name) ?? null,
  setItem: (name, value) => {
    requirePlatform('backedUpStore').set(name, value);
  },
  removeItem: name => {
    requirePlatform('backedUpStore').remove(name);
  },
};

// High contrast while the app's switch is on or the phone asks for it.
const appearanceOf = (
  settings: DisplaySettings & PhoneDisplay,
): AppearanceSettings => ({
  primaryColorOverride: settings.primaryColorOverride,
  densityPreference: settings.densityPreference,
  fontScalePreference: settings.fontScalePreference,
  highContrast: settings.highContrast || settings.phoneAsksHighContrast,
});

const persistedOf = ({
  theme,
  primaryColorOverride,
  densityPreference,
  fontScalePreference,
  highContrast,
  hapticFeedbackEnabled,
  showNavigationLabels,
}: DisplayState): DisplaySettings => ({
  theme,
  primaryColorOverride,
  densityPreference,
  fontScalePreference,
  highContrast,
  hapticFeedbackEnabled,
  showNavigationLabels,
});

export const useDisplayStore = create<DisplayState>()(
  subscribeWithSelector(
    persistStore(
      (set, get) => {
        // Applied BEFORE the notification, so a pick shows on the next frame.
        const showAppearance = (
          change: Partial<DisplaySettings & PhoneDisplay>,
        ) => {
          requirePlatform('appearance').apply(
            appearanceOf({ ...get(), ...change }),
          );
        };
        return {
          ...DISPLAY_DEFAULTS,
          phoneAsksHighContrast: false,
          setTheme: theme => {
            requirePlatform('appearance').applyTheme(theme);
            set({ theme });
          },
          setPrimaryColorOverride: primaryColorOverride => {
            showAppearance({ primaryColorOverride });
            set({ primaryColorOverride });
          },
          setDensityPreference: densityPreference => {
            showAppearance({ densityPreference });
            set({ densityPreference });
          },
          setFontScalePreference: fontScalePreference => {
            showAppearance({ fontScalePreference });
            set({ fontScalePreference });
          },
          setHighContrast: highContrast => {
            showAppearance({ highContrast });
            set({ highContrast });
          },
          setHapticFeedbackEnabled: hapticFeedbackEnabled =>
            set({ hapticFeedbackEnabled }),
          setShowNavigationLabels: showNavigationLabels =>
            set({ showNavigationLabels }),
          setPhoneAsksHighContrast: phoneAsksHighContrast => {
            if (get().phoneAsksHighContrast === phoneAsksHighContrast) return;
            showAppearance({ phoneAsksHighContrast });
            set({ phoneAsksHighContrast });
          },
        };
      },
      {
        name: DISPLAY_STORAGE_KEY,
        version: 1,
        storage: createJSONStorage(() => backedUpStorage),
        partialize: persistedOf,
        // Hydrated by `startPersistedStores()`: creating the store reads nothing.
        skipHydration: true,
        // Hydration is synchronous, so the first frame already shows them.
        onRehydrateStorage: () => state => {
          if (!state) return;
          requirePlatform('appearance').applyTheme(state.theme);
          requirePlatform('appearance').apply(appearanceOf(state));
        },
      },
    ),
  ),
);

hydrateWhenStarted(useDisplayStore);
