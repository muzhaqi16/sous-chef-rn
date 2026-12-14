import { pantryItemSearch, shoppingListItemSearch } from '../searchUtils';

describe('pantryItemSearch', () => {
  it('matches by name', () => {
    expect(pantryItemSearch({ name: 'Apple' }, 'app')).toBe(true);
  });

  it('matches case-insensitively', () => {
    expect(pantryItemSearch({ name: 'apple' }, 'APPLE')).toBe(true);
  });

  // The API's pantry search rule, so a pantry finds the same rows past 100 items.
  it('matches every word in any order, ignoring punctuation', () => {
    expect(
      pantryItemSearch({ name: 'Pork, chop, stuffed' }, 'stuffed  CHOP!'),
    ).toBe(true);
    expect(pantryItemSearch({ name: 'Honey Goat Cheese' }, 'cheese goat')).toBe(
      true,
    );
  });

  it('needs every word', () => {
    expect(pantryItemSearch({ name: 'Honey Goat Cheese' }, 'goat milk')).toBe(
      false,
    );
  });

  it('allows no typo, as the API allows none', () => {
    expect(pantryItemSearch({ name: 'Tomato' }, 'tomatoe')).toBe(false);
  });

  it('matches a term with no letters or digits as typed', () => {
    expect(pantryItemSearch({ name: 'Salt & Pepper' }, '&')).toBe(true);
    expect(pantryItemSearch({ name: 'Salt' }, '&')).toBe(false);
  });

  it('returns false for no match', () => {
    expect(pantryItemSearch({ name: 'Apple' }, 'banana')).toBe(false);
  });

  it('returns true for empty query', () => {
    expect(pantryItemSearch({ name: 'Apple' }, '')).toBe(true);
  });

  it('returns true for whitespace-only query', () => {
    expect(pantryItemSearch({ name: 'Apple' }, '  ')).toBe(true);
  });
});

describe('shoppingListItemSearch', () => {
  it('matches by itemName', () => {
    expect(
      shoppingListItemSearch({ itemName: 'Milk', category: 'Dairy' }, 'milk'),
    ).toBe(true);
  });

  it('matches by category', () => {
    expect(
      shoppingListItemSearch({ itemName: 'Milk', category: 'Dairy' }, 'dairy'),
    ).toBe(true);
  });

  it('finds each word in either field', () => {
    expect(
      shoppingListItemSearch(
        { itemName: 'Whole Milk', category: 'Dairy' },
        'dairy milk',
      ),
    ).toBe(true);
  });
});
