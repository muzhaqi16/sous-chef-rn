import { foodsOutIn, type FoodRow } from '../outOfStock';

type Row = FoodRow & { id: string };

/** A row of a food of its own with some left, unless said. */
const row = (id: string, over: Partial<FoodRow> = {}): Row => ({
  id,
  itemId: `item-${id}`,
  foodId: over.itemId ?? `item-${id}`,
  coveredFoodIds: [],
  name: id,
  heldQuantity: 1,
  ...over,
});

const empty = (id: string, over: Partial<FoodRow> = {}): Row =>
  row(id, { heldQuantity: 0, ...over });

/** Two per cent milk, a kind of milk, whatever its brand. */
const TWO_PERCENT = {
  foodId: 'two-percent',
  coveredFoodIds: ['milk', 'two-percent'],
};

describe('the foods a pantry is out of', () => {
  it.each<[string, Row[], string[]]>([
    [
      'one with nothing left, and no other',
      [empty('salt'), row('eggs')],
      ['salt'],
    ],
    [
      'not one another brand is held of',
      [empty('dairyland', TWO_PERCENT), row('farmhouse', TWO_PERCENT)],
      [],
    ],
    [
      'one whose every brand is finished once, as the first listed',
      [empty('farmhouse', TWO_PERCENT), empty('dairyland', TWO_PERCENT)],
      ['farmhouse'],
    ],
    [
      'not the general food while a kind of it is held',
      [
        empty('milk', { itemId: 'milk', coveredFoodIds: ['milk'] }),
        row('farmhouse', TWO_PERCENT),
      ],
      [],
    ],
    [
      'a kind of it while only another kind is held',
      [
        empty('whole', {
          foodId: 'whole-milk',
          coveredFoodIds: ['milk', 'whole-milk'],
        }),
        row('farmhouse', TWO_PERCENT),
      ],
      ['whole'],
    ],
    [
      'not one held in another unit',
      [
        empty('rice-bags', { itemId: 'rice' }),
        row('rice-lb', { itemId: 'rice' }),
      ],
      [],
    ],
    [
      'every food the catalog has not placed on its own',
      [empty('cereal'), empty('granola'), row('muesli')],
      ['cereal', 'granola'],
    ],
  ])('lists %s', (_case, stacks, out) => {
    expect(foodsOutIn(stacks, { byName: false }).map(({ id }) => id)).toEqual(
      out,
    );
  });

  it.each([
    ['is one food without an account', true, []],
    ['is not with one, whose server says which foods are one', false, ['a']],
  ])('a name written another way %s', (_case, byName, out) => {
    const stacks = [
      empty('a', { name: 'Oat Milk' }),
      row('b', { name: 'oat  milk' }),
    ];

    expect(foodsOutIn(stacks, { byName }).map(({ id }) => id)).toEqual(out);
  });
});
