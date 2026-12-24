import {
  DensityPreference,
  FontScalePreference,
} from '#store/slices/preferenceTypes';
import type { TranslationKey } from '#i18n';
import { MAX_FONT_SCALE } from './type';

/**
 * The single source for each density / font-scale option's runtime multiplier and
 * i18n label key. Keyed by the enum, so adding a member updates both the theme
 * math (`applyAppearance`) and the UI (`AppearanceScreen`) at once.
 */
export const DENSITY_META: Record<
  DensityPreference,
  { multiplier: number; labelKey: TranslationKey<'common'> }
> = {
  [DensityPreference.COMPACT]: {
    multiplier: 0.85,
    labelKey: 'appearance.densityCompact',
  },
  [DensityPreference.COMFORTABLE]: {
    multiplier: 1.0,
    labelKey: 'appearance.densityComfortable',
  },
  [DensityPreference.SPACIOUS]: {
    multiplier: 1.15,
    labelKey: 'appearance.densitySpacious',
  },
};

export const FONT_SCALE_META: Record<
  FontScalePreference,
  { multiplier: number; labelKey: TranslationKey<'common'> }
> = {
  [FontScalePreference.SM]: {
    multiplier: 0.9,
    labelKey: 'appearance.fontSmall',
  },
  [FontScalePreference.MD]: {
    multiplier: 1.0,
    labelKey: 'appearance.fontDefault',
  },
  [FontScalePreference.LG]: {
    multiplier: 1.15,
    labelKey: 'appearance.fontLarge',
  },
  [FontScalePreference.XL]: {
    multiplier: 1.3,
    labelKey: 'appearance.fontExtraLarge',
  },
};

/**
 * How far the phone's text size may still multiply what the app's own already
 * did: the two multiply, and `MAX_FONT_SCALE` bounds their product.
 */
export const fontScaleCeiling = (preference: FontScalePreference): number =>
  MAX_FONT_SCALE / FONT_SCALE_META[preference].multiplier;
