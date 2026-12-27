import { useRef } from 'react';
import { Platform, type ScrollViewInstance } from 'react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { focusedTextInput } from '#components/atoms/themedComponents';

/**
 * Keeps the focused field in sight as its scroll view shrinks, on iOS: there a
 * scroll view brings a field into view only as it takes focus, and gorhom
 * shrinks a sheet's content above the keyboard after that. Android scrolls to
 * the field by itself. Put `ref` and `onLayout` on the scroll view.
 */
export function useFocusedFieldInView() {
  const ref = useRef<ScrollViewInstance>(null);

  const onLayout = () => {
    const scroller = ref.current;
    const field = focusedTextInput();
    if (Platform.OS !== 'ios' || !scroller || !field) return;
    // A sheet beneath another lays out for a keyboard that is not its own.
    if (!scroller.contains(field)) return;

    const view = scroller.getBoundingClientRect();
    const box = field.getBoundingClientRect();
    const gap = UnistylesRuntime.getTheme().spacing.md;
    // A field taller than the view keeps its first line in sight.
    const by = Math.min(box.bottom + gap - view.bottom, box.top - view.top);
    if (by <= 0) return;
    scroller.scrollTo({ y: scroller.scrollTop + by, animated: false });
  };

  return { ref, onLayout };
}
