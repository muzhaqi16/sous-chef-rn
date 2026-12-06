import { renderHook } from '@testing-library/react-native';
import type { MockPart } from '#/test-utils/apolloMockProvider';
import { UnitType, UnitRole, UnitSource } from '#graphql/generated/schemaTypes';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  landStackUnits,
  type RankedUnitFixture,
} from '#/test-utils/fixtures/pantryFixtures';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';
import { useOperationUnits, PantryOperation } from '../useOperationUnits';

const STACK = 'pantry-item-1';

function makeRankedUnit(
  overrides: MockPart<RankedUnitFixture> = {},
): MockPart<RankedUnitFixture> {
  return {
    __typename: 'RankedUnit',
    rank: 1,
    source: UnitSource.Auto,
    defaultIncrement: null,
    commonFractions: null,
    isWholeContainer: false,
    unit: asAbbreviation({
      __typename: 'Unit',
      id: 'unit-1',
      name: 'gram',
      symbol: 'g',
      type: UnitType.Weight,
      unitRole: UnitRole.Measurement,
      commonFractions: null,
      displayAsFraction: false,
      hasStandardCountFactor: false,
    }),
    ...overrides,
  };
}

const unitOf = (
  id: string,
  symbol: string,
  type: UnitType,
  role: UnitRole = UnitRole.Measurement,
) =>
  asAbbreviation({
    __typename: 'Unit',
    id,
    name: id,
    symbol,
    type,
    unitRole: role,
    commonFractions: null,
    displayAsFraction: false,
    hasStandardCountFactor: false,
  });

const render = (
  operation: PantryOperation,
  options: { consumeUnitId?: string; pantryItemId?: string } = {},
) =>
  renderHook(() =>
    useOperationUnits({
      pantryItemId: STACK,
      trackingUnitId: 'unit-1',
      trackingUnitType: UnitType.Weight,
      operation,
      ...options,
    }),
  ).result;

beforeEach(openReplicaForSeeds);
afterEach(dropReplicaForSeeds);

describe('useOperationUnits', () => {
  describe("the stack's own list", () => {
    it.each([PantryOperation.Consume, PantryOperation.Waste])(
      '%s offers the units a use takes',
      operation => {
        landStackUnits(STACK, {
          consumptionUnits: [makeRankedUnit()],
          restockUnits: [
            makeRankedUnit({ unit: unitOf('u-bag', 'bag', UnitType.Count) }),
          ],
        });

        const result = render(operation);

        expect(result.current.loading).toBe(false);
        expect(result.current.allUnits.map(unit => unit.unitId)).toEqual([
          'unit-1',
        ]);
      },
    );

    it('a restock offers the units a restock takes', () => {
      landStackUnits(STACK, {
        consumptionUnits: [makeRankedUnit()],
        restockUnits: [
          makeRankedUnit({ unit: unitOf('u-bag', 'bag', UnitType.Count) }),
        ],
      });

      const result = render(PantryOperation.Restock);

      expect(result.current.allUnits.map(unit => unit.unitId)).toEqual([
        'u-bag',
      ]);
    });

    it('keeps every unit the server lists, as it ranks them', () => {
      landStackUnits(STACK, {
        consumptionUnits: [
          makeRankedUnit({
            unit: unitOf('dozen', 'dozen', UnitType.Count, UnitRole.Portion),
          }),
          makeRankedUnit({
            rank: 2,
            source: UnitSource.Curated,
            unit: unitOf('bulb', 'bulb', UnitType.Count, UnitRole.Portion),
          }),
        ],
      });

      const result = render(PantryOperation.Consume);

      expect(result.current.allUnits.map(unit => unit.unitId)).toEqual([
        'dozen',
        'bulb',
      ]);
    });
  });

  it('waits for a stack the device does not hold whole yet', () => {
    const result = render(PantryOperation.Consume);

    expect(result.current.loading).toBe(true);
    expect(result.current.groups).toEqual([]);
    expect(result.current.defaultUnit).toBeNull();
  });

  it('offers nothing, and waits for nothing, with no stack', () => {
    const result = render(PantryOperation.Consume, { pantryItemId: undefined });

    expect(result.current.loading).toBe(false);
    expect(result.current.allUnits).toEqual([]);
  });

  it("groups units by type, the tracking unit's type first", () => {
    landStackUnits(STACK, {
      consumptionUnits: [
        makeRankedUnit({ rank: 1, unit: unitOf('u-g', 'g', UnitType.Weight) }),
        makeRankedUnit({
          rank: 2,
          unit: unitOf('u-ml', 'ml', UnitType.Volume),
        }),
        makeRankedUnit({
          rank: 3,
          unit: unitOf('u-piece', 'pc', UnitType.Count, UnitRole.Portion),
        }),
        makeRankedUnit({
          rank: 4,
          unit: unitOf('u-oz', 'oz', UnitType.Weight),
        }),
      ],
    });

    const result = render(PantryOperation.Consume);

    expect(
      result.current.groups.map(group => [group.type, group.units.length]),
    ).toEqual([
      [UnitType.Weight, 2],
      [UnitType.Volume, 1],
      [UnitType.Count, 1],
    ]);
    expect(result.current.groups[0]?.label).toBe('Weight');
  });

  describe('default unit', () => {
    it('opens on the first ranked, with its increment and fractions', () => {
      landStackUnits(STACK, {
        consumptionUnits: [
          makeRankedUnit({
            rank: 1,
            source: UnitSource.TrackingUnit,
            defaultIncrement: 50,
            commonFractions: [0.25, 0.5, 0.75],
          }),
          makeRankedUnit({
            rank: 2,
            unit: unitOf('u-ml', 'ml', UnitType.Volume),
          }),
        ],
      });

      const result = render(PantryOperation.Consume);

      expect(result.current.defaultUnit).toEqual({
        unitId: 'unit-1',
        unit: expect.objectContaining({ symbol: 'g', name: 'gram' }),
        unitType: UnitType.Weight,
        isTrackingUnit: true,
        conversionRatio: null,
        conversionConfidence: null,
      });
      expect(result.current.defaultIncrement).toBe(50);
      expect(result.current.defaultCommonFractions).toEqual([0.25, 0.5, 0.75]);
    });

    it('is null with no units', () => {
      landStackUnits(STACK, {});

      const result = render(PantryOperation.Consume);

      expect(result.current.defaultUnit).toBeNull();
      expect(result.current.defaultIncrement).toBeNull();
      expect(result.current.defaultCommonFractions).toBeNull();
    });

    // Honey held in jars of grams, used by the tablespoon. The server leads
    // with the unit once it has it, so this is a use it has not answered yet.
    describe('a stack last used in tablespoons', () => {
      const grams = makeRankedUnit({ rank: 1 });
      const tbsp = makeRankedUnit({
        rank: 2,
        unit: unitOf('u-tbsp', 'tbsp', UnitType.Volume),
      });
      const defaultFor = (
        operation: PantryOperation,
        units = [grams, tbsp],
      ) => {
        landStackUnits(STACK, { consumptionUnits: units });
        return render(operation, { consumeUnitId: 'u-tbsp' }).current
          .defaultUnit?.unitId;
      };

      it('opens the next use on it, ahead of the first rank', () => {
        expect(defaultFor(PantryOperation.Consume)).toBe('u-tbsp');
      });

      it('leaves waste on the first rank', () => {
        expect(defaultFor(PantryOperation.Waste)).toBe('unit-1');
      });

      it('falls back once the stack no longer takes it', () => {
        expect(defaultFor(PantryOperation.Consume, [grams])).toBe('unit-1');
      });
    });
  });
});
