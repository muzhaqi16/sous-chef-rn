import { isPantryBasic } from '../pantryBasics';

it.each([
  ['Salt', null, true],
  ['All-Purpose  Flour ', 'King Arthur Flour', true],
  ['salt, to taste', null, false],
  ['bread flour', null, false],
  ['pepper', null, true],
  ['pepper', 'Black Pepper', true],
  ['Pepper', 'Peppers', false],
])('takes a line named "%s", linked to %s, as a basic: %s', (...line) => {
  const [name, itemName, isBasic] = line;
  expect(
    isPantryBasic({
      name,
      item: itemName === null ? null : { name: itemName },
    }),
  ).toBe(isBasic);
});
