import { sameFood } from '../sameFood';

const typed = (name: string) => ({ itemId: null, name });

describe('sameFood', () => {
  it.each([
    ['capitals', 'Eggs', 'eggs'],
    ['spacing', 'Eggs', ' eggs '],
    ['accents', 'Crème fraîche', 'creme fraiche'],
    ['punctuation', 'Half-and-half', 'half and half'],
  ])('joins two names equal but for %s', (_, name, other) => {
    expect(sameFood(typed(name), typed(other))).toBe(true);
  });

  it.each([
    ['Rice', 'Rice vinegar'],
    ['Eggs', 'Eggplant'],
    ['🥚', '🍞'],
    ['', 'Milk'],
  ])('keeps %p and %p apart', (name, other) => {
    expect(sameFood(typed(name), typed(other))).toBe(false);
  });

  it('joins one item under two names', () => {
    expect(
      sameFood(
        { itemId: 'item-egg', name: 'Eggs' },
        { itemId: 'item-egg', name: 'Free range eggs' },
      ),
    ).toBe(true);
  });
});
