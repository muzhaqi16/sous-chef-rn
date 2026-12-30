import { useRef } from 'react';
import {
  Keyboard,
  Platform,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { focusedTextInput } from '#components/atoms/themedComponents';
import type { ScrollToView } from '#context/ScrollToViewContext';
import { focusedFieldClearance } from '#theme/focusedFieldClearance';

interface Span {
  from: ViewInstance;
  /** Where it ends: `from` itself, or a view below it. */
  through?: ViewInstance;
  /** The room kept below it. */
  gap: number;
  animated?: boolean;
}

/**
 * Scrolls no further than brings the span into sight, above a keyboard the
 * scroll view runs under; one too tall to fit shows from its start. Answers how
 * much too tall it is.
 */
export const bringIntoView = (
  scroller: ScrollViewInstance,
  { from, through = from, gap, animated = false }: Span,
): number => {
  const frame = scroller.getBoundingClientRect();
  const bottom = Math.min(
    frame.bottom,
    Keyboard.metrics()?.screenY ?? frame.bottom,
  );
  const below = through.getBoundingClientRect().bottom + gap - bottom;
  const above = from.getBoundingClientRect().top - frame.top;
  const by = Math.min(below, above);
  if (by > 0) scroller.scrollTo({ y: scroller.scrollTop + by, animated });
  return Math.max(below - above, 0);
};

/**
 * Keeps the focused field in sight as its scroll view shrinks, which iOS does
 * only as a field takes focus: gorhom shrinks a sheet's content above the
 * keyboard after that. Put `ref` and `onLayout` on the scroll view; `scrollTo`
 * shows a view it holds, unless a field is being typed in, or that field's list.
 */
export function useFocusedFieldInView() {
  const ref = useRef<ScrollViewInstance>(null);

  const onLayout = () => {
    const scroller = ref.current;
    const field = focusedTextInput();
    if (Platform.OS !== 'ios' || !scroller || !field) return;
    // A sheet beneath another lays out for a keyboard that is not its own.
    if (!scroller.contains(field)) return;
    bringIntoView(scroller, {
      from: field,
      gap: focusedFieldClearance(
        UnistylesRuntime.getTheme(),
        UnistylesRuntime.fontScale,
      ),
    });
  };

  const scrollTo: ScrollToView = (view, list) => {
    if (!ref.current || (!list && focusedTextInput())) return 0;
    return bringIntoView(ref.current, {
      from: view,
      through: list,
      gap: UnistylesRuntime.getTheme().spacing.md,
    });
  };

  return { ref, onLayout, scrollTo };
}
