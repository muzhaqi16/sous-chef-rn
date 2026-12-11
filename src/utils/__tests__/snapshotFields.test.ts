import { snapshotFields } from '../snapshotFields';

describe('snapshotFields', () => {
  it('omits a key the read did not carry', () => {
    const previous = snapshotFields(
      { customMealName: 'Soup' },
      { customMealName: null, recipe: { __typename: 'Recipe', id: 'r-1' } },
    );

    expect('customMealName' in previous).toBe(true);
    expect('recipe' in previous).toBe(false);
  });

  it('keeps a genuinely null value as null', () => {
    const previous = snapshotFields(
      { customMealName: null, recipe: null },
      { customMealName: 'Soup', recipe: { __typename: 'Recipe', id: 'r-1' } },
    );

    expect(previous).toEqual({ customMealName: null, recipe: null });
  });

  it('snapshots only the keys the update will write', () => {
    const previous = snapshotFields(
      { name: 'Fridge', notes: 'cold', isDefault: true },
      { name: 'Freezer' },
    );

    expect(previous).toEqual({ name: 'Fridge' });
  });

  it('is empty when there is nothing to snapshot', () => {
    expect(snapshotFields(undefined, { name: 'x' })).toEqual({});
    expect(snapshotFields(null, { name: 'x' })).toEqual({});
  });
});
