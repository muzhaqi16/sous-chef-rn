import { renderHook } from '@testing-library/react-native';
import { useListStartsAtTop } from '../useListStartsAtTop';

const HEADER = 60;
const SCROLLED = 640;

/** A list scrolled down, whose scroll calls land where FlashList's do. */
const scrolledList = (data: string[]) => {
  const list = {
    offset: SCROLLED,
    props: { data, renderItem: () => null },
    getFirstItemOffset: () => HEADER,
    scrollToOffset: ({ offset }: { offset: number }) => {
      list.offset = offset;
    },
    scrollToIndex: async ({ viewOffset = 0 }: { viewOffset?: number }) => {
      if (data.length > 0) list.offset = HEADER + viewOffset;
    },
  };
  return list;
};

const setup = (data: string[]) => {
  const list = scrolledList(data);
  const listRef = { current: list };
  const hook = renderHook(
    ({ rowsKey }: { rowsKey: string }) => useListStartsAtTop(listRef, rowsKey),
    { initialProps: { rowsKey: 'all' } },
  );
  return { list, show: (rowsKey: string) => hook.rerender({ rowsKey }) };
};

describe('useListStartsAtTop', () => {
  it.each([
    ['rows under a header', ['milk', 'eggs']],
    ['no rows', []],
  ])('starts at its top when it comes to show %s', (_, data) => {
    const { list, show } = setup(data);

    show('all');
    expect(list.offset).toBe(SCROLLED);

    show('fridge');
    expect(list.offset).toBe(0);
  });
});
