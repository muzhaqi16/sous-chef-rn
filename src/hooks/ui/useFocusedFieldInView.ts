import { useRef } from 'react';
import {
  Platform,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { focusedTextInput } from '#components/atoms/themedComponents';
import type { ScrollToView } from '#context/ScrollToViewContext';
import { focusedFieldClearance } from '#theme/focusedFieldClearance';

/** Scrolls no further than brings `view` into sight; a taller one from its start. */
const bringIntoView = (
  scroller: ScrollViewInstance,
  view: ViewInstance,
  gap: number,
) => {
  const frame = scroller.getBoundingClientRect();
  const box = view.getBoundingClientRect();
  const by = Math.min(box.bottom + gap - frame.bottom, box.top - frame.top);
  if (by <= 0) return;
  scroller.scrollTo({ y: scroller.scrollTop + by, animated: false });
};

/**
 * Keeps the focused field in sight as its scroll view shrinks, which iOS does
 * only as a field takes focus: gorhom shrinks a sheet's content above the
 * keyboard after that. Put `ref` and `onLayout` on the scroll view; `scrollTo`
 * shows a view it holds, unless a field is being typed in.
 */
export function useFocusedFieldInView() {
  const ref = useRef<ScrollViewInstance>(null);

  const onLayout = () => {
    const scroller = ref.current;
    const field = focusedTextInput();
    if (Platform.OS !== 'ios' || !scroller || !field) return;
    // A sheet beneath another lays out for a keyboard that is not its own.
    if (!scroller.contains(field)) return;
    bringIntoView(
      scroller,
      field,
      focusedFieldClearance(
        UnistylesRuntime.getTheme(),
        UnistylesRuntime.fontScale,
      ),
    );
  };

  const scrollTo: ScrollToView = view => {
    if (!ref.current || focusedTextInput()) return;
    bringIntoView(ref.current, view, UnistylesRuntime.getTheme().spacing.md);
  };

  return { ref, onLayout, scrollTo };
}
