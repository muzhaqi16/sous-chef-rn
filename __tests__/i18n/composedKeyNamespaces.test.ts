import {
  PRIORITY_OPTIONS,
  priorityOptionOf,
  priorityValueOf,
} from '#features/shoppingList/utils/priority';

describe('shopping-list priority options', () => {
  it('maps each option to its API integer and back', () => {
    // The API reads 0 low, 1 medium, 2 high; an option's index is that value.
    expect(PRIORITY_OPTIONS.map(priorityValueOf)).toEqual([0, 1, 2]);
    expect([0, 1, 2].map(priorityOptionOf)).toEqual(['low', 'medium', 'high']);
    expect(priorityOptionOf(3)).toBeUndefined();
  });
});
