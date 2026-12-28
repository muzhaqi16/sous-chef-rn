import {
  aPantry,
  aPantryItem,
  type EstimatedUnitSeed,
  type RankedUnitSeed,
} from '#/test-utils/builders/pantry';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { useOperationUnits, PantryOperation } from '../useOperationUnits';

const STACK = 'pantry-item-1';

/** A stack counted in grams, used and restocked in the units given. */
const stackUsedIn = (
  useUnits: readonly RankedUnitSeed[],
  restockUnits: readonly RankedUnitSeed[] = [],
  estimatedUnits: readonly EstimatedUnitSeed[] = [],
): Seed =>
  aPantry({
    id: 'p1',
    items: [
      aPantryItem({
        id: STACK,
        unit: { symbol: 'g', type: 'WEIGHT' },
        useUnits,
        restockUnits,
        estimatedUnits,
      }),
    ],
  });

const GRAMS: RankedUnitSeed = { symbol: 'g', type: 'WEIGHT' };

const unitsOf = (
  operation: PantryOperation,
  seed: Seed[] = [],
  options: { consumeUnitId?: string; pantryItemId?: string } = {},
) =>
  renderHookOnDevice(
    () =>
      useOperationUnits({
        pantryItemId: STACK,
        trackingUnitId: 'unit-g',
        trackingUnitType: 'WEIGHT',
        operation,
        ...options,
      }),
    { seed },
  ).result.current;

const ids = (units: readonly { unitId: string }[]) =>
  units.map(unit => unit.unitId);

describe('useOperationUnits', () => {
  describe("the stack's own list", () => {
    const usedOrBought = stackUsedIn([GRAMS], [{ symbol: 'bag' }]);

    it.each([PantryOperation.Consume, PantryOperation.Waste])(
      '%s offers the units a use takes',
      operation => {
        const units = unitsOf(operation, [usedOrBought]);

        expect(units.loading).toBe(false);
        expect(ids(units.allUnits)).toEqual(['unit-g']);
      },
    );

    it('a restock offers the units a restock takes', () => {
      expect(
        ids(unitsOf(PantryOperation.Restock, [usedOrBought]).allUnits),
      ).toEqual(['unit-bag']);
    });
  });

  it('waits for a stack the device does not hold, and for nothing with no stack', () => {
    const waiting = unitsOf(PantryOperation.Consume);
    expect(waiting.loading).toBe(true);
    expect(waiting.groups).toEqual([]);
    expect(waiting.defaultUnit).toBeNull();

    const none = unitsOf(PantryOperation.Consume, [], {
      pantryItemId: undefined,
    });
    expect(none.loading).toBe(false);
    expect(none.allUnits).toEqual([]);
  });

  it("groups units by type, as ranked, the tracking unit's type first", () => {
    const { groups } = unitsOf(PantryOperation.Consume, [
      stackUsedIn([
        { symbol: 'ml', type: 'VOLUME' },
        GRAMS,
        { symbol: 'pc' },
        { symbol: 'oz', type: 'WEIGHT' },
      ]),
    ]);

    expect(groups.map(group => [group.label, ids(group.units)])).toEqual([
      ['Weight', ['unit-g', 'unit-oz']],
      ['Volume', ['unit-ml']],
      ['Count', ['unit-pc']],
    ]);
  });

  describe('default unit', () => {
    it('opens on the first ranked, with its increment and fractions', () => {
      const units = unitsOf(PantryOperation.Consume, [
        stackUsedIn([
          { ...GRAMS, increment: 50, fractions: [0.25, 0.5, 0.75] },
          { symbol: 'ml', type: 'VOLUME' },
        ]),
      ]);

      expect(units.defaultUnit).toEqual({
        unitId: 'unit-g',
        unit: expect.objectContaining({ symbol: 'g' }),
        unitType: 'WEIGHT',
        isTrackingUnit: true,
      });
      expect(units.defaultIncrement).toBe(50);
      expect(units.defaultCommonFractions).toEqual([0.25, 0.5, 0.75]);
    });

    it('is what the stack is kept in, before the server ranks its units', () => {
      const units = unitsOf(PantryOperation.Consume, [stackUsedIn([])]);

      expect(units.defaultUnit?.unitId).toBe('unit-g');
      expect(units.defaultIncrement).toBeNull();
      expect(units.defaultCommonFractions).toBeNull();
    });

    // Honey held in grams, used by the tablespoon. The server leads with the
    // unit once it has it, so this is a use it has not answered yet.
    describe('a stack last used in tablespoons', () => {
      const TBSP: RankedUnitSeed = { symbol: 'tbsp', type: 'VOLUME' };
      const defaultFor = (operation: PantryOperation, units = [GRAMS, TBSP]) =>
        unitsOf(operation, [stackUsedIn(units)], { consumeUnitId: 'unit-tbsp' })
          .defaultUnit?.unitId;

      it('opens the next use on it, ahead of the first rank', () => {
        expect(defaultFor(PantryOperation.Consume)).toBe('unit-tbsp');
      });

      it('leaves waste on the first rank', () => {
        expect(defaultFor(PantryOperation.Waste)).toBe('unit-g');
      });

      it('falls back once the stack no longer takes it', () => {
        expect(defaultFor(PantryOperation.Consume, [GRAMS])).toBe('unit-g');
      });

      it('opens on it where only an estimate reaches it, which no first use does', () => {
        const honey = [stackUsedIn([GRAMS], [GRAMS], [{ ...TBSP, takes: 21 }])];
        const offered = (
          operation: PantryOperation,
          consumeUnitId?: string,
        ) => {
          const units = unitsOf(operation, honey, { consumeUnitId });
          return [units.defaultUnit?.unitId, ids(units.allUnits)];
        };
        const both = ['unit-g', 'unit-tbsp'];

        expect(offered(PantryOperation.Consume, 'unit-tbsp')).toEqual([
          'unit-tbsp',
          both,
        ]);
        expect(offered(PantryOperation.Consume)).toEqual(['unit-g', both]);
        expect(offered(PantryOperation.Waste)).toEqual(['unit-g', both]);
        expect(offered(PantryOperation.Restock)).toEqual([
          'unit-g',
          ['unit-g'],
        ]);
      });
    });
  });
});
