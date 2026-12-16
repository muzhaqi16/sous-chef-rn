import { act } from '@testing-library/react-native';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  aRecipe,
  aRemovedRecipe,
  type RecipeLineSeed,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  answerReach,
  answerScope,
  reachRead,
  reachReads,
} from '#/test-utils/builders/feed';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import { t } from '#i18n';
import { useGenerateShoppingList } from '../useGenerateShoppingList';

/**
 * The list is built from the plan and the recipes the device holds, so these
 * assert on what the server received: the same plan offline and online makes
 * the same writes.
 */

const PLAN_ID = 'plan-1';
const PLAN_NAME = 'Week One';
const RECIPE_NAME = 'Sunday Stew';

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

/** The plan holding a meal of `recipe-1` for `servings`, and one custom meal. */
const thePlan = (servings = 4) =>
  aMealPlan({
    id: PLAN_ID,
    name: PLAN_NAME,
    homeId: 'home-1',
    meals: [
      aPlannedMeal({
        id: 'mpi-1',
        servings,
        recipe: { id: 'recipe-1' },
        customMealName: null,
      }),
      aPlannedMeal({ id: 'mpi-2', mealType: 'LUNCH' }),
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

  it('makes one list for the planned meals, naming the plan, and skips the one with no recipe', async () => {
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
  it('builds from a held recipe as it stands, leaving out a line not linked yet', async () => {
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
    expect(response).toMatchObject({ lineCount: 1 });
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
      [
        t('generateShoppingList.createdSuccess', {
          name: t('generateShoppingList.defaultName', { name: PLAN_NAME }),
          count: 63,
          shared: '',
        }),
      ],
    ]);
  });

  describe('into a list the person picked', () => {
    it('adds the lines to it and names it, rather than a list it made', async () => {
      const { generate, server } = renderGenerate([
        thePlan(),
        stew(twoLines()),
      ]);

      const response = await generate({
        checkPantry: false,
        shoppingListId: 'list-9',
        shoppingListName: 'Weekly shop',
      });

      expect(response).toEqual({ shoppingListId: 'list-9', lineCount: 2 });
      expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
      expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
        expect.objectContaining({
          input: expect.objectContaining({ shoppingListId: 'list-9' }),
        }),
      ]);
      expect(toastService.success).toHaveBeenCalledWith(
        t('toasts.addedItemsToList', { count: 2, listName: 'Weekly shop' }),
      );
    });

    it('says the lines went to the shopping list when its name is not held', async () => {
      const { generate } = renderGenerate([thePlan(), stew(twoLines())]);

      await generate({ checkPantry: false, shoppingListId: 'list-9' });

      expect(toastService.success).toHaveBeenCalledWith(
        t('toasts.addedItems', { count: 2 }),
      );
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

  it('deducts nothing and says the pantry was not checked when none of it is held', async () => {
    const { generate, server } = renderGenerate([thePlan(), stew(twoLines())]);

    await generate({});

    expect(sentLines(server)[0]?.map(line => line.quantity)).toEqual([
      { value: 6, unit: { id: 'unit-pc' } },
      { value: 2, unit: { id: 'unit-pc' } },
    ]);
    expect(toastService.info).toHaveBeenCalledWith(
      t('generateShoppingList.pantryNotChecked'),
    );
    expect(toastService.info).not.toHaveBeenCalledWith(
      t('generateShoppingList.pantryPartlyChecked'),
    );
  });

  // A pantry the device holds is held whole, so the check is complete offline.
  it('deducts the stock the pantry holds', async () => {
    const { generate, server } = renderGenerate([
      thePlan(),
      stew(twoLines()),
      aPantry({
        id: 'pantry-1',
        selected: true,
        items: [
          aPantryItem({ id: 'stack-1', item: { id: 'item-1' }, quantity: 2 }),
        ],
      }),
    ]);

    await generate({});

    expect(sentLines(server)[0]?.map(line => line.quantity)).toEqual([
      { value: 4, unit: { id: 'unit-pc' } },
      { value: 2, unit: { id: 'unit-pc' } },
    ]);
    expect(toastService.info).not.toHaveBeenCalledWith(
      t('generateShoppingList.pantryPartlyChecked'),
    );
    expect(toastService.info).not.toHaveBeenCalledWith(
      t('generateShoppingList.pantryNotChecked'),
    );
  });
});
