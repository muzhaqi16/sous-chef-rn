import type { DecimalsOf } from '#hooks/settings/useMoney';
import { formatCurrency } from '#utils/formatters/number';
import { suggestedLineCost } from '../suggestedLineCost';

const DECIMALS = new Map([
  ['EUR', 2],
  ['JPY', 0],
]);
const decimalsOf: DecimalsOf = code => DECIMALS.get(code);

describe('suggestedLineCost', () => {
  it.each([
    [
      "the line's quantity at its suggestion, in the suggestion's currency",
      { amount: 4.99, currencyCode: 'EUR' },
      3,
      formatCurrency(14.97, 'EUR', 2),
    ],
    ['nothing without a suggestion', null, 3, null],
    [
      'nothing without its currency',
      { amount: 4.99, currencyCode: '' },
      3,
      null,
    ],
    [
      'nothing that rounds to nothing in its currency',
      { amount: 0.4, currencyCode: 'JPY' },
      1,
      null,
    ],
    [
      'two places in a currency the device has no table entry for',
      { amount: 0.4, currencyCode: 'CHF' },
      1,
      formatCurrency(0.4, 'CHF', undefined),
    ],
  ])('prices %s', (_case, price, quantity, cost) => {
    expect(suggestedLineCost(price, quantity, decimalsOf)).toBe(cost);
  });
});
