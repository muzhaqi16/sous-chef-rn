import { useWindowDimensions } from 'react-native';
import { useThemePreferences } from '#store/useAppStore';
import { FONT_SCALE_META } from '#theme/foundations/appearanceConfig';
import { MAX_FONT_SCALE } from '#theme/foundations/type';

/**
 * How many times its default size text is drawn: the phone's text size times
 * the app's adjustment, up to the cap the `Text` atom applies.
 */
export function useTextScale(): number {
  const { fontScale } = useWindowDimensions();
  const { fontScalePreference } = useThemePreferences();
  return Math.min(
    fontScale * FONT_SCALE_META[fontScalePreference].multiplier,
    MAX_FONT_SCALE,
  );
}

/**
 * Whether text is drawn larger than the default: a line then takes a second
 * line rather than cutting its words.
 */
export function useTextEnlarged(): boolean {
  return useTextScale() > 1;
}

/** The largest text scale at which four labelled figures fit across a phone. */
const FOUR_ACROSS_MAX_SCALE = 1.2;

/** Whether a row of four labelled figures is laid out two by two. */
export function useFiguresTwoByTwo(): boolean {
  return useTextScale() > FOUR_ACROSS_MAX_SCALE;
}
