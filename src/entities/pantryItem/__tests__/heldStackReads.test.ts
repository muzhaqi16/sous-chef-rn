import type { UnitType } from '#domain/measure';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theKitchenUnits, theReference } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  findHeldPantryItemDuplicate,
  holdsPantryItem,
  readHeldStackUnit,
  readStackUnit,
  useInTrackingUnit,
} from '../pantryItemData';

/** A stack of `item`, added on `day` of January. */
const stack = (
  id: string,
  name: string,
  item: string,
  {
    quantity = 1,
    unit = 'piece',
    type = 'COUNT',
    day = 1,
  }: { quantity?: number; unit?: string; type?: UnitType; day?: number } = {},
): PantryItemSeed =>
  aPantryItem({
    id,
    name,
    item: { id: item },
    quantity,
    unit: { symbol: unit, type },
    createdAt: `2026-01-0${day}T00:00:00.000Z`,
  });

const holds = (...items: PantryItemSeed[]) =>
  seedDevice(aPantry({ id: 'p-1', items }));

const brothAndApples = () =>
  holds(
    stack('pi-1', 'Chicken Broth', 'item-broth', { quantity: 3 }),
    stack('pi-2', 'Tart Apples', 'item-apples', { day: 2 }),
  );

/** Oat milk by the carton, and in mL added a day later. */
const oatMilkTwice = () =>
  holds(
    stack('pi-ml', 'Oat Milk', 'item-oat', {
      quantity: 500,
      unit: 'ml',
      type: 'VOLUME',
      day: 2,
    }),
    stack('pi-carton', 'Oat Milk', 'item-oat', { quantity: 2, unit: 'carton' }),
    stack('pi-rice', 'Rice', 'item-rice', { unit: 'g', type: 'WEIGHT' }),
  );

const duplicate = (id: string, quantity: number) => ({
  existingPantryItemId: id,
  existingPantryItemIds: [id],
  quantity,
});

describe('findHeldPantryItemDuplicate', () => {
  it('finds the stack of a catalog item, and nothing for one not stocked', () => {
    brothAndApples();

    expect(
      findHeldPantryItemDuplicate('p-1', { itemId: 'item-broth' }),
    ).toEqual(duplicate('pi-1', 3));
    expect(
      findHeldPantryItemDuplicate('p-1', { itemId: 'item-milk' }),
    ).toBeNull();
  });

  it('falls back to the name, as typed, with no catalog id', () => {
    brothAndApples();

    expect(
      findHeldPantryItemDuplicate('p-1', { itemName: '  tart APPLES ' }),
    ).toEqual(duplicate('pi-2', 1));
  });

  it('takes the catalog id over a name that disagrees', () => {
    brothAndApples();

    expect(
      findHeldPantryItemDuplicate('p-1', {
        itemId: 'item-broth',
        itemName: 'Tart Apples',
      })?.existingPantryItemId,
    ).toBe('pi-1');
  });

  // One active stack per item per unit: the item in another unit is a
  // separate stack the server accepts.
  it('narrows to the stack held in the unit, the oldest with none', () => {
    oatMilkTwice();

    expect(
      findHeldPantryItemDuplicate('p-1', {
        itemName: 'oat milk',
        unitId: 'unit-ml',
      }),
    ).toEqual(duplicate('pi-ml', 500));
    expect(
      findHeldPantryItemDuplicate('p-1', {
        itemId: 'item-oat',
        unitId: 'unit-gram',
      }),
    ).toBeNull();
    expect(
      findHeldPantryItemDuplicate('p-1', { itemId: 'item-oat' })
        ?.existingPantryItemId,
    ).toBe('pi-carton');
  });

  it('matches nothing in another pantry, with no pantry or nothing to match', () => {
    brothAndApples();

    expect(
      findHeldPantryItemDuplicate('p-2', { itemId: 'item-broth' }),
    ).toBeNull();
    expect(
      findHeldPantryItemDuplicate(undefined, { itemId: 'item-broth' }),
    ).toBeNull();
    expect(findHeldPantryItemDuplicate('p-1', { itemName: '   ' })).toBeNull();
  });
});

describe('the unit a stack is held in', () => {
  beforeEach(oatMilkTwice);

  it('reads a held stack its unit and kind', () => {
    expect(readStackUnit('pi-rice')).toEqual({ id: 'unit-g', type: 'WEIGHT' });
    expect(readStackUnit('pi-missing')).toBeNull();
  });

  it('prefers a counted stack of the item, else the one held', () => {
    expect(readHeldStackUnit('p-1', 'item-oat')).toEqual({
      id: 'unit-carton',
      type: 'COUNT',
    });
    expect(readHeldStackUnit('p-1', 'item-rice')).toEqual({
      id: 'unit-g',
      type: 'WEIGHT',
    });
  });

  it('is null for an item the pantry does not hold, or no pantry', () => {
    expect(readHeldStackUnit('p-1', 'item-eggs')).toBeNull();
    expect(readHeldStackUnit(undefined, 'item-oat')).toBeNull();
  });
});

describe('holdsPantryItem', () => {
  it('says whether the device holds the stack', () => {
    brothAndApples();

    expect(holdsPantryItem('pi-1')).toBe(true);
    expect(holdsPantryItem('pi-missing')).toBe(false);
  });
});

describe('useInTrackingUnit', () => {
  /** Eggs counted by the piece, and the conversion with a dozen known. */
  const eggsByThePiece = () => {
    const { result } = renderHookOnDevice(useInTrackingUnit, {
      seed: [
        aPantry({ id: 'p-1', items: [stack('eggs', 'Eggs', 'item-eggs')] }),
        theReference({
          units: [
            {
              id: 'unit-doz',
              symbol: 'doz',
              type: 'COUNT',
              hasStandardCountFactor: true,
              baseUnitId: 'unit-piece',
              conversionFactor: 12,
            },
          ],
        }),
      ],
    });
    return result.current;
  };

  it("reads an amount in the stack's own unit, or none, as stated", () => {
    const convert = eggsByThePiece();

    expect(convert('eggs', 3, 'unit-piece')).toBe(3);
    expect(convert('eggs', 3, null)).toBe(3);
  });

  it('counts a dozen as the pieces it holds', () => {
    expect(eggsByThePiece()('eggs', 2, 'unit-doz')).toBe(24);
  });

  it('converts one weight to another, and never a volume to a weight', () => {
    const { result } = renderHookOnDevice(useInTrackingUnit, {
      seed: [
        aPantry({
          id: 'p-1',
          items: [
            stack('flour', 'Flour', 'item-flour', {
              unit: 'kg',
              type: 'WEIGHT',
            }),
          ],
        }),
        theKitchenUnits(),
      ],
    });

    expect(result.current('flour', 500, 'unit-g')).toBe(0.5);
    expect(result.current('flour', 1, 'unit-cup')).toBeNull();
  });

  it('is null for a unit with no known factor', () => {
    expect(eggsByThePiece()('eggs', 2, 'unit-cup')).toBeNull();
  });
});
