import { act } from '@testing-library/react-native';
import type { UnitType } from '#domain/measure';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { useHeldStacks } from '../useHeldStacks';

const OATS = 'item-oats';

/** A stack of `item` counted in `unit`, added in `month` of 2026. */
const stack = (
  id: string,
  unit: { symbol: string; type: UnitType },
  month: number,
  item = OATS,
): PantryItemSeed =>
  aPantryItem({
    id,
    item: { id: item },
    unit,
    createdAt: `2026-0${month}-01T00:00:00.000Z`,
  });

const BAG = { symbol: 'bag', type: 'COUNT' } as const;
const GRAMS = { symbol: 'g', type: 'WEIGHT' } as const;

const pantryOf = (...items: PantryItemSeed[]) =>
  aPantry({ id: 'pantry-1', items });

describe('useHeldStacks', () => {
  it('follows the pantry as a stack of the item lands', () => {
    const { result } = renderHookOnDevice(
      () => useHeldStacks('pantry-1', OATS),
      { seed: [pantryOf(stack('other', BAG, 1, 'item-rice'))] },
    );

    expect(result.current.seedUnit).toBeNull();

    act(() => seedDevice(pantryOf(stack('oats-bag', BAG, 2))));

    expect(result.current.seedUnit).toEqual({ id: 'unit-bag', type: 'COUNT' });
    expect(result.current.joinedIn('unit-bag')?.id).toBe('oats-bag');
  });

  it("leads with a counted stack, and joins the oldest in the add's unit, else the oldest", () => {
    const { result } = renderHookOnDevice(
      () => useHeldStacks('pantry-1', OATS),
      {
        seed: [
          pantryOf(
            stack('grams-old', GRAMS, 1),
            stack('bag-new', BAG, 3),
            stack('bag-old', BAG, 2),
          ),
        ],
      },
    );

    expect(result.current.seedUnit).toEqual({ id: 'unit-bag', type: 'COUNT' });
    expect(result.current.joinedIn('unit-bag')?.id).toBe('bag-old');
    expect(result.current.joinedIn('unit-lb')?.id).toBe('grams-old');
  });

  it('names nothing with no pantry', () => {
    const { result } = renderHookOnDevice(() => useHeldStacks(null, OATS), {
      seed: [pantryOf(stack('oats-bag', BAG, 2))],
    });

    expect(result.current.seedUnit).toBeNull();
    expect(result.current.joinedIn('unit-bag')).toBeNull();
  });
});
