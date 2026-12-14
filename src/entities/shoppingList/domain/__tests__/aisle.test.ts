import { aisleAfter } from '../aisle';

describe('aisleAfter', () => {
  const walk = ['PRODUCE', 'BAKERY', 'DAIRY_EGGS', 'FROZEN'] as const;

  // An aisle skipped earlier on the walk is not lost behind the last one.
  it.each([
    [
      'the next aisle on the walk still holding lines',
      'BAKERY',
      ['PRODUCE', 'FROZEN'],
      'FROZEN',
    ],
    [
      'every aisle once the walk has nothing further',
      'FROZEN',
      ['PRODUCE'],
      'all',
    ],
  ] as const)('goes to %s', (_case, emptied, remaining, next) => {
    expect(aisleAfter(walk, emptied, remaining)).toBe(next);
  });
});
