import {
  formatQuantityDisplay,
  formatQuantityForDisplay,
  formatQuantityForInput,
  formatQuantityWithUnit,
} from '../formatQuantity';
import { formatNutritionValue } from '../formatters/nutrition';
import { parseDecimalInput } from '../parseDecimalInput';
import { getDeviceDecimalSeparator } from '#i18n/deviceLocale';

jest.mock('#i18n/deviceLocale', () => ({
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

const onDeviceWithSeparator = (separator: '.' | ',') => {
  (getDeviceDecimalSeparator as jest.Mock).mockReturnValue(separator);
};

/**
 * A quantity seeded into a field and read back unchanged must be the same
 * quantity. Raising the displayed precision to three decimals made every
 * eighth and every third ambiguous with thousands grouping on a comma device,
 * so `1.125` read back as `1125`.
 */

beforeEach(() => onDeviceWithSeparator(','));

describe('a quantity written by the app and read back by the app', () => {
  // `formatQuantityForInput` is the ONE seed for an editable quantity, and it
  // writes the device's separator. Seeding with a display formatter instead
  // writes a period, which the same device then reads as grouping.
  it.each([1.125, 1.333, 1.375, 1.625, 2.667, 0.125, 12.5])(
    'round-trips %p through the field it seeds',
    value => {
      const seeded = formatQuantityForInput(value, { notation: 'decimal' });
      expect(parseDecimalInput(seeded)).toBeCloseTo(value, 3);
    },
  );

  it('reads a typed thousand as a thousand', () => {
    // The grouping heuristic is deliberate and separately tested; nothing here
    // may change what a person typing `1.234` on a comma device means.
    expect(parseDecimalInput('1.234')).toBe(1234);
  });
});

describe('an amount on screen', () => {
  it("is written with the device's separator, as its field is", () => {
    const decimal = { notation: 'decimal' } as const;

    expect(formatQuantityWithUnit(226.796, { symbol: 'g' }, decimal)).toBe(
      '226,796 g',
    );
    expect(formatQuantityForDisplay(1.97)).toBe(
      formatQuantityForInput(1.97, decimal),
    );
    expect(formatQuantityDisplay(1500, { symbol: 'g' })).toBe('1,5 kg');
    expect(formatNutritionValue(5.46, 'g')).toBe('5,5 g');
  });

  it('keeps a cooking fraction and a whole number as they are', () => {
    expect(formatQuantityForDisplay(1.25)).toBe('1 1/4');
    expect(formatQuantityForDisplay(3)).toBe('3');
  });
});

describe('stored entry text is service text', () => {
  // `quantityInput` is what the API echoes back, so its separator is always a
  // period regardless of the device.
  it.each([
    ['1.125', '1 1/8'],
    ['1.333', '1 1/3'],
    ['0.125', '1/8'],
  ])('renders %s as %s', (quantityInput, rendered) => {
    expect(formatQuantityForDisplay(null, { quantityInput })).toBe(rendered);
  });

  it('still keeps text no parser can read', () => {
    expect(formatQuantityForDisplay(1, { quantityInput: 'a pinch' })).toBe(
      'a pinch',
    );
  });
});
