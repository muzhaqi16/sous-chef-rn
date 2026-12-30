import type { DinnerCandidate } from '#features/mealPlan/domain/dinnerCandidate';
import {
  planDinners,
  type DinnerAnswers,
} from '#features/mealPlan/domain/planDinners';

const TODAY = '2026-12-17';
const NIGHTS = [
  '2026-12-18',
  '2026-12-19',
  '2026-12-20',
  '2026-12-21',
  '2026-12-22',
] as const;
const [FRIDAY, SATURDAY, SUNDAY] = NIGHTS;

/** A main course in half an hour that nobody rated, saved, cooked or holds food for. */
const dish = (
  id: string,
  {
    minutes = 30,
    ...fields
  }: Partial<Omit<DinnerCandidate, 'recipe'>> & {
    minutes?: number | null;
  } = {},
): DinnerCandidate => ({
  recipe: {
    id,
    name: id,
    imageUrl: null,
    servings: 4,
    totalTimeMinutes: minutes,
  },
  category: 'MAIN_COURSE',
  catalogScore: null,
  likes: null,
  averageRating: null,
  totalReviews: 0,
  personalRating: null,
  ownReviewRating: null,
  isSaved: false,
  cookedCount: 0,
  lastCookedOn: null,
  lastPlannedOn: null,
  expiringItemNames: [],
  dislikedFoods: [],
  coverage: 0,
  mainKindId: null,
  ...fields,
});

const food = (id: string) => ({ id, name: id, displayNames: [] });
const MUSHROOMS = food('mushrooms');
const OLIVES = food('olives');
const CAPERS = food('capers');

const POPULAR = { catalogScore: 95, likes: 1200 };
const UNPOPULAR = { catalogScore: 40, likes: 0 };

/** The recipe planned for each night, in the nights' order. */
const plan = (
  candidates: readonly DinnerCandidate[],
  answers: Partial<DinnerAnswers> = {},
) =>
  planDinners(candidates, {
    nights: NIGHTS,
    maxMinutes: null,
    today: TODAY,
    ...answers,
  }).map(({ dinner }) => dinner?.recipe.id ?? null);

/** The recipes in the order they are preferred: with no meat, night by night. */
const ranked = (...candidates: readonly DinnerCandidate[]) =>
  plan(candidates, { nights: NIGHTS.slice(0, candidates.length) });

describe('the order dinners are proposed in', () => {
  it.each<[string, DinnerCandidate, DinnerCandidate]>([
    [
      'a popular, well-rated recipe above an unknown one the pantry covers as well',
      dish('popular', { ...POPULAR, coverage: 1 }),
      dish('a-unknown', { ...UNPOPULAR, coverage: 1 }),
    ],
    [
      'a popular recipe above one with a single five-star review',
      dish('popular', POPULAR),
      dish('a-reviewed', { averageRating: 5, totalReviews: 1 }),
    ],
    [
      'twenty five-star reviews above the same recipe with one',
      dish('many', { averageRating: 5, totalReviews: 20 }),
      dish('a-one', { averageRating: 5, totalReviews: 1 }),
    ],
    [
      'a recipe nobody rated above a catalog recipe with a low rating',
      dish('family'),
      dish('a-low', UNPOPULAR),
    ],
    [
      'a recipe the person gave 5 stars above its equal',
      dish('favourite', { personalRating: 5 }),
      dish('a-equal'),
    ],
    [
      'a recipe the person gave 4 stars in a review above its equal',
      dish('reviewed', { ownReviewRating: 4 }),
      dish('a-equal'),
    ],
    [
      'a saved recipe above its equal',
      dish('saved', { isSaved: true }),
      dish('a-equal'),
    ],
    [
      'a recipe cooked twice above one cooked once',
      dish('twice', { cookedCount: 2 }),
      dish('a-once', { cookedCount: 1 }),
    ],
    [
      'the dinner that uses food about to expire above its equal',
      dish('spinach', { ...POPULAR, expiringItemNames: ['Spinach'] }),
      dish('a-equal', { ...POPULAR, coverage: 1 }),
    ],
    [
      'the dinner that needs less shopping above its equal',
      dish('held', { ...POPULAR, coverage: 0.8 }),
      dish('a-shopping', { ...POPULAR, coverage: 0.2 }),
    ],
    [
      'a well-rated recipe to shop for above a poor one the pantry covers',
      dish('popular', POPULAR),
      dish('a-covered', {
        ...UNPOPULAR,
        coverage: 1,
        expiringItemNames: ['Spinach'],
      }),
    ],
    [
      'a dinner with no disliked food above its equal with one',
      dish('plain'),
      dish('a-one', { dislikedFoods: [MUSHROOMS] }),
    ],
    [
      'a dinner with one disliked food above its equal with two',
      dish('one', { dislikedFoods: [MUSHROOMS] }),
      dish('a-two', { dislikedFoods: [MUSHROOMS, OLIVES] }),
    ],
    [
      'a poor dinner with two disliked foods above a favourite cooked last week',
      dish('poor', {
        catalogScore: 0,
        likes: 0,
        dislikedFoods: [MUSHROOMS, OLIVES],
      }),
      dish('a-favourite', {
        catalogScore: 100,
        likes: 10_000,
        personalRating: 5,
        isSaved: true,
        coverage: 1,
        expiringItemNames: ['Spinach'],
        lastCookedOn: '2026-12-10',
      }),
    ],
  ])('puts %s', (_, first, second) => {
    expect(ranked(second, first)).toEqual([first.recipe.id, second.recipe.id]);
  });

  // Of two scored alike, the first by id is proposed first.
  it.each<[string, DinnerCandidate, DinnerCandidate]>([
    [
      'a third disliked food',
      dish('a', { dislikedFoods: [MUSHROOMS, OLIVES, CAPERS] }),
      dish('b', { dislikedFoods: [MUSHROOMS, OLIVES] }),
    ],
    [
      'a disliked food in a dinner the person gave 5 stars',
      dish('a', { personalRating: 5, dislikedFoods: [MUSHROOMS] }),
      dish('b', { personalRating: 5 }),
    ],
  ])('takes nothing off for %s', (_, first, second) => {
    expect(ranked(second, first)).toEqual(['a', 'b']);
  });

  it('gives the same week whatever order equal recipes arrive in', () => {
    const dishes = [dish('b'), dish('c'), dish('a')];
    expect(ranked(...dishes)).toEqual(['a', 'b', 'c']);
    expect(ranked(...[...dishes].reverse())).toEqual(['a', 'b', 'c']);
  });
});

describe('what is never proposed', () => {
  it.each<[string, DinnerCandidate]>([
    ['a recipe the person gave 1 star', dish('x', { personalRating: 1 })],
    ['one they gave 2 in a review', dish('x', { ownReviewRating: 2 })],
    [
      'a dessert the pantry covers completely',
      dish('x', { category: 'DESSERT', coverage: 1 }),
    ],
    [
      'a recipe whose kind of dish nobody stated',
      dish('x', { category: null }),
    ],
    ['one that takes longer than asked', dish('x', { minutes: 45 })],
    ['one that states no time', dish('x', { minutes: null })],
  ])('leaves the night open over %s', (_, unfit) => {
    expect(plan([unfit], { nights: [FRIDAY], maxMinutes: 30 })).toEqual([null]);
  });

  it('proposes a recipe again once its 2 stars become 4', () => {
    const rated = (personalRating: number) => dish('stew', { personalRating });
    expect(plan([rated(2)], { nights: [FRIDAY] })).toEqual([null]);
    expect(plan([rated(4)], { nights: [FRIDAY] })).toEqual(['stew']);
  });

  it('proposes a recipe that states no time when any time will do', () => {
    expect(plan([dish('stew', { minutes: null })])).toContain('stew');
  });
});

describe('a varied week', () => {
  const chicken = (id: string, fields: Partial<DinnerCandidate> = {}) =>
    dish(id, { mainKindId: 'chicken-breast', ...fields });

  it('puts one meat on two nights at most, never in a row', () => {
    const library = [
      ...Array.from({ length: 14 }, (_, at) =>
        chicken(`chicken-${at}`, POPULAR),
      ),
      ...Array.from({ length: 4 }, (_, at) => dish(`other-${at}`)),
    ];
    const week = plan(library);
    const nights = week.flatMap((id, at) =>
      id?.startsWith('chicken') ? [at] : [],
    );
    expect(week).not.toContain(null);
    expect(nights).toHaveLength(2);
    expect(Math.abs((nights[0] ?? 0) - (nights[1] ?? 0))).toBeGreaterThan(1);
  });

  it('moves a better dinner to another night rather than leave one open', () => {
    const week = plan([
      dish('soup', POPULAR),
      dish('pasta', POPULAR),
      dish('curry', POPULAR),
      chicken('roast'),
      chicken('wings'),
    ]);
    expect([...week].sort()).toEqual([
      'curry',
      'pasta',
      'roast',
      'soup',
      'wings',
    ]);
  });

  it('leaves nights open when too few recipes fit', () => {
    expect(plan([dish('a'), dish('b'), dish('c')])).toEqual([
      'a',
      'b',
      'c',
      null,
      null,
    ]);
  });

  it('counts the dinners already on the plan', () => {
    const settled = [
      { day: SATURDAY, recipeId: 'planned', mainKindId: 'chicken-breast' },
    ];
    expect(
      plan([chicken('planned', POPULAR), chicken('roast'), dish('soup')], {
        nights: [FRIDAY, SUNDAY],
        filled: settled,
      }),
    ).toEqual(['soup', null]);
  });

  it('proposes nothing that was swapped away', () => {
    expect(
      plan([dish('soup', POPULAR), dish('pasta')], {
        nights: [FRIDAY],
        without: new Set(['soup']),
      }),
    ).toEqual(['pasta']);
  });

  it.each<[string, Partial<DinnerCandidate>]>([
    ['cooked', { lastCookedOn: '2026-12-03' }],
    ['planned', { lastPlannedOn: '2026-12-10' }],
  ])('keeps a favourite %s in the last 14 days for last', (_, recent) => {
    const favourite = dish('favourite', {
      ...POPULAR,
      personalRating: 5,
      isSaved: true,
      ...recent,
    });
    expect(plan([favourite, dish('plain', UNPOPULAR)])).toEqual([
      'plain',
      'favourite',
      null,
      null,
      null,
    ]);
  });

  it('proposes a favourite as usual 15 days after it was cooked', () => {
    const favourite = dish('favourite', {
      personalRating: 5,
      lastCookedOn: '2026-12-02',
    });
    expect(ranked(dish('a-plain'), favourite)).toEqual([
      'favourite',
      'a-plain',
    ]);
  });
});
