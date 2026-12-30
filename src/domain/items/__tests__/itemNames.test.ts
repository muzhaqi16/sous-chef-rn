import { nameAfterMove, type NamedItem } from '../itemNames';

const MILK: NamedItem = {
  name: 'Milk',
  displayNames: [
    { language: 'es', text: 'Leche' },
    { language: 'gl', text: 'Leite' },
    { language: 'it', text: 'Latte' },
    { language: 'pt', text: 'Leite' },
  ],
};
const OAT_MILK: NamedItem = {
  name: 'Oat milk',
  displayNames: [
    { language: 'es', text: 'Bebida de avena' },
    { language: 'pt', text: 'Bebida de aveia' },
  ],
};

describe('nameAfterMove', () => {
  it.each([
    ["the old item's own name", 'Milk', 'Oat milk'],
    ['its name in another language', 'Leche', 'Bebida de avena'],
    ['a name in a language the new item has none in', 'Latte', 'Oat milk'],
    [
      'a name several languages share, by the first the new item has',
      'Leite',
      'Bebida de aveia',
    ],
    ["a name of the household's", 'Milk for Sam', 'Milk for Sam'],
    ['a name spelled another way', 'milk', 'milk'],
  ])('moves %s', (_case, entryName, moved) => {
    expect(nameAfterMove(entryName, MILK, OAT_MILK)).toBe(moved);
  });
});
