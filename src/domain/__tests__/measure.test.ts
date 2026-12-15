import { UnitSystem } from '#graphql/generated/schemaTypes';
import { UnitType } from '#graphql/generated/schemaTypes';
import {
  currentReading,
  readingOf,
  resolveReadingSystem,
  type MeasureShape,
} from '../measure';
import { formatReading } from '#utils/formatQuantity';

const lb = { symbol: 'lb', isDisplayedAsFraction: false };
const kg = { symbol: 'kg', isDisplayedAsFraction: false };
const g = { symbol: 'g', isDisplayedAsFraction: false };
const cup = { symbol: 'cup', isDisplayedAsFraction: true };
const can = {
  symbol: 'can',
  isDisplayedAsFraction: false,
  type: UnitType.Count,
};

// The API climbs from the base whatever the stored unit: 1360.78 g and 48 oz
// both read 3 lb.
const honey: MeasureShape = {
  metric: { value: 1.36, ...kg },
  imperial: { value: 3, ...lb },
};

describe('reading an amount in the user’s unit system', () => {
  it.each([
    [UnitSystem.Imperial, '3 lb'],
    [UnitSystem.Metric, '1.36 kg'],
  ] as const)('reads %s as %s', (system, text) => {
    expect(formatReading(readingOf(honey, system))).toBe(text);
  });

  it('never converts a count', () => {
    const twoCans: MeasureShape = {
      metric: { value: 2, ...can },
      imperial: { value: 2, ...can },
    };
    expect(formatReading(readingOf(twoCans, UnitSystem.Metric))).toBe('2 cans');
    expect(formatReading(readingOf(twoCans, UnitSystem.Imperial))).toBe(
      '2 cans',
    );
  });

  it('writes a unit cooks halve as a fraction', () => {
    const flour: MeasureShape = {
      metric: { value: 180, ...g },
      imperial: { value: 1.5, ...cup },
    };
    expect(formatReading(readingOf(flour, UnitSystem.Imperial))).toBe(
      '1 1/2 cups',
    );
  });
});

describe('the system an amount is read in', () => {
  it.each([
    [UnitSystem.Metric, UnitSystem.Imperial, UnitSystem.Metric],
    [UnitSystem.Imperial, UnitSystem.Metric, UnitSystem.Imperial],
    [UnitSystem.System, UnitSystem.Imperial, UnitSystem.Imperial],
    [UnitSystem.System, UnitSystem.Metric, UnitSystem.Metric],
    [undefined, undefined, UnitSystem.Metric],
  ])('%s on a %s device reads %s', (preferred, device, expected) => {
    expect(resolveReadingSystem(preferred, device)).toBe(expected);
  });
});

describe('a reading kept only while it describes the stored figure', () => {
  const stored1360g = {
    value: 1360.78,
    unitId: 'unit-g',
    ...honey,
  };

  it('reads the measure while the stored figure is the one it was read from', () => {
    expect(
      currentReading(
        stored1360g,
        { value: 1360.78, unitId: 'unit-g' },
        UnitSystem.Imperial,
      ),
    ).toEqual({ value: 3, ...lb });
  });

  // A local use moved the stack to 1000 g; only the server can say what that
  // reads in pounds, so the stored figure shows until it answers.
  it('gives way once a local write moved the stored figure', () => {
    expect(
      currentReading(
        stored1360g,
        { value: 1000, unitId: 'unit-g' },
        UnitSystem.Imperial,
      ),
    ).toBeNull();
  });

  it('gives way once the stored unit changed', () => {
    expect(
      currentReading(
        stored1360g,
        { value: 1360.78, unitId: 'unit-oz' },
        UnitSystem.Imperial,
      ),
    ).toBeNull();
  });

  it('has nothing to read without a measure or a stored figure', () => {
    expect(
      currentReading(null, { value: 1, unitId: 'unit-g' }, UnitSystem.Metric),
    ).toBeNull();
    expect(
      currentReading(
        stored1360g,
        { value: null, unitId: 'unit-g' },
        UnitSystem.Metric,
      ),
    ).toBeNull();
  });

  it('writes half a can as every count reads', () => {
    expect(formatReading({ value: 1.5, ...can })).toBe('1 1/2 cans');
  });
});
