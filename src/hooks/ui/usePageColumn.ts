import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sizes } from '#theme/foundations/sizes';

/**
 * The column a page's content is centred in (`commonStyles.pageColumn`),
 * between the side insets: its width, and how far it is from each side of the
 * window. For what needs the numbers, such as an overlay placed by its margins;
 * a page takes the style.
 */
export function usePageColumn(): {
  width: number;
  left: number;
  right: number;
} {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const available = window.width - insets.left - insets.right;
  const width = Math.min(available, sizes.pageMaxWidth);
  const margin = (available - width) / 2;
  return { width, left: insets.left + margin, right: insets.right + margin };
}
