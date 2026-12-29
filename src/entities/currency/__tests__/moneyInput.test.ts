import {
  AMOUNT_SCALE,
  RATE_SCALE,
  currencyAmountInputOf,
  decimalOf,
  unitPriceInputOf,
} from '../moneyInput';

describe('money on the wire', () => {
  it.each([
    [4.49, AMOUNT_SCALE, '4.49'],
    [12, AMOUNT_SCALE, '12'],
    [0.1 + 0.2, AMOUNT_SCALE, '0.3'],
    [1 / 3, AMOUNT_SCALE, '0.3333'],
    [999999999.1234, AMOUNT_SCALE, '999999999.1234'],
    [0.00004, AMOUNT_SCALE, '0'],
    [1e-7, RATE_SCALE, '0.0000001'],
    [0.0000004, RATE_SCALE, '0.0000004'],
    [0, RATE_SCALE, '0'],
    [123456.78901234567, RATE_SCALE, '123456.789012346'],
  ])('writes %p at %p places as %p', (value, scale, written) => {
    expect(decimalOf(value, scale)).toBe(written);
  });

  it('sends a total at an amount’s places and a price per unit at a rate’s', () => {
    const money = { amount: 1 / 3, currencyCode: 'USD' };

    expect(currencyAmountInputOf(money)).toEqual({
      amount: '0.3333',
      currencyCode: 'USD',
    });
    expect(unitPriceInputOf(money, { id: 'kg' })).toEqual({
      money: { amount: '0.3333333333', currencyCode: 'USD' },
      per: { value: 1, unit: { id: 'kg' } },
    });
  });
});
