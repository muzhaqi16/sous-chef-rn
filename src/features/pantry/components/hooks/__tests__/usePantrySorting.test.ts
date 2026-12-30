'use no memo';

import { useState } from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { usePantrySorting } from '../usePantrySorting';
import {
  DEFAULT_PANTRY_SORT,
  PantrySortOption,
  PantrySortDirection,
  type PantrySort,
} from '#features/pantry/domain/pantrySort';

interface TestItem {
  id: string;
  name: string;
  expiresOn: string | null;
  quantity: number;
  heldQuantity: number;
  stockedAt: string;
}

const makeItem = (
  overrides: Partial<TestItem> & { id: string; quantity: number },
): TestItem => ({
  name: '',
  expiresOn: null,
  heldQuantity: 1,
  stockedAt: '2024-01-01',
  ...overrides,
});

const onSortChange = jest.fn();

/** The hook under an owner that keeps each sort it saves, as the account does. */
function renderSorting<T extends TestItem>(
  initial: PantrySort = DEFAULT_PANTRY_SORT,
) {
  return renderHook(() => {
    const [sort, setSort] = useState(initial);
    const sorting = usePantrySorting<T>({
      sortOption: sort.option,
      sortDirection: sort.direction,
      onSortChange: (option, direction) => {
        onSortChange(option, direction);
        setSort({ option, direction });
      },
    });
    return { ...sorting, ...sort };
  });
}

beforeEach(() => {
  onSortChange.mockReset();
});

describe('usePantrySorting', () => {
  it('opens and closes the sort modal', () => {
    const { result } = renderSorting();

    act(() => {
      result.current.openSortModal();
    });
    expect(result.current.sortModalVisible).toBe(true);

    act(() => {
      result.current.closeSortModal();
    });
    expect(result.current.sortModalVisible).toBe(false);
  });

  it('keeps the order when the current field is chosen again', () => {
    const { result } = renderSorting({
      option: PantrySortOption.NAME,
      direction: PantrySortDirection.ASC,
    });

    act(() => {
      result.current.handleSortSelect(PantrySortOption.NAME);
    });
    expect(result.current.direction).toBe('asc');
    expect(onSortChange).not.toHaveBeenCalled();
  });

  it('reverses the current field, leaving the sheet open for both choices', () => {
    const { result } = renderSorting({
      option: PantrySortOption.NAME,
      direction: PantrySortDirection.ASC,
    });

    act(() => {
      result.current.openSortModal();
    });
    act(() => {
      result.current.handleDirectionSelect(PantrySortDirection.DESC);
    });
    expect(onSortChange).toHaveBeenCalledWith('name', 'desc');
    expect(result.current.direction).toBe('desc');
    expect(result.current.sortModalVisible).toBe(true);
  });

  it('resets direction to asc when selecting a different sort option', () => {
    const { result } = renderSorting({
      option: PantrySortOption.NAME,
      direction: PantrySortDirection.DESC,
    });

    act(() => {
      result.current.handleSortSelect(PantrySortOption.QUANTITY);
    });
    expect(result.current.option).toBe('quantity');
    expect(result.current.direction).toBe('asc');
    expect(onSortChange).toHaveBeenCalledWith('quantity', 'asc');
  });

  it('sorts items by name ascending', () => {
    const { result } = renderSorting<TestItem>({
      option: PantrySortOption.NAME,
      direction: PantrySortDirection.ASC,
    });

    const items: TestItem[] = [
      makeItem({ id: '1', name: 'Cheese', quantity: 1 }),
      makeItem({ id: '2', name: 'Apple', quantity: 2 }),
      makeItem({ id: '3', name: 'Banana', quantity: 3 }),
    ];

    const sorted = result.current.sortItems(items);
    expect(sorted.map(i => i.name)).toEqual(['Apple', 'Banana', 'Cheese']);
  });

  it('sorts items by quantity descending', () => {
    const { result } = renderSorting<TestItem>({
      option: PantrySortOption.QUANTITY,
      direction: PantrySortDirection.DESC,
    });

    const items: TestItem[] = [
      makeItem({ id: '1', quantity: 5 }),
      makeItem({ id: '2', quantity: 10 }),
      makeItem({ id: '3', quantity: 1 }),
    ];

    const sorted = result.current.sortItems(items);
    expect(sorted.map(i => i.quantity)).toEqual([10, 5, 1]);
  });

  it('sorts items by expiry with missing dates pushed to end', () => {
    const { result } = renderSorting<TestItem>({
      option: PantrySortOption.EXPIRY,
      direction: PantrySortDirection.ASC,
    });

    const items: TestItem[] = [
      makeItem({ id: '1', expiresOn: null, quantity: 1 }),
      makeItem({ id: '2', expiresOn: '2025-01-01', quantity: 1 }),
      makeItem({ id: '3', expiresOn: '2024-06-01', quantity: 1 }),
    ];

    const sorted = result.current.sortItems(items);
    expect(sorted.map(i => i.id)).toEqual(['3', '2', '1']);
  });

  it('lists the most recent first by default, as the server does', () => {
    const { result } = renderSorting<TestItem>();

    const items: TestItem[] = [
      makeItem({ id: '1', stockedAt: '2024-01-01', quantity: 1 }),
      makeItem({ id: '2', stockedAt: '2024-06-01', quantity: 1 }),
      makeItem({ id: '3', stockedAt: '2024-03-01', quantity: 1 }),
    ];

    expect(result.current.sortItems(items).map(i => i.id)).toEqual([
      '2',
      '3',
      '1',
    ]);
  });

  it('lists the oldest first when Recently Added is ascending', () => {
    const { result } = renderSorting<TestItem>({
      option: PantrySortOption.RECENT,
      direction: PantrySortDirection.ASC,
    });

    const items: TestItem[] = [
      makeItem({ id: '1', stockedAt: '2024-01-01', quantity: 1 }),
      makeItem({ id: '2', stockedAt: '2024-06-01', quantity: 1 }),
      makeItem({ id: '3', stockedAt: '2024-03-01', quantity: 1 }),
    ];

    const sorted = result.current.sortItems(items);
    expect(sorted.map(i => i.id)).toEqual(['1', '3', '2']);
  });

  it('starts Recently Added newest first when picked, and reverses it on request', () => {
    const { result } = renderSorting({
      option: PantrySortOption.NAME,
      direction: PantrySortDirection.ASC,
    });

    act(() => {
      result.current.handleSortSelect(PantrySortOption.RECENT);
    });
    expect(result.current.direction).toBe(PantrySortDirection.DESC);
    expect(onSortChange).toHaveBeenLastCalledWith('recent', 'desc');

    act(() => {
      result.current.handleDirectionSelect(PantrySortDirection.ASC);
    });
    expect(result.current.direction).toBe(PantrySortDirection.ASC);
    expect(onSortChange).toHaveBeenLastCalledWith('recent', 'asc');
  });

  describe.each([
    [PantrySortOption.NAME, ['a', 'b', 'c']],
    [PantrySortOption.EXPIRY, ['a', 'b', 'c']],
    [PantrySortOption.QUANTITY, ['a', 'b', 'c']],
    [PantrySortOption.RECENT, ['a', 'b', 'c']],
  ] as const)('%s, both ways', (option, ascending) => {
    const items: TestItem[] = [
      makeItem({
        id: 'b',
        name: 'B',
        expiresOn: '2024-02-01',
        quantity: 2,
        stockedAt: '2024-02-01',
      }),
      makeItem({
        id: 'c',
        name: 'C',
        expiresOn: '2024-03-01',
        quantity: 3,
        stockedAt: '2024-03-01',
      }),
      makeItem({
        id: 'a',
        name: 'A',
        expiresOn: '2024-01-01',
        quantity: 1,
        stockedAt: '2024-01-01',
      }),
    ];

    it.each([PantrySortDirection.ASC, PantrySortDirection.DESC])(
      '%s',
      direction => {
        const { result } = renderSorting<TestItem>({
          option: option,
          direction: direction,
        });

        expect(result.current.sortItems([...items]).map(i => i.id)).toEqual(
          direction === PantrySortDirection.ASC
            ? [...ascending]
            : [...ascending].reverse(),
        );
      },
    );

    it('lists what has run out below what is there', () => {
      const { result } = renderSorting<TestItem>({
        option,
        direction: PantrySortDirection.ASC,
      });
      const [b, c, first] = items;

      expect(
        result.current
          .sortItems([{ ...first!, heldQuantity: 0 }, b!, c!])
          .map(i => i.id),
      ).toEqual(['b', 'c', 'a']);
    });
  });
});
