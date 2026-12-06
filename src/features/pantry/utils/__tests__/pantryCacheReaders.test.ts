/**
 * The pantry answers "do I already stock this?" from the stacks the device
 * holds, so an add needs no round trip: offline the server cannot answer, and
 * on the replay path its refusal arrives with the existing ids stripped.
 */
import { UnitType } from '#graphql/generated/schemaTypes';
import { landListSeed } from '#/test-utils/apolloMockProvider';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { stackRow } from '#/test-utils/fixtures/pantryFixtures';
import {
  findCachedPantryItemDuplicate,
  readHeldStackUnit,
  readStackUnit,
} from '../pantryCacheReaders';

/** A stack the feed has landed, added on `day` of January. */
const stack = (
  id: string,
  itemName: string,
  itemId: string,
  {
    quantity = 1,
    unit = { id: 'unit-piece', type: UnitType.Count },
    day = 1,
    pantryId = 'p-1',
  }: {
    quantity?: number;
    unit?: { id: string; type: UnitType };
    day?: number;
    pantryId?: string;
  } = {},
) => ({
  ...stackRow(pantryId, { id, itemName, quantity }),
  itemId,
  item: { __typename: 'Item', id: itemId, version: 1 },
  unit: {
    __typename: 'Unit',
    ...unit,
    symbol: unit.id,
    displayAsFraction: false,
  },
  createdAt: `2026-01-0${day}T00:00:00.000Z`,
});

holdListsInReplica();

const brothAndApples = () =>
  landListSeed([
    stack('pi-1', 'Chicken Broth', 'item-broth', { quantity: 3 }),
    stack('pi-2', 'Tart Apples', 'item-apples', { day: 2 }),
  ]);

describe('findCachedPantryItemDuplicate', () => {
  it('finds the stack of a catalog item', () => {
    brothAndApples();

    expect(
      findCachedPantryItemDuplicate('p-1', { itemId: 'item-broth' }),
    ).toEqual({
      existingPantryItemId: 'pi-1',
      existingPantryItemIds: ['pi-1'],
      quantity: 3,
    });
  });

  it('returns null for a catalog item the pantry does not stock', () => {
    brothAndApples();

    expect(
      findCachedPantryItemDuplicate('p-1', { itemId: 'item-milk' }),
    ).toBeNull();
  });

  it('falls back to the item name when the caller has no catalog id', () => {
    brothAndApples();

    expect(
      findCachedPantryItemDuplicate('p-1', { itemName: '  tart APPLES ' }),
    ).toEqual({
      existingPantryItemId: 'pi-2',
      existingPantryItemIds: ['pi-2'],
      quantity: 1,
    });
  });

  it('prefers the catalog id over the name when both are given', () => {
    brothAndApples();

    // The id is the server's actual key; a name that disagrees must not win.
    expect(
      findCachedPantryItemDuplicate('p-1', {
        itemId: 'item-broth',
        itemName: 'Tart Apples',
      })?.existingPantryItemId,
    ).toBe('pi-1');
  });

  describe('a unit narrows the match to the stack the server would refuse', () => {
    // One active stack per item per unit: the same item in another unit is a
    // separate stack the server accepts, so it is not a duplicate.
    beforeEach(() => {
      landListSeed([
        stack('pi-ml', 'Oat Milk', 'item-oat', {
          quantity: 500,
          unit: { id: 'unit-ml', type: UnitType.Volume },
          day: 2,
        }),
        stack('pi-carton', 'Oat Milk', 'item-oat', {
          quantity: 2,
          unit: { id: 'unit-carton', type: UnitType.Count },
        }),
      ]);
    });

    it('matches the stack held in that unit', () => {
      expect(
        findCachedPantryItemDuplicate('p-1', {
          itemName: 'oat milk',
          unitId: 'unit-ml',
        }),
      ).toEqual({
        existingPantryItemId: 'pi-ml',
        existingPantryItemIds: ['pi-ml'],
        quantity: 500,
      });
    });

    it('returns null when the item is held only in other units', () => {
      expect(
        findCachedPantryItemDuplicate('p-1', {
          itemId: 'item-oat',
          unitId: 'unit-gram',
        }),
      ).toBeNull();
    });

    it('matches the oldest stack when no unit is given', () => {
      expect(
        findCachedPantryItemDuplicate('p-1', { itemId: 'item-oat' })
          ?.existingPantryItemId,
      ).toBe('pi-carton');
    });
  });

  it('does not match a stack in another pantry', () => {
    brothAndApples();

    expect(
      findCachedPantryItemDuplicate('p-2', { itemId: 'item-broth' }),
    ).toBeNull();
  });

  it('returns null without a pantry id or anything to match on', () => {
    brothAndApples();

    expect(
      findCachedPantryItemDuplicate(undefined, { itemId: 'item-broth' }),
    ).toBeNull();
    expect(
      findCachedPantryItemDuplicate('p-1', { itemName: '   ' }),
    ).toBeNull();
  });
});

describe('the unit a stack is held in', () => {
  beforeEach(() => {
    landListSeed([
      stack('pi-ml', 'Oat Milk', 'item-oat', {
        unit: { id: 'unit-ml', type: UnitType.Volume },
      }),
      stack('pi-carton', 'Oat Milk', 'item-oat', {
        unit: { id: 'unit-carton', type: UnitType.Count },
      }),
      stack('pi-rice', 'Rice', 'item-rice', {
        unit: { id: 'unit-g', type: UnitType.Weight },
      }),
    ]);
  });

  it('reads a held stack its unit and kind', () => {
    expect(readStackUnit('pi-rice')).toEqual({
      id: 'unit-g',
      type: UnitType.Weight,
    });
    expect(readStackUnit('pi-missing')).toBeNull();
  });

  it('prefers a counted stack when the item is held in several units', () => {
    expect(readHeldStackUnit('p-1', 'item-oat')).toEqual({
      id: 'unit-carton',
      type: UnitType.Count,
    });
  });

  it('falls back to the one stack held, whatever its kind', () => {
    expect(readHeldStackUnit('p-1', 'item-rice')).toEqual({
      id: 'unit-g',
      type: UnitType.Weight,
    });
  });

  it('is null for an item the pantry does not hold, or no pantry', () => {
    expect(readHeldStackUnit('p-1', 'item-eggs')).toBeNull();
    expect(readHeldStackUnit(undefined, 'item-oat')).toBeNull();
  });
});
