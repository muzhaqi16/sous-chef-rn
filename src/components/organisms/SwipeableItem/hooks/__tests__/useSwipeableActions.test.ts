import { renderHook } from '@testing-library/react-native';
import type { ComponentRef } from 'react';
import type Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useSwipeableActions } from '../useSwipeableActions';

type Row = ComponentRef<typeof Swipeable>;

const close = jest.fn();

beforeEach(() => {
  close.mockReset();
});

function renderRow(itemId: string) {
  const view = renderHook(
    ({ id }: { id: string }) => useSwipeableActions({ itemId: id }),
    { initialProps: { id: itemId } },
  );
  view.result.current.swipeableRef.current = { close } as unknown as Row;
  return view;
}

describe('useSwipeableActions', () => {
  it('closes the row a recycled cell inherited, and leaves a row kept for its item alone', () => {
    const { rerender } = renderRow('milk');

    rerender({ id: 'milk' });
    expect(close).not.toHaveBeenCalled();

    rerender({ id: 'bread' });
    expect(close).toHaveBeenCalledTimes(1);
  });
});
