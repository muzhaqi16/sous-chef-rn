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

const idsOut = (stacks: Row[], byName: boolean) =>
  foodsOutIn(stacks, { byName }).map(food => food.map(({ id }) => id));

describe('the foods a pantry is out of', () => {
  it.each<[string, Row[], string[][]]>([
    [
      'one with nothing left, and no other',
      [empty('salt'), row('eggs')],
      [['salt']],
    ],
    [
      'not one another brand is held of',
      [empty('dairyland', TWO_PERCENT), row('farmhouse', TWO_PERCENT)],
      [],
    ],
    [
      'one whose every brand is finished once, with each of them',
      [
        empty('farmhouse', TWO_PERCENT),
        empty('salt'),
        empty('dairyland', TWO_PERCENT),
      ],
      [['farmhouse', 'dairyland'], ['salt']],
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
      [['whole']],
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
      [['cereal'], ['granola']],
    ],
  ])('lists %s', (_case, stacks, out) => {
    expect(idsOut(stacks, false)).toEqual(out);
  });

  it.each([
    ['is one food without an account', true, []],
    ['is not with one, whose server says which foods are one', false, [['a']]],
  ])('a name written another way %s', (_case, byName, out) => {
    const stacks = [
      empty('a', { name: 'Oat Milk' }),
      row('b', { name: 'oat  milk' }),
    ];

    expect(idsOut(stacks, byName)).toEqual(out);
  });

  it('are the same whatever order the stacks come in, one joining two others too', () => {
    const typed = empty('typed', { name: 'Oat milk' });
    const picked = empty('picked', { name: 'Oatly', foodId: 'oat-milk' });
    const both = empty('both', { name: 'oat milk', foodId: 'oat-milk' });

    expect(idsOut([typed, picked, both], true)).toEqual([
      ['typed', 'picked', 'both'],
    ]);
    expect(idsOut([both, picked, typed], true)).toEqual([
      ['both', 'picked', 'typed'],
    ]);
  });
});
