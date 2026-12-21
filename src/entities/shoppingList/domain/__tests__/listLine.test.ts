import { boughtQuantity } from '../listLine';

it.each([
  ['what its tick recorded', 3, 2, 3],
  ['what it plans, with none recorded', null, 2, 2],
  ['what it plans, with zero recorded', 0, 2, 2],
  ['one, with neither stated', null, null, 1],
  ['one, with zero planned', undefined, 0, 1],
])('counts a line bought by %s', (_, recorded, planned, bought) => {
  expect(boughtQuantity(recorded, planned)).toBe(bought);
});
