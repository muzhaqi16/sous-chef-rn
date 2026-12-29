import { useWindowDimensions } from 'react-native';
import { useFontScalePreference } from '#store/displaySettings';
import {
  FONT_SCALE_META,
  fontScaleCeiling,
} from '#theme/foundations/appearanceConfig';
import { MAX_FONT_SCALE } from '#theme/foundations/type';

/**
 * How many times its default size text is drawn: the phone's text size times
 * the app's adjustment, up to the cap the `Text` atom applies.
 */
export function useTextScale(): number {
  const { fontScale } = useWindowDimensions();
  const preference = useFontScalePreference();
  return Math.min(
    fontScale * FONT_SCALE_META[preference].multiplier,
    MAX_FONT_SCALE,
  );
}

/**
 * The cap `Text` puts on the phone's text size. Read from the preference, not
 * the theme: a theme read re-renders every text on a theme change, and each
 * keeps its old colour until it has.
 */
export function useFontScaleCeiling(): number {
  return fontScaleCeiling(useFontScalePreference());
}

/**
 * Whether text is drawn larger than the default: a line then takes a second
 * line rather than cutting its words.
 */
export function useTextEnlarged(): boolean {
  return useTextScale() > 1;
}

/** The largest text scale at which labelled figures fit across a phone. */
const FIGURES_ACROSS_MAX_SCALE = 1.2;

/**
 * Whether a row of three or four labelled figures wraps, each taking more of
 * the width, so a label's words stay whole.
 */
export function useFiguresWrap(): boolean {
  return useTextScale() > FIGURES_ACROSS_MAX_SCALE;
}
