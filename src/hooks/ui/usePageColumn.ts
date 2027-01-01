import { useWindowDimensions } from 'react-native';
import { sizes } from '#theme/foundations/sizes';

/**
 * The column a page's content is centred in (`commonStyles.pageColumn`): its
 * width, and the empty margin left on each side of it. For what needs the
 * number, such as an overlay placed by its margins; a page takes the style.
 */
export function usePageColumn(): { width: number; margin: number } {
  const window = useWindowDimensions();
  const width = Math.min(window.width, sizes.pageMaxWidth);
  return { width, margin: (window.width - width) / 2 };
}
