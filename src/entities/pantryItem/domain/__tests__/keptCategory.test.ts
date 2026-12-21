import { keptCategory } from '../keptCategory';

const DAIRY = { id: 'category-dairy', name: 'Dairy' };

it.each([
  ['the held category a typed name is', ' dairy ', { category: DAIRY }],
  ['none where none was typed', '  ', { category: null, reason: 'untyped' }],
  ['none where none was given', null, { category: null, reason: 'untyped' }],
  [
    'none for a name no held one has',
    'Snacks',
    { category: null, reason: 'unknown' },
  ],
])('keeps %s', (_what, typed, kept) => {
  expect(keptCategory([DAIRY], typed)).toEqual(kept);
});
