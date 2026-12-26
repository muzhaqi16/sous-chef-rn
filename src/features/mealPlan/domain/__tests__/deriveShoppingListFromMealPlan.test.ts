import {
  CAN,
  CUP,
  GRAM,
  KILOGRAM,
  PIECE,
  TABLESPOON,
  TEASPOON,
  UNITS,
} from '#/test-utils/builders/measuringUnits';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import {
  deriveShoppingListFromMealPlan,
  mealsToShopFor,
  type MealToShopFor,
  type PlannedIngredient,
  type PlannedRecipe,
} from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import {
  deviceCover,
  serverCover,
  uncheckedCover,
  type HeldStack,
  type LineMatch,
  type PantryCover,
  type RecipeMatches,
} from '#features/mealPlan/domain/pantryCover';
import { quantityIn } from '#entities/unit/domain/conversion';
import type { StockDoubtReason } from '#entities/pantryItem/domain/stockCheck';

const TODAY = '2026-12-17';
const TOMORROW = '2026-12-18';
const DAY_AFTER = '2026-12-19';
const NOTE = 'You have some at home';
const MAYBE_NOTE = 'You may have some at home';

/** A required line of the item it is named for, in pieces unless stated. */
const line = (
  name: string,
  quantity: number | null,
  {
    unit = PIECE,
    ...fields
  }: Partial<PlannedIngredient> & { unit?: { id: string } } = {},
): PlannedIngredient => ({
  id: `line-${name}`,
  name,
  needed: quantity === null ? null : { quantity, unitId: unit.id },
  isOptional: false,
  itemId: `item-${name}`,
  ...fields,
});

/** A recipe written for one serving, so a meal of one takes it as written. */
const recipe = (
  id: string,
  ingredients: readonly PlannedIngredient[],
  servings = 1,
): PlannedRecipe => ({ id, servings, ingredients });

const cook = (
  recipeId: string | null,
  { plannedOn = TOMORROW, servings = 1 }: Partial<MealToShopFor> = {},
): MealToShopFor => ({
  id: `meal-${recipeId ?? 'custom'}-${plannedOn}`,
  mealPlanId: 'plan-1',
  plannedOn,
  servings,
  recipeId,
});

let minted = 0;
beforeEach(() => {
  minted = 0;
});

const derive = (
  meals: readonly MealToShopFor[],
  recipes: readonly PlannedRecipe[],
  coverOf: PantryCover = uncheckedCover,
  { byName = false }: { byName?: boolean } = {},
) =>
  deriveShoppingListFromMealPlan(meals, {
    recipes: new Map(recipes.map(each => [each.id, each])),
    units: UNITS,
    coverOf,
    byName,
    notes: { uncompared: NOTE, doubted: MAYBE_NOTE },
    mintId: () => `minted-${++minted}`,
  });

/** What a person reads of each line. */
const read = ({ lines }: ReturnType<typeof derive>) =>
  lines.map(({ name, quantity, unitId }) =>
    quantity === undefined ? name : `${name} ${quantity} ${unitId}`,
  );

describe('the meals a list is made for', () => {
  const planned = (
    id: string,
    fields: Partial<PlannedMeal>,
  ): Parameters<typeof mealsToShopFor>[0][number]['meals'][number] => ({
    id,
    plannedOn: TODAY,
    isCompleted: false,
    servings: null,
    recipe: { id: `recipe-${id}` },
    ...fields,
  });
  const shopFor = (...meals: ReturnType<typeof planned>[]) =>
    mealsToShopFor([{ id: 'plan-1', servings: 4, meals }], { today: TODAY });

  it('leaves out a past meal and a cooked one, and puts the first day first', () => {
    expect(
      shopFor(
        planned('later', { plannedOn: DAY_AFTER }),
        planned('past', { plannedOn: '2026-12-16' }),
        planned('cooked', { isCompleted: true }),
        planned('today', {}),
      ).map(meal => meal.id),
    ).toEqual(['today', 'later']);
  });

  it("cooks each for its own servings, else the plan's", () => {
    expect(
      shopFor(planned('own', { servings: 2 }), planned('unsaid', {})).map(
        meal => meal.servings,
      ),
    ).toEqual([2, 4]);
  });
});

describe('what a plan asks for', () => {
  it('scales an amount by the servings planned over the recipe’s', () => {
    expect(
      read(
        derive(
          [cook('r', { servings: 4 })],
          [recipe('r', [line('rice', 300, { unit: GRAM })], 2)],
        ),
      ),
    ).toEqual(['rice 600 g']);
  });

  it('takes a recipe that states no servings as written', () => {
    expect(
      read(
        derive(
          [cook('r', { servings: 4 })],
          [recipe('r', [line('egg', 3)], 0)],
        ),
      ),
    ).toEqual(['egg 3 pc']);
  });

  it('lists an item once, summed across meals, from the first meal it is for', () => {
    const meals = [cook('a'), cook('b', { plannedOn: DAY_AFTER })];
    const { lines } = derive(meals, [
      recipe('a', [line('onion', 2)]),
      recipe('b', [line('onion', 5)]),
    ]);

    expect(lines).toEqual([
      {
        id: 'minted-1',
        name: 'onion',
        itemId: 'item-onion',
        quantity: 7,
        unitId: PIECE.id,
        source: {
          mealPlanId: 'plan-1',
          mealPlanItemId: `meal-a-${TOMORROW}`,
          recipeId: 'a',
          recipeIngredientId: 'line-onion',
        },
      },
    ]);

    // One picked from a suggestion and one typed: the phone alone reads the
    // name, an account's server says which foods are one.
    const picked = recipe('a', [line('Eggs', 2)]);
    const typed = recipe('b', [line('eggs', 3, { itemId: null })]);
    const listed = (byName: boolean) =>
      read(derive(meals, [picked, typed], uncheckedCover, { byName }));
    expect(listed(true)).toEqual(['Eggs 5 pc']);
    expect(listed(false)).toEqual(['Eggs 2 pc', 'eggs 3 pc']);
  });

  it('sums units that convert, and keeps apart units that do not', () => {
    expect(
      read(
        derive(
          [cook('a'), cook('b')],
          [
            recipe('a', [
              line('cream', 1, { unit: CUP }),
              line('beans', 1, { unit: CAN }),
            ]),
            recipe('b', [
              line('cream', 4, { unit: TABLESPOON }),
              line('beans', 200, { unit: GRAM }),
            ]),
          ],
        ),
      ),
    ).toEqual(['cream 1.25 cup', 'beans 1 can', 'beans 200 g']);
  });

  it('rounds once, after the meals are summed', () => {
    expect(
      read(
        derive(
          [cook('a'), cook('b')],
          [
            recipe('a', [line('beans', 0.4, { unit: CAN })]),
            recipe('b', [line('beans', 0.4, { unit: CAN })]),
          ],
        ),
      ),
    ).toEqual(['beans 1 can']);
  });

  it('lists a few spoons, and an amount the recipe does not state, with no amount', () => {
    expect(
      read(
        derive(
          [cook('r')],
          [
            recipe('r', [
              line('paprika', 0.25, { unit: TEASPOON }),
              line('parsley', null),
            ]),
          ],
        ),
      ),
    ).toEqual(['paprika', 'parsley']);
  });

  it('adds no amountless line for an item another line states an amount of', () => {
    expect(
      read(
        derive(
          [cook('a'), cook('b')],
          [
            recipe('a', [
              line('butter', null),
              line('honey', 1, { unit: TEASPOON }),
            ]),
            recipe('b', [
              line('butter', 200, { unit: GRAM }),
              line('honey', 1, { unit: CAN }),
            ]),
          ],
        ),
      ),
    ).toEqual(['butter 200 g', 'honey 1 can']);
  });

  it('lists an ingredient the catalog does not know by its name, once', () => {
    const nori = line('nori', 2, { itemId: null });
    const { lines } = derive(
      [cook('a'), cook('b')],
      [
        recipe('a', [nori]),
        recipe('b', [{ ...nori, id: 'line-2', name: 'Nori ' }]),
      ],
    );

    expect(lines).toEqual([
      expect.objectContaining({ name: 'nori', itemId: null, quantity: 4 }),
    ]);
  });

  it('leaves out an optional ingredient and a meal with no recipe held', () => {
    expect(
      derive(
        [cook(null), cook('gone'), cook('r')],
        [
          recipe('r', [
            line('rice', 1),
            line('lemon', 1, { isOptional: true }),
          ]),
        ],
      ),
    ).toMatchObject({
      lines: [{ name: 'rice' }],
      atHome: [],
      toCheck: [],
    });
  });
});

/** A stack of an item, undated and held in pieces unless stated. */
const stack = (
  name: string,
  heldQuantity: number,
  {
    unit = PIECE,
    ...fields
  }: Partial<HeldStack> & { unit?: { id: string } } = {},
): HeldStack => ({
  id: `stack-${name}`,
  itemId: `item-${name}`,
  name,
  unitId: unit.id,
  heldQuantity,
  remaining: null,
  remainingPortions: null,
  portionUnitId: null,
  expiresOn: null,
  expiryKind: null,
  createdAt: '2026-12-01T12:00:00.000Z',
  storageState: 'AMBIENT',
  storageLocationType: null,
  itemStorageState: 'AMBIENT',
  wasPastDateWhenFrozen: false,
  ...fields,
});

/** With an account, whose server says which names are one food. */
const BY_ITEM = { byName: false, opened: new Set<string>() };
/** Without one, where the phone goes by the name. */
const BY_NAME = { byName: true, opened: new Set<string>() };

type MatchedStack = LineMatch['stacks'][number];

/** The server matching a line of `recipeId` at one serving, doubting no stack unless stated. */
const matched = (
  recipeId: string,
  lines: Record<
    string,
    {
      stacks?: (Omit<MatchedStack, 'confidence'> & Partial<MatchedStack>)[];
    }
  >,
  missing: readonly string[] = [],
): RecipeMatches => ({
  recipeId,
  servings: 1,
  lines: new Map(
    Object.entries(lines).map(
      ([name, { stacks = [] }]): [string, LineMatch] => [
        `line-${name}`,
        { stacks: stacks.map(each => ({ confidence: null, ...each })) },
      ],
    ),
  ),
  missing: new Set(missing.map(name => `line-${name}`)),
});

const grams = (quantity: number) => ({ quantity, unitId: GRAM.id });

/** A stack as the server states it against a line in grams. */
const inGrams = ({ id, heldQuantity, unitId }: HeldStack) => {
  const quantity = quantityIn(
    { quantity: heldQuantity, unitId },
    GRAM.id,
    UNITS,
  );
  return { id, held: quantity === null ? null : grams(quantity) };
};

/** Where a cover comes from changes what matches, never how a match is spent. */
describe.each<
  [
    string,
    (recipeIds: readonly string[], stacks: readonly HeldStack[]) => PantryCover,
  ]
>([
  [
    'the server’s match',
    (recipeIds, stacks) =>
      serverCover(
        recipeIds.map(id =>
          matched(
            id,
            {
              mince: { stacks: stacks.map(inGrams) },
            },
            ['mince'],
          ),
        ),
        stacks,
        UNITS,
      ),
  ],
  ['the device’s match', (_, stacks) => deviceCover(stacks, UNITS, BY_ITEM)],
])('what the pantry covers, by %s', (_, coverFrom) => {
  const twoMeals = [cook('a'), cook('b', { plannedOn: DAY_AFTER })];
  const mince = (id: string, quantity: number) =>
    recipe(id, [line('mince', quantity, { unit: GRAM })]);
  const make = (
    needs: [number, number],
    stacks: readonly HeldStack[],
  ): ReturnType<typeof derive> =>
    derive(
      twoMeals,
      [mince('a', needs[0]), mince('b', needs[1])],
      coverFrom(['a', 'b'], stacks),
    );
  const pack = (held: number, fields: Partial<HeldStack> = {}) =>
    stack('mince', held, { unit: GRAM, ...fields });

  it('counts a pack two meals share once, and lists what it lacks', () => {
    expect(read(make([400, 400], [pack(500)]))).toEqual(['mince 300 g']);
  });

  it('names an ingredient covered for every meal as at home', () => {
    expect(make([200, 300], [pack(500)])).toMatchObject({
      lines: [],
      atHome: ['mince'],
    });
  });

  it('draws the next pack once the first is spent, in its own unit', () => {
    expect(
      make(
        [400, 400],
        [pack(500), pack(0.5, { id: 'second', unitId: KILOGRAM.id })],
      ),
    ).toMatchObject({ lines: [], atHome: ['mince'] });
  });

  it('counts food only for the meals before its date passes', () => {
    expect(
      read(
        make(
          [200, 200],
          [pack(500, { expiresOn: TOMORROW, expiryKind: 'LABEL' })],
        ),
      ),
    ).toEqual(['mince 200 g']);
  });

  it.each<{ food: string; stack: Partial<HeldStack>; toBuy: string[] }>([
    {
      food: 'long-life, past an estimate',
      stack: { expiryKind: 'LONG_LIFE_ESTIMATE' },
      toBuy: [],
    },
    {
      food: 'kept frozen, past its best',
      stack: { expiryKind: 'LABEL', storageState: 'FROZEN' },
      toBuy: [],
    },
    {
      food: 'frozen past its date',
      stack: {
        expiryKind: 'LABEL',
        storageState: 'FROZEN',
        wasPastDateWhenFrozen: true,
      },
      toBuy: ['mince 400 g'],
    },
  ])(
    'counts food past its date only while it keeps: $food',
    ({ stack: over, toBuy }) => {
      expect(
        read(
          make([200, 200], [pack(500, { expiresOn: '2026-12-01', ...over })]),
        ),
      ).toEqual(toBuy);
    },
  );

  it('counts nothing for a stack that is used up', () => {
    expect(read(make([200, 200], [pack(0)]))).toEqual(['mince 400 g']);
  });
});

describe('food the recipe and the pantry each name', () => {
  const eggs = [recipe('r', [line('eggs', 3, { itemId: null })])];
  const typed = (name: string, held: number, fields: Partial<HeldStack> = {}) =>
    stack(name, held, { itemId: `typed-${name}`, ...fields });
  const toBuy = (stacks: readonly HeldStack[], matching: typeof BY_ITEM) =>
    read(derive([cook('r')], eggs, deviceCover(stacks, UNITS, matching)));

  it('is found by its name where the phone alone can say, and only then', () => {
    const held = [typed('Eggs ', 2), typed('Eggplant', 6)];

    expect(toBuy(held, BY_NAME)).toEqual(['eggs 1 pc']);
    expect(toBuy(held, BY_ITEM)).toEqual(['eggs 3 pc']);
  });

  it('is taken from the opened stack, then the one that expires first', () => {
    const drawnFrom = (opened: readonly string[]) =>
      deviceCover(
        [
          typed('Eggs', 1, { id: 'undated' }),
          typed('eggs', 1, { id: 'later', expiresOn: DAY_AFTER }),
          typed('EGGS', 1, { id: 'sooner', expiresOn: TOMORROW }),
        ],
        UNITS,
        { ...BY_NAME, opened: new Set(opened) },
      )({
        recipeId: 'r',
        servings: 1,
        ingredientId: 'line-eggs',
        name: 'eggs',
        itemId: null,
        needed: null,
      }).stacks.map(({ id }) => id);

    expect(drawnFrom([])).toEqual(['sooner', 'later', 'undated']);
    expect(drawnFrom(['undated'])).toEqual(['undated', 'sooner', 'later']);

    // The closed milk is past its date by the second meal, so opening the
    // other leaves one to buy.
    const milk = (opened: readonly string[]) =>
      read(
        derive(
          [cook('a'), cook('b', { plannedOn: DAY_AFTER })],
          [recipe('a', [line('milk', 1)]), recipe('b', [line('milk', 1)])],
          deviceCover(
            [
              typed('Milk', 1, { id: 'opened', expiresOn: '2026-12-30' }),
              typed('milk', 1, { id: 'closed', expiresOn: TOMORROW }),
            ],
            UNITS,
            { ...BY_NAME, opened: new Set(opened) },
          ),
          BY_NAME,
        ),
      );
    expect(milk(['opened'])).toEqual(['milk 1 pc']);
    expect(milk([])).toEqual([]);
  });
});

describe('food whose amount cannot be compared', () => {
  const bread = [recipe('r', [line('bread', 200, { unit: GRAM })])];
  const loaf = stack('bread', 1);

  it.each<[string, PantryCover]>([
    [
      'the server',
      serverCover(
        [matched('r', { bread: { stacks: [{ id: loaf.id, held: null }] } })],
        [loaf],
        UNITS,
      ),
    ],
    ['the device', deviceCover([loaf], UNITS, BY_ITEM)],
  ])('is bought with a note, as %s matches it', (_, coverOf) => {
    expect(derive([cook('r')], bread, coverOf).lines).toEqual([
      expect.objectContaining({ name: 'bread', quantity: 200, notes: NOTE }),
    ]);
  });

  it('carries no note once its date has passed', () => {
    const [bought] = derive(
      [cook('r')],
      bread,
      deviceCover(
        [{ ...loaf, expiresOn: TODAY, expiryKind: 'LABEL' }],
        UNITS,
        BY_ITEM,
      ),
    ).lines;
    expect(bought).not.toHaveProperty('notes');
  });
});

describe('a few spoons of food held by the bottle', () => {
  const dressing = (id: string) =>
    recipe(id, [line('olive oil', 1, { unit: TABLESPOON })]);
  const bottle = (fields: Partial<HeldStack> = {}) =>
    deviceCover([stack('olive oil', 1, fields)], UNITS, BY_ITEM);
  const twoDays = [cook('a'), cook('b', { plannedOn: DAY_AFTER })];
  const both = [dressing('a'), dressing('b')];

  it('is something to check, not to buy', () => {
    expect(derive(twoDays, both, bottle())).toEqual({
      lines: [],
      toBuy: [],
      atHome: [],
      toCheck: ['olive oil'],
    });
  });

  it('is bought when a meal needs it after the bottle’s date', () => {
    expect(
      derive(
        twoDays,
        both,
        bottle({ expiresOn: TOMORROW, expiryKind: 'LABEL' }),
      ),
    ).toMatchObject({ toBuy: ['olive oil'], toCheck: [] });
  });

  it('is bought once the plan needs more than a few', () => {
    expect(
      derive(
        [cook('r')],
        [recipe('r', [line('olive oil', 1, { unit: CUP })])],
        bottle(),
      ),
    ).toMatchObject({
      lines: [{ name: 'olive oil', quantity: 1, notes: NOTE }],
      toCheck: [],
    });
  });
});

describe('what only the server matches', () => {
  const soup = [
    recipe('r', [
      line('chicken breast', 500, { unit: GRAM }),
      line('salt', null),
      line('olive oil', 2, { unit: TABLESPOON }),
    ]),
  ];
  const otherProduct = stack('a brand of chicken', 500, { unit: GRAM });

  it('covers an ingredient with another product of the same food', () => {
    const cover = serverCover(
      [
        matched('r', {
          'chicken breast': {
            stacks: [{ id: otherProduct.id, held: grams(500) }],
          },
          salt: {},
          'olive oil': {},
        }),
      ],
      [otherProduct],
      UNITS,
    );

    expect(derive([cook('r')], soup, cover)).toEqual({
      lines: [],
      toBuy: [],
      atHome: ['chicken breast'],
      // Basics it lists neither as held nor as missing.
      toCheck: ['salt', 'olive oil'],
    });
  });

  it('takes a stack the device does not hold as gone', () => {
    const cover = serverCover(
      [
        matched('r', {
          flour: { stacks: [{ id: 'gone', held: grams(500) }] },
        }),
      ],
      [],
      UNITS,
    );
    expect(
      read(
        derive(
          [cook('r')],
          [recipe('r', [line('flour', 100, { unit: GRAM })])],
          cover,
        ),
      ),
    ).toEqual(['flour 100 g']);
  });

  it('counts every stack at what it holds in the line’s unit, as the server states it', () => {
    const sliced = stack('bread', 100, { id: 'sliced', unit: GRAM });
    const loaf = stack('bread', 1, { id: 'loaf' });
    const cover = serverCover(
      [
        matched('r', {
          bread: {
            stacks: [
              { id: sliced.id, held: grams(100) },
              { id: loaf.id, held: grams(400) },
            ],
          },
        }),
      ],
      [sliced, loaf],
      UNITS,
    );

    expect(
      derive(
        [cook('r')],
        [recipe('r', [line('bread', 300, { unit: GRAM })])],
        cover,
      ),
    ).toMatchObject({ lines: [], atHome: ['bread'] });
  });

  it('lists a line the server has not taken yet', () => {
    expect(
      read(
        derive(
          [cook('r')],
          [recipe('r', [line('leek', 1)])],
          serverCover([matched('r', {})], [], UNITS),
        ),
      ),
    ).toEqual(['leek 1 pc']);
  });
});

describe('stock the server judges', () => {
  const LAST_WEEK = '2026-12-10';
  /** A list for one meal, over stacks of its food each held in grams. */
  const listOver = (
    needed: PlannedIngredient,
    held: readonly (HeldStack & Pick<MatchedStack, 'confidence'>)[],
  ) =>
    derive(
      [cook('r', { plannedOn: TODAY })],
      [recipe('r', [needed])],
      serverCover(
        [
          matched(
            'r',
            {
              [needed.name]: {
                stacks: held.map(each => ({
                  ...inGrams(each),
                  confidence: each.confidence,
                })),
              },
            },
            [needed.name],
          ),
        ],
        held,
        UNITS,
      ),
    );
  const judged = (
    fields: Partial<HeldStack>,
    level: 'HIGH' | 'LOW' | 'MEDIUM',
    reasons: readonly StockDoubtReason[] = [],
  ) => ({
    ...stack('rice', 1000, { unit: GRAM, ...fields }),
    confidence: { level, reasons },
  });

  it.each<{
    stock: string;
    held: ReturnType<typeof judged>;
    isAtHome: boolean;
  }>([
    {
      stock: 'nobody confirmed in months',
      held: judged({}, 'LOW', ['NOT_CONFIRMED_RECENTLY']),
      isAtHome: false,
    },
    {
      stock: 'likely to run out soon',
      held: judged({}, 'MEDIUM', ['PREDICTED_RUN_OUT_SOON']),
      isAtHome: true,
    },
    {
      stock: 'long-life, past an estimate alone',
      held: judged(
        { expiresOn: LAST_WEEK, expiryKind: 'LONG_LIFE_ESTIMATE' },
        'LOW',
        ['PAST_EXPIRY'],
      ),
      isAtHome: true,
    },
    {
      stock: 'long-life, past an estimate and its usual run-out',
      held: judged(
        { expiresOn: LAST_WEEK, expiryKind: 'LONG_LIFE_ESTIMATE' },
        'LOW',
        ['PAST_EXPIRY', 'PAST_PREDICTED_RUN_OUT'],
      ),
      isAtHome: false,
    },
    {
      stock: 'kept frozen, past its best alone',
      held: judged(
        { expiresOn: LAST_WEEK, expiryKind: 'LABEL', storageState: 'FROZEN' },
        'LOW',
        ['PAST_EXPIRY'],
      ),
      isAtHome: true,
    },
  ])('covers a meal unless it is in doubt: $stock', ({ held, isAtHome }) => {
    const { lines, atHome } = listOver(line('rice', 300, { unit: GRAM }), [
      held,
    ]);

    expect(atHome).toEqual(isAtHome ? ['rice'] : []);
    expect(lines).toEqual(
      isAtHome
        ? []
        : [expect.objectContaining({ quantity: 300, notes: MAYBE_NOTE })],
    );
  });

  it('is counted beside a doubted pack, which only the note names', () => {
    const { lines } = listOver(line('rice', 400, { unit: GRAM }), [
      judged({ heldQuantity: 200 }, 'HIGH'),
      judged({ id: 'doubted' }, 'LOW', ['PAST_PREDICTED_RUN_OUT']),
    ]);

    expect(lines).toEqual([
      expect.objectContaining({ quantity: 200, notes: MAYBE_NOTE }),
    ]);
  });

  it.each([
    ['a pinch', line('rice', 10, { unit: GRAM })],
    ['no amount', line('rice', null)],
  ])('is something to check when the plan needs %s of it', (_, needed) => {
    expect(
      listOver(needed, [judged({}, 'LOW', ['NOT_CONFIRMED_RECENTLY'])]),
    ).toEqual({ lines: [], toBuy: [], atHome: [], toCheck: ['rice'] });
  });
});

it('counts an amount the recipe does not state as at home with any of it held', () => {
  expect(
    derive(
      [cook('r')],
      [recipe('r', [line('salt', null)])],
      deviceCover([stack('salt', 0.5, { unit: GRAM })], UNITS, BY_ITEM),
    ),
  ).toMatchObject({ lines: [], atHome: ['salt'] });
});
