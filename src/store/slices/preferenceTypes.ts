/**
 * Preference enums + defaults, in a leaf module with no imports:
 * `preferencesSlice` and `applyAppearance` form an import cycle, so the runtime
 * enum values must be reachable from either side without an
 * initialization-order crash.
 */
export enum FontScalePreference {
  SM = 'sm',
  MD = 'md',
  LG = 'lg',
  XL = 'xl',
}

export enum DensityPreference {
  COMPACT = 'compact',
  COMFORTABLE = 'comfortable',
  SPACIOUS = 'spacious',
}

export enum ThemePreference {
  LIGHT = 'LIGHT',
  DARK = 'DARK',
  SYSTEM = 'SYSTEM',
}

/**
 * The one source of defaults — read by `initialPreferencesState` and the
 * `applyAppearance` null-fallbacks.
 */
export const PREFERENCE_DEFAULTS = {
  theme: ThemePreference.SYSTEM,
  density: DensityPreference.COMFORTABLE,
  fontScale: FontScalePreference.MD,
};
