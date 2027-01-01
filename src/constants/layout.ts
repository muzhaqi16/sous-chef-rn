import { Platform } from 'react-native';
import { breakpoints } from '#theme/foundations/breakpoints';

/**
 * The floating tab bar's least height, labels shown or hidden: M3 Expressive's
 * floating toolbar is 64dp. A label wrapping at large text grows it; what
 * clears the bar reads its laid-out height (`useTabBarHeight`).
 */
export const TAB_BAR_HEIGHT = 64;

/** M3's floating-toolbar `ScreenOffset`, applied above the navigation-bar inset. */
const ANDROID_SCREEN_OFFSET = 16;

/** How far the bar's bottom edge sits above the screen's. */
export const getTabBarBottomOffset = (safeBottom: number): number =>
  Platform.OS === 'ios'
    ? Math.max(safeBottom * 0.7, 16)
    : safeBottom + ANDROID_SCREEN_OFFSET;

/** The gap between the bar's top edge and the action button floating above it. */
export const FLOATING_BUTTON_GAP = 12;

/**
 * Bottom padding that clears the floating tab bar and the safe area, for what
 * is centred above it. A list that scrolls takes `useScrollClearance`.
 */
export const getTabBarBottomPadding = (
  safeBottom: number,
  barHeight: number,
): number =>
  Math.max(safeBottom, getTabBarBottomOffset(safeBottom)) + barHeight + 16;

/** Material 3's compact height class (dp): a phone on its side. */
export const COMPACT_HEIGHT = 480;

/**
 * Whether the tab bar and its `+` share one row: where the window is wide
 * enough for both, or too short to give the `+` a row of its own. Elsewhere the
 * `+` floats above the bar.
 */
export const isChromeOneRow = (window: {
  width: number;
  height: number;
}): boolean =>
  window.width >= breakpoints.medium || window.height < COMPACT_HEIGHT;
