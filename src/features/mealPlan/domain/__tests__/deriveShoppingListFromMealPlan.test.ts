import {
  CAN,
  CUP,
  GRAM,
  KILOGRAM,
  PIECE,
  POUND,
  TABLESPOON,
  TEASPOON,
  UNITS,
} from '#/test-utils/builders/measuringUnits';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import {
  deriveShoppingListFromMealPlan,
  linesForLeftOff,
  mealsToShopFor,
  stacksToCheck,
  type MealToShopFor,
  type PlannedIngredient,
  type PlannedRecipe,
} from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import {
  deviceCover,
  serverCover,
  uncheckedCover,
  type HeldPantry,
  type HeldStack,
  type LineMatch,
  type PantryCover,
  type RecipeMatches,
} from '#features/mealPlan/domain/pantryCover';
import { afterCheck } from '#features/mealPlan/domain/checkedFood';
import type { HeldFood } from '#features/mealPlan/domain/heldFood';
import { madeListAfter } from '#features/mealPlan/domain/madeList';
import type { WhyListed } from '#features/mealPlan/domain/whyListed';
import type { Amount } from '#domain/measure';
import { quantityIn } from '#entities/unit/domain/conversion';
import type { StockDoubtReason } from '#entities/pantryItem/domain/stockCheck';

const TODAY = '2026-12-17';
const TOMORROW = '2026-12-18';
const DAY_AFTER = '2026-12-19';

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
  isBasic: false,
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

const amounts = (each: readonly Amount[]) =>
  each.map(({ quantity, unitId }) => `${quantity} ${unitId}`).join(' + ');

const heldAs = ({ counted, about, uncounted }: HeldFood) => {
  const compared = amounts(counted) + (about ? ` = ${amounts([about])}` : '');
  return [compared, amounts(uncounted)].filter(Boolean).join(' + ');
};

/** Why a food is listed, with its amounts, whatever the wording. */
const reason = (listed: WhyListed) => {
  if (listed.why === 'noneLeft') return listed.why;
  const needed = 'needed' in listed ? ` of ${amounts(listed.needed)}` : '';
  return `${listed.why}: ${heldAs(listed.held)}${needed}`;
};

const deriveWhole = (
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
    today: TODAY,
    noteOf: reason,
    mintId: () => `minted-${++minted}`,
  });

/** The list, its foods left off by name. */
const derive = (...from: Parameters<typeof deriveWhole>) => {
  const { lines, toBuy, atHome, toCheck } = deriveWhole(...from);
  return {
    lines,
    toBuy,
    atHome: atHome.map(({ name }) => name),
    toCheck: toCheck.map(({ name }) => name),
  };
};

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

/** An amount both systems read alike. */
const measured = (value: number, unitId: string) => {
  const reading = { value, unitId, symbol: unitId };
  return { value, unitId, metric: reading, imperial: reading };
};

/** The pantry holding `stacks`, read in metric. */
const holding = (stacks: readonly HeldStack[]): HeldPantry => ({
  stacks,
  units: UNITS,
  system: 'METRIC',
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
  foodId: `item-${name}`,
  broaderFoodIds: [],
  name,
  unitId: unit.id,
  heldQuantity,
  amountLeft: measured(heldQuantity, fields.unitId ?? unit.id),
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
      isBasic?: boolean;
      stacks?: (Omit<MatchedStack, 'confidence'> & Partial<MatchedStack>)[];
    }
  >,
): RecipeMatches => ({
  recipeId,
  servings: 1,
  lines: new Map(
    Object.entries(lines).map(
      ([name, { isBasic = false, stacks = [] }]): [string, LineMatch] => [
        `line-${name}`,
        {
          isUntrackedBasic: isBasic,
          stacks: stacks.map(each => ({ confidence: null, ...each })),
        },
      ],
    ),
  ),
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
          matched(id, {
            mince: { stacks: stacks.map(inGrams) },
          }),
        ),
        holding(stacks),
      ),
  ],
  ['the device’s match', (_, stacks) => deviceCover(holding(stacks), BY_ITEM)],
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
    read(derive([cook('r')], eggs, deviceCover(holding(stacks), matching)));

  it('is found by its name where the phone alone can say, and only then', () => {
    const held = [typed('Eggs ', 2), typed('Eggplant', 6)];

    expect(toBuy(held, BY_NAME)).toEqual(['eggs 1 pc']);
    expect(toBuy(held, BY_ITEM)).toEqual(['eggs 3 pc']);
  });

  it('is taken from the opened stack, then the one that expires first', () => {
    const drawnFrom = (opened: readonly string[]) =>
      deviceCover(
        holding([
          typed('Eggs', 1, { id: 'undated' }),
          typed('eggs', 1, { id: 'later', expiresOn: DAY_AFTER }),
          typed('EGGS', 1, { id: 'sooner', expiresOn: TOMORROW }),
        ]),
        { ...BY_NAME, opened: new Set(opened) },
      )({
        recipeId: 'r',
        servings: 1,
        ingredientId: 'line-eggs',
        name: 'eggs',
        itemId: null,
        isBasic: false,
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
            holding([
              typed('Milk', 1, { id: 'opened', expiresOn: '2026-12-30' }),
              typed('milk', 1, { id: 'closed', expiresOn: TOMORROW }),
            ]),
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
        holding([loaf]),
      ),
    ],
    ['the device', deviceCover(holding([loaf]), BY_ITEM)],
  ])('is bought, saying what is held, as %s matches it', (_, coverOf) => {
    expect(derive([cook('r')], bread, coverOf).lines).toEqual([
      expect.objectContaining({
        name: 'bread',
        quantity: 200,
        notes: 'uncompared: 1 pc',
      }),
    ]);
  });
});

describe('a few spoons of food held by the bottle', () => {
  const dressing = (id: string) =>
    recipe(id, [line('olive oil', 1, { unit: TABLESPOON })]);
  const bottle = (fields: Partial<HeldStack> = {}) =>
    deviceCover(holding([stack('olive oil', 1, fields)]), BY_ITEM);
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
      lines: [{ name: 'olive oil', quantity: 1, notes: 'uncompared: 1 pc' }],
      toCheck: [],
    });
  });
});

describe('another product of the same food, and a basic nobody enters', () => {
  const soup = [
    recipe('r', [
      line('chicken breast', 500, { unit: GRAM }),
      line('salt', null, { isBasic: true }),
      line('olive oil', 2, { unit: TABLESPOON, isBasic: true }),
    ]),
  ];
  const otherProduct = stack('a brand of chicken', 500, {
    unit: GRAM,
    foodId: 'item-chicken breast',
  });

  it.each<[string, PantryCover]>([
    [
      'the server',
      serverCover(
        [
          matched('r', {
            'chicken breast': {
              stacks: [{ id: otherProduct.id, held: grams(500) }],
            },
            salt: { isBasic: true },
            'olive oil': { isBasic: true },
          }),
        ],
        holding([otherProduct]),
      ),
    ],
    ['the device', deviceCover(holding([otherProduct]), BY_ITEM)],
  ])('are at home and to check, as %s matches them', (_, cover) => {
    expect(derive([cook('r')], soup, cover)).toEqual({
      lines: [],
      toBuy: [],
      atHome: ['chicken breast'],
      toCheck: ['salt', 'olive oil'],
    });
  });

  it('buys a basic the pantry shows used up', () => {
    const usedUp = [otherProduct, stack('salt', 0)];

    expect(
      derive([cook('r')], soup, deviceCover(holding(usedUp), BY_ITEM)),
    ).toMatchObject({ toBuy: ['salt'], toCheck: ['olive oil'] });
  });
});

describe('what only the server matches', () => {
  it('takes a stack the device does not hold as gone', () => {
    const cover = serverCover(
      [
        matched('r', {
          flour: { stacks: [{ id: 'gone', held: grams(500) }] },
        }),
      ],
      holding([]),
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
      holding([sliced, loaf]),
    );

    const { lines, atHome } = deriveWhole(
      [cook('r')],
      [recipe('r', [line('bread', 300, { unit: GRAM })])],
      cover,
    );

    expect(lines).toEqual([]);
    expect(atHome.map(({ name, held }) => [name, heldAs(held)])).toEqual([
      ['bread', '100 g + 1 pc = 500 g'],
    ]);
  });

  it('lists a line the server has not taken yet', () => {
    expect(
      read(
        derive(
          [cook('r')],
          [recipe('r', [line('leek', 1)])],
          serverCover([matched('r', {})], holding([])),
        ),
      ),
    ).toEqual(['leek 1 pc']);
  });
});

describe('stock the server judges', () => {
  const LAST_WEEK = '2026-12-10';
  /** One meal, over stacks of its food each held in grams. */
  const mealOver = (
    needed: PlannedIngredient,
    held: readonly (HeldStack & Pick<MatchedStack, 'confidence'>)[],
  ): Parameters<typeof deriveWhole> => [
    [cook('r', { plannedOn: TODAY })],
    [recipe('r', [needed])],
    serverCover(
      [
        matched('r', {
          [needed.name]: {
            stacks: held.map(each => ({
              ...inGrams(each),
              confidence: each.confidence,
            })),
          },
        }),
      ],
      holding(held),
    ),
  ];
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
    const { lines, atHome } = derive(
      ...mealOver(line('rice', 300, { unit: GRAM }), [held]),
    );

    expect(atHome).toEqual(isAtHome ? ['rice'] : []);
    expect(lines).toEqual(
      isAtHome ? [] : [expect.objectContaining({ quantity: 300 })],
    );
  });

  it.each([
    ['a pinch', line('rice', 10, { unit: GRAM })],
    ['no amount', line('rice', null)],
  ])(
    'is something to check, with what is held of it, when the plan needs %s',
    (_, needed) => {
      const { toCheck, ...rest } = deriveWhole(
        ...mealOver(needed, [judged({}, 'LOW', ['NOT_CONFIRMED_RECENTLY'])]),
      );

      expect(toCheck.map(({ name, held }) => [name, heldAs(held)])).toEqual([
        ['rice', '1000 g'],
      ]);
      expect(rest).toEqual({
        lines: [],
        toBuy: [],
        atHome: [],
        inDoubt: [],
      });
    },
  );
});

describe('why a food the pantry holds some of is listed', () => {
  type Judged = HeldStack & { readonly isDoubted?: boolean };
  const listed = (
    needs: readonly PlannedIngredient[],
    held: readonly Judged[],
  ) => {
    const { lines, inDoubt } = deriveWhole(
      [cook('r')],
      [recipe('r', needs)],
      serverCover(
        [
          matched(
            'r',
            Object.fromEntries(
              needs.map(({ name, itemId }) => [
                name,
                {
                  stacks: held
                    .filter(each => each.itemId === itemId)
                    .map(each => ({
                      ...inGrams(each),
                      confidence: each.isDoubted
                        ? {
                            level: 'LOW' as const,
                            reasons: ['NOT_CONFIRMED_RECENTLY' as const],
                          }
                        : null,
                    })),
                },
              ]),
            ),
          ),
        ],
        holding(held),
      ),
    );
    return {
      says: lines.map(({ quantity, unitId, notes }) => [
        `${quantity} ${unitId}`,
        notes,
      ]),
      isInDoubt: inDoubt.length > 0,
    };
  };
  const food = (quantity: number) => [line('food', quantity, { unit: GRAM })];
  const pack = (held: number, fields: Parameters<typeof stack>[2] = {}) =>
    stack('food', held, { unit: GRAM, ...fields });
  const doubted = (...args: Parameters<typeof pack>): Judged => ({
    ...pack(...args),
    isDoubted: true,
  });

  it.each<{
    held: string;
    stacks: readonly Judged[];
    needed: number;
    says: [toBuy: string, why: string | undefined];
    /** Its row says some may be at home, so a check of it is offered. */
    isInDoubt?: true;
  }>([
    { held: 'none', stacks: [], needed: 400, says: ['400 g', undefined] },
    {
      held: 'too little',
      stacks: [pack(100)],
      needed: 400,
      says: ['300 g', 'tooLittle: 100 g of 400 g'],
    },
    {
      held: 'too little, in a unit of another system',
      stacks: [pack(0.5, { unit: POUND })],
      needed: 400,
      says: ['200 g', 'tooLittle: 0.5 lb = 227 g of 400 g'],
    },
    {
      held: 'too little, some of it in doubt',
      stacks: [pack(100), doubted(100, { id: 'doubted' })],
      needed: 400,
      says: ['300 g', 'tooLittleEvenIfThere: 200 g of 400 g'],
      isInDoubt: true,
    },
    {
      held: 'enough, if what is in doubt is there',
      stacks: [pack(100), doubted(500, { id: 'doubted' })],
      needed: 400,
      says: ['300 g', 'enoughIfThere: 500 g'],
      isInDoubt: true,
    },
    {
      held: 'enough, past its date today',
      stacks: [pack(500, { expiresOn: '2026-12-15', expiryKind: 'LABEL' })],
      needed: 250,
      says: ['250 g', 'pastDate: 500 g'],
    },
    {
      held: "enough, past its date by the meal's day",
      stacks: [pack(500, { expiresOn: TODAY, expiryKind: 'LABEL' })],
      needed: 250,
      says: ['250 g', 'pastDateByThen: 500 g'],
    },
    {
      held: 'too little good, and more past its date',
      stacks: [
        pack(100),
        pack(500, {
          id: 'old',
          expiresOn: '2026-12-15',
          expiryKind: 'LABEL',
        }),
      ],
      needed: 400,
      says: ['300 g', 'tooLittle: 100 g of 400 g'],
    },
  ])(
    'says so with its amounts: $held',
    ({ stacks, needed, says, isInDoubt = false }) => {
      expect(listed(food(needed), stacks)).toEqual({ says: [says], isInDoubt });
    },
  );

  it('counts only what an earlier ingredient left of it', () => {
    // Two lines of one item under two names, as a recipe may write it.
    const twice = [
      line('food', 400, { unit: GRAM }),
      line('more food', 400, { unit: GRAM, itemId: 'item-food-2' }),
    ];
    const shared = (held: number) =>
      derive(
        [cook('r')],
        [recipe('r', twice)],
        serverCover(
          [
            matched('r', {
              food: { stacks: [{ id: 'stack-food', held: grams(held) }] },
              'more food': {
                stacks: [{ id: 'stack-food', held: grams(held) }],
              },
            }),
          ],
          holding([pack(held)]),
        ),
      ).lines.map(({ quantity, notes }) => [quantity, notes]);

    expect(shared(500)).toEqual([[300, 'tooLittle: 100 g of 400 g']]);
    expect(shared(400)).toEqual([[400, 'usedElsewhere: 400 g']]);
  });
});

describe('food in doubt, once it is checked', () => {
  const rice = (held: number, fields: Parameters<typeof stack>[2] = {}) =>
    stack('rice', held, { unit: GRAM, ...fields });
  const doubted = {
    level: 'LOW',
    reasons: ['NOT_CONFIRMED_RECENTLY'],
  } as const;

  it.each([
    { looked: 'the same pantry', pantryId: 'pantry-1', asked: ['rice'] },
    { looked: 'no pantry', pantryId: null, asked: ['rice'] },
    { looked: 'another pantry', pantryId: 'pantry-2', asked: [] },
  ])(
    'is still asked about once more is added with $looked looked in: $asked',
    ({ pantryId, asked }) => {
      const stock = rice(1000);
      const first = deriveWhole(
        [cook('r')],
        [recipe('r', [line('rice', 300, { unit: GRAM })])],
        serverCover(
          [
            matched('r', {
              rice: { stacks: [{ ...inGrams(stock), confidence: doubted }] },
            }),
          ],
          holding([stock]),
        ),
      );
      const second = deriveWhole([cook('s')], [recipe('s', [line('egg', 2)])]);
      const listed = [...first.lines, ...second.lines].map(
        ({ id, name, itemId }) => ({ id, name, itemId: itemId ?? null }),
      );
      const isPartlyChecked = false;
      const made = madeListAfter(
        madeListAfter(
          undefined,
          first,
          { pantryId: 'pantry-1', isPartlyChecked },
          listed,
        ),
        second,
        { pantryId, isPartlyChecked },
        listed,
      );

      expect(made.inDoubt.map(({ name }) => name)).toEqual(asked);
      expect(made.pantryId).toBe(pantryId ?? 'pantry-1');
    },
  );

  it.each<{
    found: string;
    /** The stock in doubt behind the 300 g of rice the list asks for. */
    stock?: HeldStack;
    /** What the check leaves of it, where that is not all. */
    left?: readonly HeldStack[];
    /** More of it, which nobody doubts. */
    sure?: HeldStack;
    /** What is left of that by the check, where that is not all. */
    sureLeft?: readonly HeldStack[];
    /** More in doubt that the check did not ask about, then and by the check. */
    unasked?: readonly [then: HeldStack, now: HeldStack];
    /** What an earlier meal took of it for a food, cooked by the check. */
    cooked?: { food: string; quantity: number };
    /** The line by then, where it is not as it was added. */
    line?: { id?: string; amount: Amount };
    /** Its row's reason once checked; null where it comes off the list. */
    stays: string | null;
  }>([
    { found: 'all of it is there', stays: null },
    { found: 'enough is left', left: [rice(400)], stays: null },
    {
      found: 'too little is left',
      left: [rice(100)],
      stays: 'tooLittle: 100 g of 300 g',
    },
    {
      found: 'too little is left, beside some nobody doubts',
      sure: rice(50, { id: 'sure' }),
      left: [rice(100)],
      stays: 'tooLittle: 150 g of 350 g',
    },
    {
      found: 'enough is left, also for some nobody doubted that is used since',
      sure: rice(200, { id: 'sure' }),
      sureLeft: [rice(100, { id: 'sure' })],
      left: [rice(400)],
      stays: null,
    },
    {
      found: 'too little is left for some nobody doubted that is used up since',
      sure: rice(200, { id: 'sure' }),
      sureLeft: [],
      left: [rice(300)],
      stays: 'tooLittle: 300 g of 500 g',
    },
    {
      found: 'too little is left, with more to ask about that is used since',
      left: [rice(100)],
      unasked: [rice(500, { id: 'other' }), rice(50, { id: 'other' })],
      stays: 'tooLittleEvenIfThere: 150 g of 300 g',
    },
    {
      found: 'enough is left for the meal still to cook, of one cooked since',
      sure: rice(200, { id: 'sure' }),
      sureLeft: [],
      left: [rice(300)],
      cooked: { food: 'rice', quantity: 200 },
      stays: null,
    },
    {
      found: 'enough is left once a meal of another food has had its part',
      stock: rice(500),
      left: [rice(300)],
      cooked: { food: 'basmati', quantity: 200 },
      stays: null,
    },
    { found: 'it is gone', left: [], stays: 'noneLeft' },
    {
      found: 'its amount does not compare',
      stock: rice(1, { unit: PIECE }),
      stays: 'uncompared: 1 pc',
    },
    {
      found: 'it joined a line that was there',
      line: { id: 'earlier', amount: grams(1300) },
      stays: 'enough: 1000 g',
    },
    {
      found: 'someone raised the amount',
      line: { amount: grams(2000) },
      stays: 'enough: 1000 g',
    },
  ])(
    'comes off the list only where it is enough for what the plan asked: $found',
    ({
      stock = rice(1000),
      left = [stock],
      sure,
      sureLeft = sure ? [sure] : [],
      unasked,
      cooked,
      line: changed,
      stays,
    }) => {
      const [unaskedThen, unaskedNow] = unasked ?? [];
      const held = [sure, stock, unaskedThen].filter(each => !!each);
      const needed = 300 + (sure && !cooked ? sure.heldQuantity : 0);
      const planned = [
        ...(cooked ? [{ id: 'cooked', ...cooked, plannedOn: TODAY }] : []),
        { id: 'r', food: 'rice', quantity: needed, plannedOn: TOMORROW },
      ];
      const meals = planned.map(({ id, plannedOn }) => cook(id, { plannedOn }));
      const derived = deriveWhole(
        meals,
        planned.map(({ id, food, quantity }) =>
          recipe(id, [line(food, quantity, { unit: GRAM })]),
        ),
        serverCover(
          planned.map(({ id, food }) =>
            matched(id, {
              [food]: {
                stacks: held.map(each => ({
                  ...inGrams(each),
                  confidence: each === sure ? null : doubted,
                })),
              },
            }),
          ),
          holding(held),
        ),
      );
      const added = derived.lines.find(({ name }) => name === 'rice');
      const listed = {
        id: added!.id,
        name: 'rice',
        itemId: 'item-rice',
        amount: grams(300),
        notes: added!.notes ?? null,
        ...changed,
      };
      const made = madeListAfter(
        undefined,
        derived,
        { pantryId: 'pantry-1', isPartlyChecked: false },
        [listed],
      );

      const { off, notes, inDoubt } = afterCheck(made.inDoubt, {
        recordedIds: new Set([stock.id]),
        pantry: holding([
          ...sureLeft,
          ...left,
          ...(unaskedNow ? [unaskedNow] : []),
        ]),
        // A plan the phone does not hold has all its meals still to cook.
        mealsOf: () =>
          cooked
            ? meals.map(meal => ({
                ...meal,
                isCompleted: meal.recipeId === 'cooked',
              }))
            : null,
        toBuy: [listed],
        today: TODAY,
        noteOf: reason,
      });

      expect({
        off: off.map(({ lineId }) => lineId),
        notes,
        leftToAsk: inDoubt.flatMap(food => [...stacksToCheck(food)]),
      }).toEqual({
        off: stays === null ? [listed.id] : [],
        notes: stays === null ? [] : [{ lineId: listed.id, note: stays }],
        leftToAsk: unasked ? ['other'] : [],
      });
    },
  );
});

it('counts an amount the recipe does not state as at home with any of it held', () => {
  expect(
    derive(
      [cook('r')],
      [recipe('r', [line('salt', null)])],
      deviceCover(holding([stack('salt', 0.5, { unit: GRAM })]), BY_ITEM),
    ),
  ).toMatchObject({ lines: [], atHome: ['salt'] });
});

it.each<{ held: HeldStack; needed: Amount; reads: string }>([
  {
    held: stack('rice', 1, { unit: POUND }),
    needed: grams(300),
    reads: '1 lb = 454 g',
  },
  {
    held: stack('rice', 3.3, { unit: CUP }),
    needed: { quantity: 100, unitId: TEASPOON.id },
    reads: '3.3 cup = 158 tsp',
  },
  {
    held: stack('rice', 18, { unit: TABLESPOON }),
    needed: { quantity: 1, unitId: CUP.id },
    reads: '18 tbsp = 1.125 cup',
  },
])(
  'reads what is held of a food against the meal that states an amount, not one to taste, in three figures or a cooking fraction: $reads',
  ({ held, needed, reads }) => {
    const { atHome } = deriveWhole(
      [cook('to taste'), cook('stated', { plannedOn: DAY_AFTER })],
      [
        recipe('to taste', [line('rice', null)]),
        recipe('stated', [
          line('rice', needed.quantity, { unit: { id: needed.unitId } }),
        ]),
      ],
      deviceCover(holding([held]), BY_ITEM),
    );

    expect(atHome.map(food => heldAs(food.held))).toEqual([reads]);
  },
);

it('names a food left off with what is held and needed, and lists it for all of that', () => {
  const { atHome } = deriveWhole(
    [cook('a'), cook('b')],
    ['a', 'b'].map(id => recipe(id, [line('rice', 150, { unit: GRAM })])),
    deviceCover(holding([stack('rice', 1, { unit: KILOGRAM })]), BY_ITEM),
  );

  expect(atHome).toEqual([
    expect.objectContaining({
      name: 'rice',
      held: {
        counted: [{ quantity: 1, unitId: KILOGRAM.id }],
        about: null,
        uncounted: [],
      },
      needed: [grams(300)],
    }),
  ]);
  expect(
    atHome.flatMap(food =>
      linesForLeftOff(food, { units: UNITS, mintId: () => 'added' }),
    ),
  ).toEqual([
    expect.objectContaining({
      id: 'added',
      name: 'rice',
      quantity: 300,
      unitId: GRAM.id,
    }),
  ]);
});
