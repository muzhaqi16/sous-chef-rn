import {
  eggsShared,
  pantryActionShared as shared,
} from '#/test-utils/pantryActionShared';
import type { PantryActionSharedState } from '#features/pantry/types';
import { judgeDeduction } from '../judgeDeduction';

// A refusal is the amount field's message: the amount taken, else the message
// handed to `report`.
const onError = jest.fn();
const validateDeductionQuantity = (
  input: string,
  stock: PantryActionSharedState,
  verb: 'consume' | 'waste',
  report: (message: string) => void,
): number | null => {
  const judged = judgeDeduction(input, stock, verb);
  if (judged.ok) return judged.amount;
  report(judged.message);
  return null;
};

describe('judgeDeduction', () => {
  beforeEach(() => jest.clearAllMocks());

  it('names the available cap as a cooking fraction', () => {
    expect(
      validateDeductionQuantity('2', shared(1.25), 'consume', onError),
    ).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('1 1/4 cups'));
  });

  it('names the cap in decimals for a unit not shown as a fraction', () => {
    expect(
      validateDeductionQuantity(
        '1',
        shared(0.25, {
          trackingUnit: { symbol: 'kg' },
          activeUnit: { symbol: 'kg' },
          displayAsFractionOf: () => false,
        }),
        'consume',
        onError,
      ),
    ).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('0.25 kg'));
  });

  it('rounds an available quantity no fraction fits to three decimals', () => {
    expect(
      validateDeductionQuantity('200', shared(177.4412), 'waste', onError),
    ).toBeNull();
    expect(onError).toHaveBeenCalledWith(
      "You can't throw out more than you have (177.441 cups)",
    );
  });

  it('reads a value that equals the whole stock to three places as the whole stock', () => {
    expect(
      validateDeductionQuantity('2.457', shared(2.4566), 'waste', onError),
    ).toBe(2.4566);
    expect(
      validateDeductionQuantity('1/3', shared(0.3338), 'waste', onError),
    ).toBe(0.3338);
    expect(
      validateDeductionQuantity('0.27', shared(0.2695), 'waste', onError),
    ).toBe(0.2695);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reads a value that displays as the whole stock as the whole stock', () => {
    // 1.3332 displays as "1 1/3".
    expect(
      validateDeductionQuantity('1 1/3', shared(1.3332), 'consume', onError),
    ).toBe(1.3332);
    expect(onError).not.toHaveBeenCalled();
  });

  it('refuses a fraction near a stock that displays as a decimal', () => {
    // 1.32 displays as "1.32", so "1 1/3" is more than is shown.
    expect(
      validateDeductionQuantity('1 1/3', shared(1.32), 'consume', onError),
    ).toBeNull();
    expect(onError).toHaveBeenCalledWith(
      "You can't use more than you have (1.32 cups)",
    );
  });

  it('records an amount below the stock as typed', () => {
    expect(
      validateDeductionQuantity('0.315', shared(0.34), 'consume', onError),
    ).toBe(0.315);
    expect(onError).not.toHaveBeenCalled();
  });

  it('refuses a value past the stock at the third decimal', () => {
    expect(
      validateDeductionQuantity('2.46', shared(2.456), 'waste', onError),
    ).toBeNull();
    expect(onError).toHaveBeenCalledWith(
      "You can't throw out more than you have (2.456 cups)",
    );
  });

  it('names the cap as the stack shows it when a dozen is more than is left', () => {
    expect(
      validateDeductionQuantity('1', eggsShared(11, 'doz'), 'consume', onError),
    ).toBeNull();
    expect(onError).toHaveBeenCalledWith(
      "You can't use more than you have (11 pc)",
    );
  });

  it('names a cap that is a common fraction of a dozen in dozens', () => {
    expect(
      validateDeductionQuantity('3', eggsShared(32, 'doz'), 'waste', onError),
    ).toBeNull();
    expect(onError).toHaveBeenCalledWith(
      "You can't throw out more than you have (2 2/3 doz)",
    );
  });

  it('reads a typed dozen fraction of the whole stock as the whole stock', () => {
    expect(
      validateDeductionQuantity(
        '0.917',
        eggsShared(11, 'doz'),
        'consume',
        onError,
      ),
    ).toBe(11 / 12);
    expect(onError).not.toHaveBeenCalled();
  });

  it.each<[string, 'pc' | 'doz', number, number | null]>([
    ['2', 'pc', 12, 2],
    ['1/2', 'pc', 12, null],
    ['1/4', 'doz', 12, 3 / 12],
    ['0.333', 'doz', 12, 4 / 12],
    ['1/8', 'doz', 12, null],
    // All there is goes as held, the part left of a broken one with it.
    ['2.5', 'pc', 2.5, 2.5],
    ['1.5', 'pc', 2.5, null],
  ])('takes %s %s of %d eggs as %s', (typed, unit, held, taken) => {
    expect(
      validateDeductionQuantity(
        typed,
        eggsShared(held, unit),
        'consume',
        onError,
      ),
    ).toBe(taken);
    expect(onError.mock.calls).toEqual(
      taken === null ? [['This is only counted in whole ones.']] : [],
    );
  });

  it('checks a dozen amount against the pieces held', () => {
    expect(
      validateDeductionQuantity('3', eggsShared(36, 'doz'), 'consume', onError),
    ).toBe(3);
    expect(
      validateDeductionQuantity(
        '3 1/12',
        eggsShared(36, 'doz'),
        'consume',
        onError,
      ),
    ).toBeNull();
    expect(onError).toHaveBeenCalledWith(
      "You can't use more than you have (3 doz)",
    );
  });
});

describe('conversion evidence', () => {
  it.each(['4', '4,5', '1/2'])(
    'keeps %s oz as pending intent when the pound conversion is unknown',
    input => {
      const expected = input === '4' ? 4 : input === '4,5' ? 4.5 : 0.5;
      expect(
        validateDeductionQuantity(
          input,
          shared(2, {
            exactFactor: null,
            activeUnitId: 'oz',
            trackingUnitId: 'lb',
            isConvertedUnit: true,
            availableInSelectedUnit: null,
          }),
          'consume',
          onError,
        ),
      ).toBe(expected);
    },
  );
  it('reports a refused conversion on the field without guessing a cap', () => {
    const report = jest.fn();
    expect(
      validateDeductionQuantity(
        '4',
        shared(2, {
          exactFactor: null,
          activeUnitId: 'oz',
          trackingUnitId: 'lb',
          isConvertedUnit: true,
          conversionUnavailable: true,
        }),
        'consume',
        report,
      ),
    ).toBeNull();
    expect(report).toHaveBeenCalledWith(
      'This unit cannot be converted. Choose another unit.',
    );
  });
  it('caps the stack own unit by its count when the conversion is refused', () => {
    const report = jest.fn();
    expect(
      validateDeductionQuantity(
        '1',
        shared(2, {
          exactFactor: null,
          activeUnitId: 'carton',
          trackingUnitId: 'carton',
          isConvertedUnit: false,
          availableInSelectedUnit: null,
          conversionUnavailable: true,
        }),
        'consume',
        report,
      ),
    ).toBe(1);
    expect(report).not.toHaveBeenCalled();
  });
  it('validates the converted cap rather than the package count', () => {
    expect(
      validateDeductionQuantity(
        '8',
        shared(1, {
          exactFactor: null,
          activeUnitId: 'fl-oz',
          trackingUnitId: 'carton',
          isConvertedUnit: true,
          availableInSelectedUnit: 64,
        }),
        'consume',
        onError,
      ),
    ).toBe(8);
  });
});
