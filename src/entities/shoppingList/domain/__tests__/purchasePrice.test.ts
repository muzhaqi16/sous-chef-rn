import {
  shownUnitPrice,
  totalFromUnitPrice,
  unitPriceFromTotal,
} from '../purchasePrice';

// The API records roundMoney(unitPrice × quantity), so an unrounded 10 / 3
// records 10.00 where a cent-rounded 3.33 would record 9.99.
describe('unitPriceFromTotal', () => {
  it.each([
    ['divides the total paid by the quantity, unrounded', 10, 3, 10 / 3],
    ['passes an unknown price through', null, 2, null],
    ['leaves the total alone when the quantity cannot divide it', 3, 0, 3],
  ])('%s', (_case, total, quantity, unitPrice) => {
    expect(unitPriceFromTotal(total, quantity)).toBe(unitPrice);
  });
});

describe('totalFromUnitPrice', () => {
  it.each([
    ['multiplies by the quantity, rounded to cents', 4.99, 3, 14.97],
    ['passes an unknown estimate through', null, 2, null],
    ['uses the estimate as-is with no quantity to multiply by', 4.99, 0, 4.99],
  ])('%s', (_case, unitPrice, quantity, total) => {
    expect(totalFromUnitPrice(unitPrice, quantity)).toBe(total);
  });
});

describe('shownUnitPrice', () => {
  it.each([
    ['splits a total across a quantity other than one', 3, 2, 1.5],
    ['shows nothing for one, where the split is the total', 3, 1, null],
    ['shows nothing for an unusable quantity', 3, 0, null],
    ['shows nothing for no quantity', 3, null, null],
    ['shows nothing for no total', null, 2, null],
  ])('%s', (_case, total, quantity, shown) => {
    expect(shownUnitPrice(total, quantity)).toBe(shown);
  });
});
