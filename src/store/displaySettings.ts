import { useShallow } from 'zustand/react/shallow';
import {
  useDisplayStore,
  type DisplayActions,
  type DisplaySettings,
} from './displayStore';

// The display settings by name, in React and outside it. Apart from
// `useAppStore`, so showing text does not load the session's store.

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

export const useTheme = () => useDisplayStore(state => state.theme);
export const useFontScalePreference = () =>
  useDisplayStore(state => state.fontScalePreference);
export const useShowNavigationLabels = () =>
  useDisplayStore(state => state.showNavigationLabels);
export const useNutritionBesideMeals = () =>
  useDisplayStore(state => state.nutritionBesideMeals);
export const useThemePreferences = () =>
  useDisplayStore(useShallow(selectThemePreferences));

/** The person keeps haptic feedback on. */
export const useHapticFeedbackOn = () =>
  useDisplayStore(state => state.hapticFeedbackEnabled);

/** Records whether the phone asks for higher contrast. */
export const useSetPhoneAsksHighContrast = () =>
  useDisplayStore(state => state.setPhoneAsksHighContrast);

/** The person keeps haptic feedback on, read when called. */
export const isHapticFeedbackOn = (): boolean =>
  useDisplayStore.getState().hapticFeedbackEnabled;

/** Turns haptic feedback on or off. */
export const setHapticFeedbackOn = (enabled: boolean): void => {
  useDisplayStore.getState().setHapticFeedbackEnabled(enabled);
};

/** Calls `listener` with the haptic preference each time it changes. */
export const watchHapticFeedback = (
  listener: (enabled: boolean) => void,
): (() => void) =>
  useDisplayStore.subscribe(state => state.hapticFeedbackEnabled, listener);

/** Calls `listener` after each display setting is written and applied. */
export const watchDisplaySettings = (listener: () => void): (() => void) =>
  useDisplayStore.subscribe(listener);

/** Shows or hides the tab bar's labels. */
export const setNavigationLabelsShown = (shown: boolean): void => {
  useDisplayStore.getState().setShowNavigationLabels(shown);
};

/** Stands the Plan tab's nutrition beside the meals, or folds it over them. */
export const setNutritionBesideMeals = (shown: boolean): void => {
  useDisplayStore.getState().setNutritionBesideMeals(shown);
};
