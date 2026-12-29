import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import type { ScrollViewProps } from 'react-native';

/**
 * A sheet's scroll host — FlashList's `renderScrollComponent` and a standalone
 * scroller alike. RN's default spends the first tap on closing the keyboard
 * rather than on the control it landed on.
 */
export const BottomSheetScrollable = ({
  children,
  ...props
}: ScrollViewProps) => (
  <BottomSheetScrollView keyboardShouldPersistTaps="handled" {...props}>
    {children}
  </BottomSheetScrollView>
);
