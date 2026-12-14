import { act, renderHook } from '@testing-library/react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { motion } from '#theme/motion';
import { useRowReflow } from '../useRowReflow';
import { useRowPresence } from '../useRowPresence';

// The OS "reduce motion" setting, as Reanimated reports it.
const { useReducedMotion } = jest.requireMock<{
  useReducedMotion: jest.Mock<boolean, []>;
}>('react-native-reanimated');

interface Row {
  id: string;
}
const rowsOf = (...ids: string[]): Row[] => ids.map(id => ({ id }));
const keyOf = (row: Row) => row.id;

const scrollEvent = {
  nativeEvent: { contentOffset: { y: 0 } },
} as NativeSyntheticEvent<NativeScrollEvent>;

const setup = (initial: Row[]) => {
  const listRef = { current: { prepareForLayoutAnimationRender: jest.fn() } };
  const hook = renderHook(
    ({ rows }: { rows: Row[] }) =>
      useRowPresence(rows, keyOf, useRowReflow(listRef)),
    { initialProps: { rows: initial } },
  );
  const drawn = () =>
    hook.result.current.rows.map(
      ({ key, leaving, hidden }) =>
        `${key}${leaving ? ' leaving' : ''}${hidden ? ' hidden' : ''}`,
    );
  return { hook, drawn };
};

const endReflow = () =>
  act(() => {
    jest.advanceTimersByTime(motion.timing.MODERATE + motion.timing.INSTANT);
  });

describe('useRowPresence', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useReducedMotion.mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('draws the first rows at once', () => {
    const { drawn } = setup(rowsOf('a', 'b', 'c'));

    expect(drawn()).toEqual(['a', 'b', 'c']);
  });

  it('keeps a tapped row in its place until its slide ends, then drops it', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b', 'c'));

    act(() => {
      hook.result.current.slideOut('b');
      hook.rerender({ rows: rowsOf('a', 'c') });
    });
    expect(drawn()).toEqual(['a', 'b leaving', 'c']);

    act(() => {
      hook.result.current.onLeft('b');
    });
    expect(drawn()).toEqual(['a', 'c']);
  });

  it('holds a row that arrives during a slide until the rows below have moved', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b', 'c'));

    act(() => {
      hook.result.current.slideOut('a');
      hook.rerender({ rows: rowsOf('b', 'c', 'd') });
    });
    expect(drawn()).toEqual(['a leaving', 'b', 'c']);

    act(() => {
      hook.result.current.onLeft('a');
    });
    expect(drawn()).toEqual(['b', 'c', 'd hidden']);

    endReflow();
    expect(drawn()).toEqual(['b', 'c', 'd']);
  });

  it('drops a row that leaves untapped without waiting on a slide', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b', 'c'));

    act(() => {
      hook.rerender({ rows: rowsOf('a', 'c') });
    });

    expect(drawn()).toEqual(['a', 'c']);
  });

  it('slides a row back that the data still holds when its slide ends', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b'));

    act(() => {
      hook.result.current.slideOut('b');
    });
    expect(drawn()).toEqual(['a', 'b leaving']);

    act(() => {
      hook.result.current.onLeft('b');
    });
    expect(drawn()).toEqual(['a', 'b']);
  });

  it('keeps the place of a row put back while it slides', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b', 'c'));

    act(() => {
      hook.result.current.slideOut('b');
      hook.rerender({ rows: rowsOf('a', 'c') });
    });
    act(() => {
      hook.rerender({ rows: rowsOf('a', 'b', 'c') });
      hook.result.current.onLeft('b');
    });

    expect(drawn()).toEqual(['a', 'b', 'c']);
  });

  it('drops every sliding row the moment the list scrolls', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b', 'c'));

    act(() => {
      hook.result.current.slideOut('b');
      hook.rerender({ rows: rowsOf('a', 'c', 'd') });
    });
    act(() => {
      hook.result.current.onScrollBeginDrag?.(scrollEvent);
    });

    expect(drawn()).toEqual(['a', 'c', 'd']);
  });

  it('with reduce motion, shows an arrival as the tapped row drops', () => {
    useReducedMotion.mockReturnValue(true);
    const { hook, drawn } = setup(rowsOf('a', 'b'));

    act(() => {
      hook.result.current.slideOut('a');
      hook.rerender({ rows: rowsOf('b', 'c') });
    });
    act(() => {
      hook.result.current.onLeft('a');
    });

    expect(drawn()).toEqual(['b', 'c']);
  });
});
