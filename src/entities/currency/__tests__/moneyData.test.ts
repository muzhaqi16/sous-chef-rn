import { moneyOf } from '../moneyData';

describe('money the API states', () => {
  it('reads its amount as a number in its currency', () => {
    expect(moneyOf({ amount: '12.34', currencyCode: 'EUR' })).toEqual({
      amount: 12.34,
      currencyCode: 'EUR',
    });
  });
});
