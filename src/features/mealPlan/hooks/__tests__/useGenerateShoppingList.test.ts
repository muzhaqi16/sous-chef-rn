import { act } from '@testing-library/react-native';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  aRecipe,
  aRemovedRecipe,
  type RecipeLineSeed,
} from '#/test-utils/builders/recipe';
import { aRefusal, type AnswerOptions } from '#/test-utils/builders/edgeServer';
import { recipesAsked } from '#/test-utils/recipesAsked';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theReference, unitIdOf } from '#/test-utils/builders/reference';
import type { Seed } from '#/test-utils/builders/seed';
import {
  answerReach,
  answerScope,
  reachRead,
  reachReads,
} from '#/test-utils/builders/feed';
import {
  RecipeIngredientStockState,
  SyncScopeKind,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import type { StockDoubtReason } from '#entities/pantryItem/domain/stockCheck';
import { PlanPantryMatchesDocument } from '#features/mealPlan/offline/planPantryMatches.generated';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import { addDaysToKey } from '#domain/dateKey';
import { todayKey } from '#utils/dateUtils';
import { translateIn } from '#i18n';
import { useGenerateShoppingList } from '../useGenerateShoppingList';

const t = translateIn('mealPlan');

/**
 * The list is built from the plan and the recipes the device holds, so these
 * assert on what the server received: the same plan offline and online makes
 * the same writes.
 */

const PLAN_ID = 'plan-1';
const PLAN_NAME = 'Week One';
const RECIPE_NAME = 'Sunday Stew';
const TODAY = todayKey();
const YESTERDAY = addDaysToKey(TODAY, -1);
const TOMORROW = addDaysToKey(TODAY, 1);

const PLAN_SCOPE = { kind: SyncScopeKind.MealPlan, id: PLAN_ID };
const RECIPE_SCOPE = { kind: SyncScopeKind.Recipe, id: 'recipe-1' };

/** A line of `recipe-1`, in pieces, naming its item unless stated. */
const ingredient = (
  id: string,
  itemId: string,
  quantity: number,
  { linked = true }: { linked?: boolean } = {},
): RecipeLineSeed => ({
  id,
  name: `Ingredient ${id}`,
  quantity,
  unit: 'pc',
  item: linked ? { id: itemId } : null,
});

/** `recipe-1`, which serves two, with these lines. */
const stew = (lines: RecipeLineSeed[]) =>
  aRecipe({ id: 'recipe-1', name: RECIPE_NAME, servings: 2, lines });

const twoLines = () => [
  ingredient('ri-1', 'item-1', 3),
  ingredient('ri-2', 'item-2', 1),
];

const manyLines = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    ingredient(`ri-${i}`, `item-${i}`, 1),
  );

/** A meal of a recipe planned for today, for the plan's servings unless stated. */
const aMealOf = (
  recipeId: string,
  fields: Partial<Parameters<typeof aPlannedMeal>[0]> = {},
) =>
  aPlannedMeal({
    id: `meal-${recipeId}`,
    plannedOn: TODAY,
    recipe: { id: recipeId },
    customMealName: null,
    ...fields,
  });

/** The plan holding a meal of `recipe-1` for `servings`, and one custom meal. */
const thePlan = (
  servings = 4,
  meals = [
    aMealOf('recipe-1', { id: 'mpi-1', servings }),
    aPlannedMeal({ id: 'mpi-2', plannedOn: TODAY, mealType: 'LUNCH' }),
  ],
) => aMealPlan({ id: PLAN_ID, name: PLAN_NAME, homeId: 'home-1', meals });

/** The selected pantry, holding two pieces of `item-1`. */
const thePantry = () =>
  aPantry({
    id: 'pantry-1',
    selected: true,
    items: [
      aPantryItem({ id: 'stack-1', item: { id: 'item-1' }, quantity: 2 }),
    ],
  });

const inputOf = (variables: Record<string, unknown> | undefined) =>
  isRecord(variables?.input) ? variables.input : {};

/** A server that makes each list it is sent, and adds each line. */
const serving = () =>
  new EdgeServer()
    .answersFrom(CreateShoppingListDocument, variables => ({
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: { id: String(inputOf(variables).id) },
      },
    }))
    .answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [],
      },
    });

/** The lines each write carried, in the order sent. */
const sentLines = (server: EdgeServer) =>
  [
    ...server.requestsFor(CreateShoppingListDocument),
    ...server.requestsFor(AddItemToShoppingListDocument),
  ].map(variables => {
    const { items } = inputOf(variables);
    return Array.isArray(items) ? items.filter(isRecord) : [];
  });

const sendsNothing = (server: EdgeServer) =>
  expect(sentLines(server)).toEqual([]);

/** The picked list's lines as its screen lists them, both tabs. */
function usePickedListLines() {
  const { state } = usePaginatedShoppingItems({ listId: 'list-9' });
  return [...state.unpurchased.items, ...state.purchased.items];
}

function renderGenerate(
  seed: readonly Seed[],
  {
    server = serving(),
    planId = PLAN_ID,
    feed = false,
  }: {
    server?: EdgeServer;
    planId?: string | null;
    /** The change feed runs, reading what the account reaches. */
    feed?: boolean;
  } = {},
) {
  const view = renderHookOnDevice(
    () => ({
      generate: useGenerateShoppingList(planId).generateShoppingList,
      picked: usePickedListLines(),
    }),
    { seed, link: server.link, feed },
  );
  const generate = async (
    options: Parameters<
      ReturnType<typeof useGenerateShoppingList>['generateShoppingList']
    >[0] = { checkPantry: false },
  ) => {
    let response: Awaited<ReturnType<typeof view.result.current.generate>> =
      null;
    await act(async () => {
      response = await view.result.current.generate(options);
    });
    return response;
  };
  return { ...view, server, generate };
}

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    isOnline: true,
    apiReachable: true,
    selectedHomeId: 'home-1',
    selectedPantryId: null,
    isHomeSelectionReady: true,
  });
});

afterEach(() => {
  jest.clearAllMocks();
});

describe('generating a shopping list from a meal plan', () => {
  it('refuses a plan the device does not hold, sending nothing', async () => {
    const { generate, server } = renderGenerate([]);

    expect(await generate()).toBeNull();
    sendsNothing(server);
    expect(toastService.error).toHaveBeenCalledWith(t('mealPlan.needsThePlan'));
  });

  it('refuses with no plan at all', async () => {
    const { generate, server } = renderGenerate([thePlan()], { planId: null });

    expect(await generate()).toBeNull();
    sendsNothing(server);
  });

  describe('a planned recipe the feed has not read yet', () => {
    it('refuses offline without asking the feed, sending nothing', async () => {
      useStore.setState({ apiReachable: false });
      const { generate, server } = renderGenerate([thePlan()], { feed: true });

      expect(await generate()).toBeNull();
      expect(reachReads(server)).toEqual([]);
      sendsNothing(server);
      expect(toastService.error).toHaveBeenCalledWith(
        t('generateShoppingList.recipesNotHeld'),
      );
    });

    it('catches the feed up once online, and builds from the recipe it brings', async () => {
      const server = serving();
      answerScope(server, stew(twoLines()));
      answerReach(server, [PLAN_SCOPE]);
      const { generate } = renderGenerate([thePlan()], { server, feed: true });
      await reachRead(server);
      // The server took the plan: its recipe joins what the account reaches.
      answerReach(server, [PLAN_SCOPE, RECIPE_SCOPE]);

      const response = await generate();

      expect(reachReads(server)).toHaveLength(2);
      expect(response).toMatchObject({ lineCount: 2 });
    });

    it('refuses online once the feed brings none of it, sending nothing', async () => {
      const { generate, server } = renderGenerate([thePlan()], { feed: true });
      await reachRead(server);

      expect(await generate()).toBeNull();
      expect(reachReads(server)).toHaveLength(2);
      sendsNothing(server);
      expect(toastService.error).toHaveBeenCalledWith(
        t('generateShoppingList.recipesNotHeld'),
      );
    });
  });

  // A recipe holding more lines than the derive takes would be added in part.
  it('refuses a plan with a recipe over the ingredient limit, sending nothing', async () => {
    const { generate, server } = renderGenerate([
      thePlan(),
      stew(manyLines(MAX_RECIPE_INGREDIENTS + 1)),
    ]);

    expect(await generate()).toBeNull();
    sendsNothing(server);
    // Names the recipe and the limit: no refresh brings the rest in.
    expect(jest.mocked(toastService.error).mock.calls).toEqual([
      [
        `"${RECIPE_NAME}" has more than 100 ingredients, so it can't be added to a shopping list in full.`,
      ],
    ]);
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it('makes one list for the planned meals, naming the plan, and takes nothing from one with no recipe', async () => {
    const { generate, server } = renderGenerate([thePlan(), stew(twoLines())]);

    const response = await generate();

    const [create] = server.requestsFor(CreateShoppingListDocument);
    expect(response).toEqual({
      shoppingListId: inputOf(create).id,
      lineCount: 2,
    });
    // One write: the create carries the lines and names the plan.
    expect(inputOf(create)).toMatchObject({ mealPlanId: PLAN_ID });
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    // Two ingredients at double servings, each naming the meal it came from.
    expect(sentLines(server)).toEqual([
      [
        expect.objectContaining({
          item: { itemId: 'item-1' },
          quantity: { value: 6, unit: { id: 'unit-pc' } },
          recipeContext: {
            mealPlanId: PLAN_ID,
            mealPlanItemId: 'mpi-1',
            addedContext: 'FROM_MEAL_PLAN',
            recipeId: 'recipe-1',
            recipeIngredientId: 'ri-1',
          },
        }),
        expect.objectContaining({
          item: { itemId: 'item-2' },
          quantity: { value: 2, unit: { id: 'unit-pc' } },
          recipeContext: expect.objectContaining({
            recipeIngredientId: 'ri-2',
          }),
        }),
      ],
    ]);
  });

  it('adds nothing for a recipe the device removed, asking the feed for nothing', async () => {
    const { generate, server } = renderGenerate(
      [thePlan(), aRemovedRecipe('recipe-1')],
      { feed: true },
    );
    await reachRead(server);

    expect(await generate()).toBeNull();
    expect(reachReads(server)).toHaveLength(1);
    sendsNothing(server);
    expect(toastService.info).toHaveBeenCalledWith(
      t('generateShoppingList.nothingToAdd'),
    );
  });

  // Straight after an import a recipe's lines name no item; the server links
  // them on a background job, and the feed brings the links.
  it('builds from a held recipe as it stands, naming a line not linked yet', async () => {
    const { generate, server } = renderGenerate(
      [
        thePlan(),
        stew([
          ingredient('ri-1', 'item-1', 3),
          ingredient('ri-2', 'item-2', 1, { linked: false }),
        ]),
      ],
      { feed: true },
    );
    await reachRead(server);

    const response = await generate();

    expect(reachReads(server)).toHaveLength(1);
    expect(response).toMatchObject({ lineCount: 2 });
    expect(sentLines(server)[0]?.map(line => line.item)).toEqual([
      { itemId: 'item-1' },
      { inline: expect.objectContaining({ name: 'Ingredient ri-2' }) },
    ]);
  });

  it('sends 50 of 63 lines with the create, the rest as an add, and reports all of them', async () => {
    const { generate, server } = renderGenerate([
      thePlan(2),
      stew(manyLines(63)),
    ]);

    const response = await generate();

    expect(sentLines(server).map(lines => lines.length)).toEqual([50, 13]);
    expect(response).toMatchObject({ lineCount: 63 });
    expect(jest.mocked(toastService.success).mock.calls).toEqual([
      ['63 items to buy', { detail: undefined }],
    ]);
  });

  describe('into a list the person picked', () => {
    it('adds the lines to it, rather than to a list it made', async () => {
      const { generate, server } = renderGenerate([
        thePlan(),
        stew(twoLines()),
      ]);

      const response = await generate({
        checkPantry: false,
        shoppingListId: 'list-9',
      });

      expect(response).toEqual({ shoppingListId: 'list-9', lineCount: 2 });
      expect(useStore.getState().selectedShoppingListId).toBe('list-9');
      expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
      expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
        expect.objectContaining({
          input: expect.objectContaining({ shoppingListId: 'list-9' }),
        }),
      ]);
    });

    it('shows the lines on their way, and takes them back when the add is refused', async () => {
      const server = new EdgeServer()
        .answers(AddItemToShoppingListDocument, {
          addItemsToShoppingList: {
            __typename: 'ForbiddenError',
            code: 'FORBIDDEN',
            message: 'guest',
          },
        })
        .holds(AddItemToShoppingListDocument);
      const { result } = renderGenerate([thePlan(), stew(twoLines())], {
        server,
      });
      let response: unknown = 'unsettled';
      await act(async () => {
        void result.current
          .generate({ checkPantry: false, shoppingListId: 'list-9' })
          .then(settled => {
            response = settled;
          });
      });
      await server.receives(AddItemToShoppingListDocument);
      const shown = () =>
        result.current.picked.map(line => line.itemName).sort();
      expect(shown()).toEqual(['Ingredient ri-1', 'Ingredient ri-2']);

      await server.release(AddItemToShoppingListDocument);
      await act(async () => undefined);

      expect(response).toBeNull();
      expect(shown()).toEqual([]);
      expect(toastService.success).not.toHaveBeenCalled();
      expect(toastService.error).toHaveBeenCalled();
    });
  });

  describe('the meals it shops for', () => {
    it('leaves out a past meal and a cooked one, whose recipes it never reads', async () => {
      const { generate, server } = renderGenerate([
        thePlan(4, [
          aMealOf('recipe-past', { plannedOn: YESTERDAY }),
          aMealOf('recipe-cooked', { isCompleted: true }),
          aMealOf('recipe-1', { plannedOn: TOMORROW }),
        ]),
        stew(twoLines()),
      ]);

      await generate();

      // The plan is for four and the recipe for two.
      expect(sentLines(server)[0]?.map(line => line.quantity)).toEqual([
        { value: 6, unit: { id: 'unit-pc' } },
        { value: 2, unit: { id: 'unit-pc' } },
      ]);
    });

    it('says nothing is left to shop for once every meal is past or cooked', async () => {
      const { generate, server } = renderGenerate([
        thePlan(4, [
          aMealOf('recipe-1', { plannedOn: YESTERDAY }),
          aMealOf('recipe-1', { id: 'mpi-2', isCompleted: true }),
        ]),
        stew(twoLines()),
      ]);

      expect(await generate()).toBeNull();
      sendsNothing(server);
      expect(toastService.info).toHaveBeenCalledWith(
        t('generateShoppingList.nothingLeft'),
      );
    });
  });

  describe('looking in the pantry', () => {
    const named = (id: string) => ({ ingredient: { id } });
    /** The server matching `ri-1` to the pantry's stack of two, and `ri-2` to none. */
    const matching = ({
      isBasic = false,
      cannotRead = [],
      confidence = { level: 'HIGH', reasons: [] },
      ...options
    }: {
      /** `ri-2` is a pantry basic. */
      isBasic?: boolean;
      /** The recipes the server answers with nothing. */
      cannotRead?: readonly string[];
      confidence?: { level: 'HIGH' | 'LOW'; reasons: StockDoubtReason[] };
    } & AnswerOptions = {}) =>
      serving().answersFrom(
        PlanPantryMatchesDocument,
        variables => ({
          recipePantryMatches: recipesAsked(variables).map(({ recipeId }) =>
            cannotRead.includes(recipeId)
              ? null
              : {
                  ingredientMatches: [
                    {
                      ...named('ri-1'),
                      stock: {
                        state: RecipeIngredientStockState.Short,
                        stacks: [
                          {
                            heldQuantity: { value: 2, unitId: 'unit-pc' },
                            pantryItem: {
                              id: 'stack-1',
                              stockConfidence: confidence,
                            },
                          },
                        ],
                      },
                    },
                    {
                      ...named('ri-2'),
                      stock: {
                        state: isBasic
                          ? RecipeIngredientStockState.UntrackedBasic
                          : RecipeIngredientStockState.Short,
                        stacks: [],
                      },
                    },
                  ],
                },
          ),
        }),
        options,
      );
    const summary = () => jest.mocked(toastService.success).mock.calls;

    it('asks the server in one request, naming each recipe once for each number of servings', async () => {
      const server = matching();
      const { generate } = renderGenerate(
        [
          thePlan(4, [
            aMealOf('recipe-1'),
            aMealOf('recipe-1', { id: 'again', plannedOn: TOMORROW }),
            aMealOf('recipe-1', { id: 'for-two', servings: 2 }),
            aMealOf('recipe-2'),
            aMealOf('no-lines'),
          ]),
          aRecipe({ id: 'no-lines', servings: 2, lines: [] }),
          stew(twoLines()),
          aRecipe({
            id: 'recipe-2',
            servings: 2,
            lines: [ingredient('ri-3', 'item-3', 1)],
          }),
          thePantry(),
        ],
        { server },
      );

      await generate({});

      expect(server.requestsFor(PlanPantryMatchesDocument)).toEqual([
        {
          pantryId: 'pantry-1',
          today: TODAY,
          recipes: [
            { recipeId: 'recipe-1', servingsToCook: 2 },
            { recipeId: 'recipe-1', servingsToCook: 4 },
            { recipeId: 'recipe-2', servingsToCook: 4 },
          ],
        },
      ]);
    });

    it('looks in the pantry of the plan’s home while another home is selected', async () => {
      const server = matching();
      const { generate } = renderGenerate(
        [
          thePlan(),
          stew(twoLines()),
          aPantry({ id: 'cellar', homeId: 'home-1', name: 'Cellar' }),
          aPantry({ id: 'kitchen', homeId: 'home-1', isDefault: true }),
          aPantry({ id: 'pantry-2', homeId: 'home-2', selected: true }),
          aHome({ id: 'home-2' }),
        ],
        { server },
      );

      await generate({});

      expect(
        server
          .requestsFor(PlanPantryMatchesDocument)
          .map(({ pantryId }) => pantryId),
      ).toEqual(['kitchen']);
    });

    it('takes off what the server matches, and names a basic to check', async () => {
      const server = matching({ isBasic: true });
      const { generate } = renderGenerate(
        [thePlan(), stew(twoLines()), thePantry()],
        { server },
      );

      await generate({});

      expect(sentLines(server)).toEqual([
        [
          expect.objectContaining({
            item: { itemId: 'item-1' },
            quantity: { value: 4, unit: { id: 'unit-pc' } },
          }),
        ],
      ]);
      expect(summary()).toEqual([
        ['1 item to buy', { detail: 'Check that you have: Ingredient ri-2' }],
      ]);
    });

    it('says how many ingredients are at home', async () => {
      const server = matching();
      const seed = [
        thePlan(2),
        stew([
          ingredient('ri-1', 'item-1', 1),
          ingredient('ri-2', 'item-2', 1),
        ]),
        thePantry(),
      ];
      const { generate } = renderGenerate(seed, { server });

      await generate({});

      expect(summary()).toEqual([
        ['1 item to buy · 1 already at home', { detail: undefined }],
      ]);
    });

    const GRAM = { id: 'unit-g', symbol: 'g', type: 'WEIGHT' };
    const POUND = {
      id: 'unit-lb',
      symbol: 'lb',
      type: 'WEIGHT',
      baseUnitId: 'unit-g',
      conversionFactor: 453.59237,
    };

    /** The pantry's stack of the food, in its own unit. */
    interface AtHome {
      value: number;
      unit: string;
      expiresOn?: string;
      isDoubted?: boolean;
      /** What the server says the stack holds in the unit needed. */
      held: number;
    }

    it.each<{
      food: string;
      needs: [value: number, unit: string];
      atHome: AtHome;
      toBuy: number;
      note: string;
    }>([
      {
        food: 'lentils, with too little held',
        needs: [400, 'g'],
        atHome: { value: 100, unit: 'g', held: 100 },
        toBuy: 300,
        note: 'Have 100 g of the 400 g needed',
      },
      {
        food: 'ricotta, past its date',
        needs: [250, 'g'],
        atHome: { value: 500, unit: 'g', held: 500, expiresOn: YESTERDAY },
        toBuy: 250,
        note: "Have 500 g, but it's past its date",
      },
      {
        food: 'spinach, enough if it is still there',
        needs: [200, 'g'],
        atHome: { value: 1, unit: 'lb', held: 453.59237, isDoubted: true },
        toBuy: 200,
        note: 'May have 1 lb, enough if still there',
      },
      {
        food: 'bananas, too few even if still there',
        needs: [3, 'lb'],
        atHome: { value: 1, unit: 'lb', held: 1, isDoubted: true },
        toBuy: 3,
        note: 'May have 1 lb of the 3 lb needed',
      },
    ])(
      'says on the line why it buys $food',
      async ({ needs: [value, unit], atHome, toBuy, note }) => {
        const server = serving().answers(PlanPantryMatchesDocument, {
          recipePantryMatches: [
            {
              ingredientMatches: [
                {
                  ...named('ri-1'),
                  stock: {
                    state: RecipeIngredientStockState.Short,
                    stacks: [
                      {
                        heldQuantity: {
                          value: atHome.held,
                          unitId: unitIdOf(unit),
                        },
                        pantryItem: {
                          id: 'stack-1',
                          stockConfidence: atHome.isDoubted
                            ? {
                                level: 'LOW',
                                reasons: ['NOT_CONFIRMED_RECENTLY'],
                              }
                            : { level: 'HIGH', reasons: [] },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        });
        const { generate } = renderGenerate(
          [
            theReference({ units: [GRAM, POUND] }),
            thePlan(2),
            stew([{ ...ingredient('ri-1', 'item-1', value), unit }]),
            aPantry({
              id: 'pantry-1',
              selected: true,
              items: [
                aPantryItem({
                  id: 'stack-1',
                  item: { id: 'item-1' },
                  quantity: atHome.value,
                  unit: { symbol: atHome.unit, type: 'WEIGHT' },
                  expiresOn: atHome.expiresOn ?? null,
                  expiryKind: atHome.expiresOn ? 'LABEL' : null,
                }),
              ],
            }),
          ],
          { server },
        );

        await generate({});

        expect(server.requestsFor(PlanPantryMatchesDocument)).toEqual([
          expect.objectContaining({ today: TODAY }),
        ]);
        expect(sentLines(server)).toEqual([
          [
            expect.objectContaining({
              item: { itemId: 'item-1' },
              quantity: { value: toBuy, unit: { id: unitIdOf(unit) } },
              notes: note,
            }),
          ],
        ]);
        expect(summary()).toEqual([['1 item to buy', { detail: undefined }]]);
      },
    );

    it('makes no list when the pantry covers the plan', async () => {
      const server = matching();
      const { generate } = renderGenerate(
        [thePlan(2), stew([ingredient('ri-1', 'item-1', 2)]), thePantry()],
        { server },
      );

      expect(await generate({})).toBeNull();
      sendsNothing(server);
      expect(toastService.info).toHaveBeenCalledWith(
        t('generateShoppingList.nothingToBuy'),
        { detail: undefined },
      );
    });

    it.each<[string, () => EdgeServer]>([
      [
        'with the API out of reach',
        () => {
          useStore.setState({ apiReachable: false });
          return serving();
        },
      ],
      [
        'when the server fails',
        () => matching().fails(PlanPantryMatchesDocument, new Error('timeout')),
      ],
      [
        'when it cannot read one recipe',
        () => matching({ cannotRead: ['recipe-2'] }),
      ],
      [
        'when it answers beside a failure',
        () =>
          matching({
            errors: () => [aRefusal(TopLevelErrorCode.InternalServerError)],
          }),
      ],
    ])(
      'takes off what the device matches %s, and says the check was partial',
      async (_, reach) => {
        const server = reach();
        const { generate } = renderGenerate(
          [
            thePlan(4, [aMealOf('recipe-1'), aMealOf('recipe-2')]),
            stew(twoLines()),
            aRecipe({
              id: 'recipe-2',
              servings: 2,
              lines: [ingredient('ri-3', 'item-3', 1)],
            }),
            aPantry({
              id: 'pantry-1',
              selected: true,
              items: [
                aPantryItem({
                  id: 'stack-1',
                  item: { id: 'a-kind-of-item-1' },
                  broaderFoodIds: ['item-1'],
                  quantity: 2,
                }),
                // How much of it a cook could make isn't known.
                aPantryItem({
                  id: 'stack-2',
                  madeFoodIds: ['item-3'],
                  quantity: 9,
                }),
              ],
            }),
          ],
          { server },
        );

        await generate({});

        // Two of the six pieces are held.
        expect(
          sentLines(server)[0]?.map(line => [line.item, line.quantity]),
        ).toEqual([
          [{ itemId: 'item-1' }, { value: 4, unit: { id: 'unit-pc' } }],
          [{ itemId: 'item-2' }, { value: 2, unit: { id: 'unit-pc' } }],
          [{ itemId: 'item-3' }, { value: 2, unit: { id: 'unit-pc' } }],
        ]);
        expect(summary()).toEqual([
          [
            '3 items to buy',
            { detail: t('generateShoppingList.pantryPartlyChecked') },
          ],
        ]);
      },
    );

    it('names what to check beside a partial check', async () => {
      useStore.setState({ apiReachable: false });
      const { generate } = renderGenerate([
        theReference({
          units: [
            {
              id: 'unit-tbsp',
              symbol: 'tbsp',
              type: 'VOLUME',
              conversionFactor: 14.79,
            },
            { id: 'unit-pc', symbol: 'pc', type: 'COUNT', conversionFactor: 1 },
          ],
        }),
        thePlan(2),
        stew([
          { ...ingredient('ri-1', 'item-1', 1), unit: 'tbsp' },
          ingredient('ri-2', 'item-2', 1),
          { ...ingredient('ri-3', 'item-3', 1), name: 'Salt' },
        ]),
        thePantry(),
      ]);

      await generate({});

      expect(summary()).toEqual([
        [
          '1 item to buy',
          {
            detail: `Check that you have: Ingredient ri-1, Salt\n${t(
              'generateShoppingList.pantryPartlyChecked',
            )}`,
          },
        ],
      ]);
    });

    it('draws an opened package first in a partial check', async () => {
      useStore.setState({ apiReachable: false });
      const { generate, server } = renderGenerate([
        thePlan(2, [
          aMealOf('recipe-1', { id: 'today', servings: 2 }),
          aMealOf('recipe-1', {
            id: 'tomorrow',
            servings: 2,
            plannedOn: TOMORROW,
          }),
        ]),
        stew([ingredient('ri-1', 'item-1', 1)]),
        aPantry({
          id: 'pantry-1',
          selected: true,
          items: [
            aPantryItem({
              id: 'closed',
              item: { id: 'item-1' },
              quantity: 1,
              expiresOn: TODAY,
            }),
            aPantryItem({
              id: 'opened',
              item: { id: 'item-1' },
              quantity: 1,
              batches: [aPantryItemBatch({ id: 'b-1', isOpened: true })],
            }),
          ],
        }),
      ]);

      await generate({});

      // Today's meal takes the opened one; the other is past its date tomorrow.
      expect(sentLines(server)[0]?.map(line => line.quantity)).toEqual([
        { value: 1, unit: { id: 'unit-pc' } },
      ]);
    });

    it('looks in the whole pantry by name without an account, and says nothing of a part', async () => {
      const { generate } = renderGenerate([
        aDeviceProfile(),
        thePlan(2),
        stew(twoLines()),
        aPantry({
          id: 'pantry-1',
          selected: true,
          items: [
            aPantryItem({
              id: 'typed',
              item: { id: 'local-item-typed' },
              name: 'ingredient RI-1',
              quantity: 3,
            }),
          ],
        }),
      ]);

      await generate({});

      expect(summary()).toEqual([
        ['1 item to buy · 1 already at home', { detail: undefined }],
      ]);
    });

    it('says it was not looked in when the device does not hold it', async () => {
      const { generate, server } = renderGenerate([
        thePlan(),
        stew(twoLines()),
      ]);

      await generate({});

      expect(server.requestsFor(PlanPantryMatchesDocument)).toEqual([]);
      expect(sentLines(server)[0]?.map(line => line.quantity)).toEqual([
        { value: 6, unit: { id: 'unit-pc' } },
        { value: 2, unit: { id: 'unit-pc' } },
      ]);
      expect(summary()).toEqual([
        [
          '2 items to buy',
          { detail: t('generateShoppingList.pantryNotChecked') },
        ],
      ]);
    });

    it('counts an ingredient listed in two units as one item', async () => {
      const { generate, server } = renderGenerate([
        thePlan(2),
        stew([
          ingredient('ri-1', 'item-1', 1),
          { ...ingredient('ri-2', 'item-1', 1), unit: 'bunch' },
        ]),
      ]);

      await generate({ checkPantry: false });

      expect(sentLines(server)[0]).toHaveLength(2);
      expect(summary()).toEqual([['1 item to buy', { detail: undefined }]]);
    });

    it('is left out when the person turns it off', async () => {
      const { generate, server } = renderGenerate([
        thePlan(),
        stew(twoLines()),
        thePantry(),
      ]);

      await generate({ checkPantry: false });

      expect(server.requestsFor(PlanPantryMatchesDocument)).toEqual([]);
      expect(summary()).toEqual([['2 items to buy', { detail: undefined }]]);
    });
  });
});
