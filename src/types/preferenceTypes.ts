/** What each appearance setting can be: the ports, the theme and the store read these. */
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

/** The one source of defaults: the store starts at them, the theme falls back to them. */
export const PREFERENCE_DEFAULTS = {
  theme: ThemePreference.SYSTEM,
  density: DensityPreference.COMFORTABLE,
  fontScale: FontScalePreference.MD,
};
