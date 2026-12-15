import { act, renderHook } from '@testing-library/react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { motion } from '#theme/motion';
import { useRowReflow } from '../useRowReflow';
import { rowPresenceOf, useRowPresence } from '../useRowPresence';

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
    hook.result.current.rows.map(({ id }) => {
      const { leaving, hidden } = rowPresenceOf(
        hook.result.current.presence,
        id,
      );
      return `${id}${leaving ? ' leaving' : ''}${hidden ? ' hidden' : ''}`;
    });
  return { hook, drawn, listRef };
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
      hook.result.current.presence.onLeft('b');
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
      hook.result.current.presence.onLeft('a');
    });
    expect(drawn()).toEqual(['b', 'c', 'd hidden']);

    endReflow();
    expect(drawn()).toEqual(['b', 'c', 'd']);
  });

  it('holds every row still while any row slides, then lands every change in one drop', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b', 'c'));

    act(() => {
      hook.result.current.slideOut('a');
      hook.rerender({ rows: rowsOf('b', 'c', 'd') });
    });
    act(() => {
      hook.result.current.slideOut('b');
      hook.rerender({ rows: rowsOf('c', 'd', 'e') });
    });
    act(() => {
      hook.result.current.presence.onLeft('a');
    });
    expect(drawn()).toEqual(['a leaving', 'b leaving', 'c']);

    act(() => {
      hook.result.current.presence.onLeft('b');
    });
    expect(drawn()).toEqual(['c', 'd hidden', 'e hidden']);

    endReflow();
    expect(drawn()).toEqual(['c', 'd', 'e']);
  });

  it('slides out a row that leaves untapped during a slide, and drops it with the tapped one', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b', 'c'));

    act(() => {
      hook.result.current.slideOut('a');
      hook.rerender({ rows: rowsOf('b') });
    });
    expect(drawn()).toEqual(['a leaving', 'b', 'c leaving']);

    act(() => {
      hook.result.current.presence.onLeft('a');
    });
    expect(drawn()).toEqual(['b']);
  });

  it('drops a row that leaves untapped without waiting on a slide', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b', 'c'));

    act(() => {
      hook.rerender({ rows: rowsOf('a', 'c') });
    });

    expect(drawn()).toEqual(['a', 'c']);
  });

  it('draws the rows as the data holds them, so a list redraws only the rows that changed', () => {
    const rows = rowsOf('a', 'b', 'c');
    const { hook } = setup(rows);

    act(() => {
      hook.result.current.slideOut('b');
      hook.rerender({ rows: [rows[0]!, rows[2]!] });
    });

    expect(hook.result.current.rows).toEqual(rows);
    hook.result.current.rows.forEach((row, index) =>
      expect(row).toBe(rows[index]),
    );
  });

  it('lands a change nobody tapped at once, without moving a row', () => {
    const { hook, drawn, listRef } = setup(rowsOf('a', 'b', 'c'));

    // A sort, a filter or a sync: the list shows the new rows as they are.
    act(() => {
      hook.rerender({ rows: rowsOf('c', 'b', 'd') });
    });

    expect(drawn()).toEqual(['c', 'b', 'd']);
    expect(
      listRef.current.prepareForLayoutAnimationRender,
    ).not.toHaveBeenCalled();
  });

  it('slides a row out the way its tap sends it, and a row leaving with it the same way', () => {
    const { hook } = setup(rowsOf('a', 'b', 'c'));

    act(() => {
      hook.result.current.slideOut('a', -1);
      hook.rerender({ rows: rowsOf('b') });
    });

    const { presence } = hook.result.current;
    expect(
      hook.result.current.rows
        .map(({ id }) => ({ id, ...rowPresenceOf(presence, id) }))
        .filter(row => row.leaving)
        .map(({ id, direction }) => [id, direction]),
    ).toEqual([
      ['a', -1],
      ['c', -1],
    ]);
  });

  it('slides a row back that the data still holds when its slide ends', () => {
    const { hook, drawn } = setup(rowsOf('a', 'b'));

    act(() => {
      hook.result.current.slideOut('b');
    });
    expect(drawn()).toEqual(['a', 'b leaving']);

    act(() => {
      hook.result.current.presence.onLeft('b');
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
      hook.result.current.presence.onLeft('b');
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
      hook.result.current.presence.onLeft('a');
    });

    expect(drawn()).toEqual(['b', 'c']);
  });
});
