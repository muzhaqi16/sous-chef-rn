import { stockAmountOf } from '#domain/stockAmount';
import { stockAmountInputOf } from '../stockAmountInput';

const GRAMS = { id: 'u-g' };

describe('the amount a write records', () => {
  it('states the unit the amount names', () => {
    expect(
      stockAmountInputOf(stockAmountOf(2, { unitId: 'u-kg' }), GRAMS),
    ).toEqual({ measured: { value: 2, unit: { id: 'u-kg' } } });
  });

  it('states the unit of the record it lands on when the amount names none', () => {
    expect(stockAmountInputOf(stockAmountOf(3), GRAMS)).toEqual({
      measured: { value: 3, unit: GRAMS },
    });
  });

  it('keeps a typed amount as the person wrote it', () => {
    expect(
      stockAmountInputOf(
        { measured: { quantity: '1 1/2', unitId: 'u-cup' } },
        GRAMS,
      ),
    ).toEqual({ measured: { value: '1 1/2', unit: { id: 'u-cup' } } });
  });

  it('counts packages with their size and counting unit', () => {
    expect(
      stockAmountInputOf(
        stockAmountOf(2, {
          asPackages: true,
          packageSize: { netWeight: 500, netWeightUnitId: 'u-g' },
          unitId: 'u-can',
        }),
        GRAMS,
      ),
    ).toEqual({
      packages: {
        count: 2,
        size: { value: 500, unit: { id: 'u-g' } },
        unit: { id: 'u-can' },
      },
    });
  });

  it('leaves the size and unit of bare packages to the server', () => {
    expect(
      stockAmountInputOf(stockAmountOf(1, { asPackages: true }), GRAMS),
    ).toEqual({ packages: { count: 1 } });
  });
});
