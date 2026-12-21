import { standingIn, type SavedMatch } from '../savedMatch';

const COVERED: SavedMatch = {
  servings: 4,
  toBuy: [],
  unsure: [],
  pastDate: [],
  unrecordedBasics: [],
  breaksDiet: false,
};

describe('standingIn', () => {
  it.each<
    [
      string,
      Partial<SavedMatch> | null,
      ReturnType<typeof standingIn>,
      ReturnType<typeof standingIn>,
    ]
  >([
    ['everything covered', {}, 'fits', 'out'],
    ['one to buy', { toBuy: ['Eggs'] }, 'out', 'fits'],
    ['two to buy', { toBuy: ['Eggs', 'Milk'] }, 'out', 'fits'],
    ['three to buy', { toBuy: ['Eggs', 'Milk', 'Flour'] }, 'out', 'out'],
    ['an amount nobody can tell', { unsure: ['Eggs'] }, 'unsure', 'unsure'],
    [
      'one to buy beside an amount nobody can tell',
      { toBuy: ['Milk'], unsure: ['Eggs'] },
      'out',
      'unsure',
    ],
    ['only stock past its date', { pastDate: ['Milk'] }, 'unsure', 'unsure'],
    [
      'a basic the pantry has no record of',
      { unrecordedBasics: ['Salt'] },
      'fits',
      'out',
    ],
    ['a diet it breaks', { breaksDiet: true }, 'out', 'out'],
    [
      'a diet it breaks and one to buy',
      { breaksDiet: true, toBuy: ['Eggs'] },
      'out',
      'out',
    ],
    ['nothing anybody could judge', null, 'unsure', 'unsure'],
  ])('places %s', (_what, match, canMake, missingFew) => {
    const judged = match && { ...COVERED, ...match };

    expect(standingIn('canMake', judged)).toBe(canMake);
    expect(standingIn('missingFew', judged)).toBe(missingFew);
  });
});
