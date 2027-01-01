import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  FLOATING_BUTTON_GAP,
  getTabBarBottomPadding,
  isChromeOneRow,
} from '#constants/layout';
import { useTabBarHeight } from '#context/TabBarActionsContext';
import { sizes } from '#theme/foundations/sizes';

/**
 * The space a list leaves after its last row, so it scrolls clear of the tab
 * bar and of the `+` where that floats above the bar.
 */
export function useScrollClearance(): number {
  const window = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const barHeight = useTabBarHeight();
  const buttonRow = isChromeOneRow(window)
    ? 0
    : sizes.fab.md + FLOATING_BUTTON_GAP;
  return getTabBarBottomPadding(bottom, barHeight) + buttonRow;
}
