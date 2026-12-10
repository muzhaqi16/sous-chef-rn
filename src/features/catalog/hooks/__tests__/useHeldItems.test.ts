import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { aRecipe } from '#/test-utils/builders/recipe';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { useHeldItems } from '../useHeldItems';

/** Oats stocked and listed, milk listed and in a recipe, flour in a recipe. */
const HELD = [
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aPantry({
    id: 'pantry-1',
    homeId: 'home-1',
    items: [
      aPantryItem({
        id: 'stack-oats',
        item: { id: 'oats' },
        name: 'Oats',
        unit: { symbol: 'g' },
        brand: 'Hillside',
      }),
    ],
  }),
  aShoppingList({
    id: 'list-1',
    lines: [
      aListLine({ id: 'line-oats', name: 'Oats', itemId: 'oats' }),
      aListLine({ id: 'line-milk', name: 'Milk', itemId: 'milk', unit: 'L' }),
      aListLine({
        id: 'line-candles',
        name: 'Birthday candles',
        catalogItem: null,
      }),
    ],
  }),
  aRecipe({
    id: 'recipe-1',
    lines: [
      { id: 'rl-flour', name: 'flour', item: { id: 'flour' } },
      { id: 'rl-milk', name: 'milk', item: { id: 'milk' } },
    ],
  }),
];

describe('useHeldItems', () => {
  it('lists each catalog item the held rows name once, with the unit and brand its row holds', () => {
    const { result } = renderHookOnDevice(() => useHeldItems(), {
      seed: HELD,
    });

    expect(result.current).toEqual([
      expect.objectContaining({
        id: 'oats',
        name: 'Oats',
        unit: expect.objectContaining({ symbol: 'g' }),
        brand: expect.objectContaining({ name: 'Hillside' }),
      }),
      expect.objectContaining({
        id: 'milk',
        name: 'Milk',
        unit: expect.objectContaining({ symbol: 'L' }),
        brand: null,
      }),
      expect.objectContaining({ id: 'flour', unit: null, brand: null }),
    ]);
  });

  it('lists nothing while the device holds no rows', () => {
    const { result } = renderHookOnDevice(() => useHeldItems());

    expect(result.current).toEqual([]);
  });
});
