import { pantryItemSearch, shoppingListItemSearch } from '../searchUtils';

describe('pantryItemSearch', () => {
  it('matches by itemName', () => {
    expect(pantryItemSearch({ itemName: 'Apple' }, 'app')).toBe(true);
  });

  it('matches case-insensitively', () => {
    expect(pantryItemSearch({ itemName: 'apple' }, 'APPLE')).toBe(true);
  });

  // The API's pantry search rule, so a pantry finds the same rows past 100 items.
  it('matches every word in any order, ignoring punctuation', () => {
    expect(
      pantryItemSearch({ itemName: 'Pork, chop, stuffed' }, 'stuffed  CHOP!'),
    ).toBe(true);
    expect(
      pantryItemSearch({ itemName: 'Honey Goat Cheese' }, 'cheese goat'),
    ).toBe(true);
  });

  it('needs every word', () => {
    expect(
      pantryItemSearch({ itemName: 'Honey Goat Cheese' }, 'goat milk'),
    ).toBe(false);
  });

  it('allows no typo, as the API allows none', () => {
    expect(pantryItemSearch({ itemName: 'Tomato' }, 'tomatoe')).toBe(false);
  });

  it('matches a term with no letters or digits as typed', () => {
    expect(pantryItemSearch({ itemName: 'Salt & Pepper' }, '&')).toBe(true);
    expect(pantryItemSearch({ itemName: 'Salt' }, '&')).toBe(false);
  });

  it('returns false for no match', () => {
    expect(pantryItemSearch({ itemName: 'Apple' }, 'banana')).toBe(false);
  });

  it('returns false for a null itemName', () => {
    expect(pantryItemSearch({ itemName: null }, 'apple')).toBe(false);
  });

  it('returns true for empty query', () => {
    expect(pantryItemSearch({ itemName: 'Apple' }, '')).toBe(true);
  });

  it('returns true for whitespace-only query', () => {
    expect(pantryItemSearch({ itemName: 'Apple' }, '  ')).toBe(true);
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
