import React, { createRef } from 'react';
import { Keyboard } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { windowIs } from '#/test-utils/deviceWindow';
import { modalsPresented } from '#/test-utils/gorhomEdge';
import { Text } from '#components/atoms/Text';
import {
  BottomSheetModal,
  type BottomSheetModalRef,
} from '../useStandardBottomSheet';

type OnAnimate = (
  fromIndex: number,
  toIndex: number,
  fromPosition: number,
  toPosition: number,
) => void;

/** An open sheet, and gorhom reporting a move as it starts. */
const renderSheet = (onAnimate?: OnAnimate) => {
  const sheet = createRef<BottomSheetModalRef>();
  render(
    <BottomSheetModal ref={sheet} onAnimate={onAnimate}>
      <Text>content</Text>
    </BottomSheetModal>,
  );
  act(() => sheet.current?.present());
  // gorhom reports it on the sheet, which holds the content.
  return (...move: Parameters<OnAnimate>) =>
    fireEvent(screen.getByText('content'), 'animate', ...move);
};

describe('BottomSheetModal', () => {
  const dismissKeyboard = jest.spyOn(Keyboard, 'dismiss');

  beforeEach(() => dismissKeyboard.mockClear());

  // A focused input unmounted with the sheet would hand its focus to the
  // first field on the screen beneath.
  it('blurs the focused input as a close starts', () => {
    const onAnimate = jest.fn();
    renderSheet(onAnimate)(0, -1, 300, 800);

    expect(dismissKeyboard).toHaveBeenCalledTimes(1);
    expect(onAnimate).toHaveBeenCalledWith(0, -1, 300, 800);
  });

  it('leaves the keyboard alone while opening or moving between snaps', () => {
    const animate = renderSheet();
    animate(-1, 0, 800, 300);
    animate(0, 1, 300, 100);

    expect(dismissKeyboard).not.toHaveBeenCalled();
  });

  it('lies over the page’s column, centred between the side insets', () => {
    jest
      .mocked(useSafeAreaInsets)
      .mockReturnValueOnce({ top: 0, bottom: 0, left: 48, right: 0 });
    windowIs({ width: 848, height: 411 });
    renderSheet();

    const [sheet] = modalsPresented();
    expect(StyleSheet.flatten(sheet?.style)).toMatchObject({
      marginLeft: 128,
      marginRight: 80,
    });
  });

  it('leaves room above a sheet taller than the window', () => {
    jest
      .mocked(useSafeAreaInsets)
      .mockReturnValueOnce({ top: 24, bottom: 0, left: 0, right: 0 })
      .mockReturnValueOnce({ top: 24, bottom: 0, left: 0, right: 0 });
    windowIs({ width: 1210, height: 834 });
    renderSheet();

    const [sheet] = modalsPresented();
    expect(sheet?.maxDynamicContentSize).toBeLessThan(834 - 24);
  });
});
