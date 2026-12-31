import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
// RNGH's ScrollView (not RN's) so the row scrolls when nested inside a
// @gorhom/bottom-sheet — RN's ScrollView doesn't coordinate with the sheet's
// gesture-handler pan and won't scroll horizontally there.
import { ScrollView } from 'react-native-gesture-handler';
import { StyleSheet } from 'react-native-unistyles';
import type { IconName } from '#components/atoms/Icon';
import { Chip, chipTargetSlack } from '#components/molecules/Chip';
import { EdgeFade } from '#components/atoms/EdgeFade';
import { KEYBOARD_PERSIST_TAPS } from '#components/atoms/keyboardTaps';
import { useScrollEdgeFades } from '#hooks/ui/useScrollEdgeFades';
import { useCenterActiveItem } from '#hooks/ui/useCenterActiveItem';
import Animated from 'react-native-reanimated';

// Reanimated drives the centering scroll through `useCenterActiveItem`'s
// `animatedRef`. RNGH's ScrollView, for horizontal scrolling inside a sheet.
const AnimatedChipScrollView = Animated.createAnimatedComponent(ScrollView);

/** What names a chip: never undefined, which `selected` reads as none. */
type ChipKey = string | null;

export interface ChipOption<T extends ChipKey> {
  key: T;
  label: string;
  /** A second line under the label, such as a plan's dates. */
  detail?: string;
  icon?: IconName;
  count?: number;
  testID?: string;
}

interface ChipScrollRowProps<T extends ChipKey> {
  options: ChipOption<T>[];
  /**
   * One choice, or each filter that is on when several can be. Omitted where a
   * chip acts, such as a suggestion that adds itself: none reads as selected.
   */
  selected?: T | readonly T[];
  onSelect: (key: T) => void;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  /**
   * Enables soft edge fades that signal more chips can be scrolled into view.
   * The value names the surface the row sits on so the fade blends into it:
   * `background` for a screen, `surface` for a bottom sheet. Omit to disable.
   */
  edgeFadeColor?: 'background' | 'surface';
  /** After the choices, such as a chip that loads more of them. */
  trailing?: ReactNode;
}

export function ChipScrollRow<T extends ChipKey>({
  options,
  selected,
  onSelect,
  style,
  contentContainerStyle,
  edgeFadeColor,
  trailing,
}: ChipScrollRowProps<T>) {
  const { edges, metrics, onScroll, onContentSizeChange, onLayout } =
    useScrollEdgeFades(!!edgeFadeColor);

  const selectedKeys: readonly T[] =
    selected === undefined ? [] : isKeyList(selected) ? selected : [selected];

  // Keep the (first) selected chip centered.
  const { onItemLayout, animatedRef } = useCenterActiveItem({
    activeKey: selectedKeys[0],
    metrics,
  });

  const chips = options.map(opt => (
    <Chip
      key={String(opt.key)}
      label={opt.label}
      detail={opt.detail}
      icon={opt.icon}
      count={opt.count}
      selected={
        selected === undefined ? undefined : selectedKeys.includes(opt.key)
      }
      onPress={() => onSelect(opt.key)}
      onLayout={e => onItemLayout(opt.key, e)}
      testID={opt.testID}
    />
  ));

  // Centering reads the widths from `metrics` and the offset on the UI thread
  // (`useCenterActiveItem`), so only the fades need scroll events in JS.
  const scroller = (
    <AnimatedChipScrollView
      ref={animatedRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      // The first tap on a chip presses it; by default it only closes an open
      // keyboard.
      keyboardShouldPersistTaps={KEYBOARD_PERSIST_TAPS}
      contentContainerStyle={[styles.chipRow, contentContainerStyle]}
      style={edgeFadeColor ? undefined : [styles.row, style]}
      onLayout={onLayout}
      onContentSizeChange={onContentSizeChange}
      onScroll={edgeFadeColor ? onScroll : undefined}
      scrollEventThrottle={16}
    >
      {chips}
      {trailing}
    </AnimatedChipScrollView>
  );

  // Without fades, return the bare scroller (unchanged behavior). With them,
  // wrap so the absolutely-positioned fades anchor to the row's bounds.
  if (!edgeFadeColor) return scroller;

  return (
    <View style={[styles.row, style]}>
      {scroller}
      {!!edges.left && <EdgeFade side="left" colorKey={edgeFadeColor} />}
      {!!edges.right && <EdgeFade side="right" colorKey={edgeFadeColor} />}
    </View>
  );
}

function isKeyList<T>(selected: T | readonly T[]): selected is readonly T[] {
  return Array.isArray(selected);
}

const styles = StyleSheet.create(theme => ({
  // As tall as its chips in a column: a horizontal ScrollView grows by default.
  // Pulled by the chips' target slack: the strip keeps whole targets, and the
  // space around it is measured to the chips it draws.
  row: {
    flexGrow: 0,
    flexShrink: 0,
    marginVertical: -chipTargetSlack(theme),
  },
  // One axis for every chip and the trailing control, whatever their heights.
  chipRow: {
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
}));
