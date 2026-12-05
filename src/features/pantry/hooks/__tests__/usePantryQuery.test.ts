import {
  PantryItemOrderField,
  SortOrder,
} from '#graphql/generated/schemaTypes';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { landPantry } from '#/test-utils/fixtures/pantryFixtures';
import type { RootState } from '#store/index';
import { usePantryQuery } from '../usePantryQuery';

// Its midnight timer re-arms itself, so a mounted watch never drains.
jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-11-10' }));

jest.mock('#hooks/auth/useIsLoggedOut', () => ({
  useIsLoggedOut: () => false,
}));

const mockSetIsPantryQueryComplete = jest.fn();
jest.mock('#store/useAppStore', () => ({
  useAppStore: jest.fn(
    <T>(selector: (state: RootState) => T): T =>
      selector({
        isHomeSelectionReady: true,
        setIsPantryQueryComplete: mockSetIsPantryQueryComplete,
      } as Partial<RootState> as RootState),
  ),
  useIsHomeSelectionReady: jest.fn(() => true),
  useSetIsPantryQueryComplete: jest.fn(() => mockSetIsPantryQueryComplete),
}));

holdListsInReplica();

beforeEach(() => {
  jest.clearAllMocks();
  landPantry({
    id: 'pantry-1',
    items: [
      { id: 'i-oats', itemName: 'Oats' },
      { id: 'i-milk', itemName: 'Milk' },
    ],
  });
});

const names = (items: ReadonlyArray<{ itemName: string }>) =>
  items.map(({ itemName }) => itemName);

describe('usePantryQuery', () => {
  it('reads nothing with no pantry', () => {
    const { result } = renderHookWithApollo(() => usePantryQuery(undefined));

    expect(result.current.state.pantryItems).toEqual([]);
    expect(result.current.state.loading).toBe(false);
    expect(result.current.state.skipped).toBe(true);
    expect(mockSetIsPantryQueryComplete).toHaveBeenCalledWith(false);
  });

  it('shows the stacks the pantry holds, and says the read settled', () => {
    const { result } = renderHookWithApollo(() => usePantryQuery('pantry-1'));

    expect(names(result.current.state.pantryItems).sort()).toEqual([
      'Milk',
      'Oats',
    ]);
    expect(result.current.state.totalCount).toBe(2);
    expect(result.current.state.loading).toBe(false);
    expect(mockSetIsPantryQueryComplete).toHaveBeenCalledWith(true);
  });

  it('filters and orders as asked', () => {
    const { result } = renderHookWithApollo(() =>
      usePantryQuery('pantry-1', { search: 'oat' }, [
        { field: PantryItemOrderField.ItemName, direction: SortOrder.Asc },
      ]),
    );
    const ordered = renderHookWithApollo(() =>
      usePantryQuery('pantry-1', null, [
        { field: PantryItemOrderField.ItemName, direction: SortOrder.Asc },
      ]),
    );

    expect(names(result.current.state.pantryItems)).toEqual(['Oats']);
    expect(names(ordered.result.current.state.pantryItems)).toEqual([
      'Milk',
      'Oats',
    ]);
  });

  it('stands down while skipped, and reads once the skip lifts', () => {
    const { result, rerender } = renderHookWithApollo(
      ({ skip }: { skip: boolean }) =>
        usePantryQuery('pantry-1', null, null, { skip }),
      { initialProps: { skip: true } },
    );

    expect(result.current.state.skipped).toBe(true);
    expect(result.current.state.pantryItems).toEqual([]);

    rerender({ skip: false });

    expect(result.current.state.skipped).toBe(false);
    expect(result.current.state.pantryItems).toHaveLength(2);
  });
});
