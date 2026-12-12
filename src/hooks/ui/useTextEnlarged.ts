import { useWindowDimensions } from 'react-native';
import { useThemePreferences } from '#store/useAppStore';
import { FONT_SCALE_META } from '#theme/foundations/appearanceConfig';

/**
 * Whether text is drawn larger than the default, by the OS text size or the
 * app's own: a line then takes a second line rather than cutting its words.
 */
export function useTextEnlarged(): boolean {
  const { fontScale } = useWindowDimensions();
  const { fontScalePreference } = useThemePreferences();
  return fontScale > 1 || FONT_SCALE_META[fontScalePreference].multiplier > 1;
}
