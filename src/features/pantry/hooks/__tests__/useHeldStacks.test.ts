import { act } from '@testing-library/react-native';
import { UnitType } from '#graphql/generated/schemaTypes';
import {
  landListSeed,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { stackRow } from '#/test-utils/fixtures/pantryFixtures';
import { useHeldStacks } from '../useHeldStacks';

const PANTRY = 'pantry-1';
const OATS = 'item-oats';

const BAG = { id: 'u-bag', type: UnitType.Count };
const GRAMS = { id: 'u-g', type: UnitType.Weight };

/** A stack of `itemId` the feed has landed, counted in `unit`. */
const stack = (
  id: string,
  unit: { id: string; type: UnitType },
  createdAt: string,
  itemId = OATS,
) => ({
  ...stackRow(PANTRY, { id }),
  itemId,
  item: { __typename: 'Item', id: itemId, version: 1 },
  unit: {
    __typename: 'Unit',
    ...unit,
    symbol: unit.id,
    displayAsFraction: false,
  },
  createdAt,
});

holdListsInReplica();

describe('useHeldStacks', () => {
  it('follows the pantry as a stack of the item lands', () => {
    landListSeed([
      stack('other', BAG, '2026-01-01T00:00:00.000Z', 'item-rice'),
    ]);
    const { result } = renderHookWithApollo(() => useHeldStacks(PANTRY, OATS));

    expect(result.current.seedUnit).toBeNull();

    act(() => {
      landListSeed([stack('oats-bag', BAG, '2026-02-01T00:00:00.000Z')]);
    });

    expect(result.current.seedUnit).toEqual({
      id: 'u-bag',
      type: UnitType.Count,
    });
    expect(result.current.joinedIn('u-bag')?.id).toBe('oats-bag');
  });

  it('leads with a counted stack, and joins the oldest in the add’s unit, else the oldest', () => {
    landListSeed([
      stack('grams-old', GRAMS, '2026-01-01T00:00:00.000Z'),
      stack('bag-new', BAG, '2026-03-01T00:00:00.000Z'),
      stack('bag-old', BAG, '2026-02-01T00:00:00.000Z'),
    ]);
    const { result } = renderHookWithApollo(() => useHeldStacks(PANTRY, OATS));

    expect(result.current.seedUnit).toEqual({
      id: 'u-bag',
      type: UnitType.Count,
    });
    expect(result.current.joinedIn('u-bag')?.id).toBe('bag-old');
    expect(result.current.joinedIn('u-lb')?.id).toBe('grams-old');
  });

  it('names nothing with no pantry', () => {
    landListSeed([stack('oats-bag', BAG, '2026-02-01T00:00:00.000Z')]);
    const { result } = renderHookWithApollo(() => useHeldStacks(null, OATS));

    expect(result.current.seedUnit).toBeNull();
    expect(result.current.joinedIn('u-bag')).toBeNull();
  });
});
