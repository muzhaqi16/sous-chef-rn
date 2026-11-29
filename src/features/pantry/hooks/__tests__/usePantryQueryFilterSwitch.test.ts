'use no memo';

import { makeCache } from '#apollo/cache';
import {
  renderHookWithApollo,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { GetPantryDocument } from '#features/pantry/graphql/pantry.generated';
import {
  type PantryItemFilters,
  StorageState,
} from '#graphql/generated/schemaTypes';
import type { RootState } from '#store/index';
import { todayKey } from '#utils/dateUtils';
import { pantryQueryVariables, usePantryQuery } from '../usePantryQuery';

/**
 * What the pantry list may show the moment its filter changes, before the
 * network answers: a filter read before shows its own rows from the cache, one
 * never read shows none, and neither shows the filter it left.
 */

jest.mock('#hooks/app/useToday', () => ({
  useToday: () => jest.requireActual('#utils/dateUtils').todayKey(),
}));
jest.mock('#hooks/auth/useIsLoggedOut', () => ({
  useIsLoggedOut: () => false,
}));
jest.mock('#store/useAppStore', () => ({
  useAppStore: jest.fn(
    <T>(selector: (state: RootState) => T): T =>
      selector({
        isHomeSelectionReady: true,
        setIsPantryQueryComplete: jest.fn(),
      } as Partial<RootState> as RootState),
  ),
  useIsHomeSelectionReady: jest.fn(() => true),
  useSetIsPantryQueryComplete: jest.fn(() => jest.fn()),
}));

const PANTRY = 'pantry-1';
const fridge: PantryItemFilters = { storageState: StorageState.Refrigerated };
const freezer: PantryItemFilters = { storageState: StorageState.Frozen };
const ambient: PantryItemFilters = { storageState: StorageState.Ambient };

function seedTab(
  cache: ReturnType<typeof makeCache>,
  itemsFilter: PantryItemFilters,
  rows: { id: string; itemName: string }[],
) {
  seedQuery(cache, {
    query: GetPantryDocument,
    variables: pantryQueryVariables(PANTRY, todayKey(), { itemsFilter }),
    data: {
      pantry: {
        id: PANTRY,
        itemsConnection: {
          totalCount: rows.length,
          edges: rows.map(node => ({ cursor: node.id, node })),
        },
      },
    },
  });
}

function renderTabs() {
  const cache = makeCache();
  seedTab(cache, fridge, [{ id: 'milk', itemName: 'Milk' }]);
  seedTab(cache, freezer, [{ id: 'peas', itemName: 'Peas' }]);
  return renderHookWithApollo(
    ({ filter }: { filter: PantryItemFilters }) =>
      usePantryQuery(PANTRY, filter),
    { cache, mocks: {}, initialProps: { filter: fridge } },
  );
}

const names = (items: { itemName?: string | null }[]) =>
  items.map(item => item.itemName);

describe('switching the pantry filter', () => {
  it('shows a filter read before at once, while the network checks it', () => {
    const { result, rerender } = renderTabs();
    expect(names(result.current.state.pantryItems)).toEqual(['Milk']);

    rerender({ filter: freezer });

    expect(names(result.current.state.pantryItems)).toEqual(['Peas']);
    expect(result.current.state.loading).toBe(true);
  });

  it('shows none of the filter it left for one never read', () => {
    const { result, rerender } = renderTabs();

    rerender({ filter: ambient });

    expect(result.current.state.pantryItems).toEqual([]);
    expect(result.current.state.loading).toBe(true);
  });
});
