import type { BottomSheetModalProps } from '@gorhom/bottom-sheet';

/**
 * gorhom's edge, as `EdgeServer` is the network's: what each
 * `BottomSheetModal` was handed as it presented, oldest first, this test's
 * only. The suite's gorhom mock records it.
 */
export const modalsPresented = (): readonly BottomSheetModalProps[] =>
  jest.requireMock<{ modalsPresented: BottomSheetModalProps[] }>(
    '@gorhom/bottom-sheet',
  ).modalsPresented;
