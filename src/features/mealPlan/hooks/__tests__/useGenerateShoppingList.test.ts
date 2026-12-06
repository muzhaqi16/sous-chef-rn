import { act } from '@testing-library/react-native';
import { feedEngine } from '#apollo/feed/feedEngine';
import { memoryScreen } from '#/test-utils/memoryPlatform';
import {
  recordMock,
  landListSeed,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import {
  landPlans,
  leftoversLunch,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import { landPantry, stackRow } from '#/test-utils/fixtures/pantryFixtures';
import {
  heldLineIds,
  holdListsInReplica,
} from '#/test-utils/fixtures/shoppingListFixtures';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import type { RecipeIngredientRow } from '#entities/recipe/recipeRows.generated';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import {
  AddedContext,
  ErrorCode,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import { holdScopes } from '#/test-utils/listRowSeed';
import {
  landRecipes,
  recipeLineRow,
  recipeRow,
} from '#/test-utils/fixtures/recipeFixtures';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import { t } from '#i18n';
import { useGenerateShoppingList } from '../useGenerateShoppingList';

/**
 * The list is built from the plan's rows and the recipes the device holds, so
 * these assert on what the hook SENDS: the same plan offline and online makes
 * the same writes.
 */

const PLAN_ID = 'plan-1';
const PLAN_NAME = 'Week One';
const RECIPE_NAME = 'Sunday Stew';

/** A line of `recipe-1` as its row holds it, linked to its item unless stated. */
const ingredient = (
  id: string,
  itemId: string,
  quantity: number,
  { linked = true }: { linked?: boolean } = {},
): RecipeIngredientRow =>
  recipeLineRow({
    id,
    name: `Ingredient ${id}`,
    quantity,
    unit: asAbbreviation({
      __typename: 'Unit',
      id: 'unit-1',
      name: 'piece',
      symbol: 'pc',
    }),
    item: linked
      ? {
          __typename: 'Item',
          version: 1,
          id: itemId,
          name: `Item ${itemId}`,
          imageUrl: null,
        }
      : null,
  });

/** The device holding `recipe-1`, which serves two, with these lines. */
const holdRecipe = (lines: RecipeIngredientRow[]) =>
  landRecipes(
    [recipeRow({ id: 'recipe-1', name: RECIPE_NAME, servings: 2 })],
    lines,
  );

const twoLines = () => [
  ingredient('ri-1', 'item-1', 3),
  ingredient('ri-2', 'item-2', 1),
];

const manyLines = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    ingredient(`ri-${i}`, `item-${i}`, 1),
  );

/** The plan holding a meal of `recipe-1` for four, and one custom meal. */
const landPlan = (servings = 4) =>
  landPlans(
    [planRow({ id: PLAN_ID, name: PLAN_NAME, homeId: 'home-1' })],
    [
      recipeDinner({
        id: 'mpi-1',
        mealPlanId: PLAN_ID,
        servings,
        recipe: { __typename: 'Recipe', version: 1, id: 'recipe-1' },
      }),
      leftoversLunch({ id: 'mpi-2', mealPlanId: PLAN_ID }),
    ],
  );

function createMock() {
  return recordMock(CreateShoppingListDocument, {
    data: {
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: { __typename: 'ShoppingList', version: 1, id: 'list-1' },
      },
    },
    partial: true,
  });
}

function addMock() {
  return recordMock(AddItemToShoppingListDocument, {
    data: {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [],
      },
    },
    partial: true,
  });
}

type Fired = { input?: { items?: Array<Record<string, unknown>> } };
const sentItems = (fired: unknown) => (fired as Fired).input?.items ?? [];

holdListsInReplica();

// Called through: the engine is not started here, so a catch-up reads nothing.
let catchUp: jest.SpiedFunction<typeof feedEngine.catchUp>;

beforeEach(() => {
  catchUp = jest.spyOn(feedEngine, 'catchUp');
});

afterEach(() => {
  catchUp.mockRestore();
  useStore.setState({ apiReachable: true, isOnline: true });
  memoryScreen().setFocused(true);
  jest.clearAllMocks();
});

describe('generating a shopping list from a meal plan', () => {
  it('refuses a plan the device does not hold, without firing anything', async () => {
    const create = createMock();
    const add = addMock();
    const { result } = renderHookWithApollo(
      () => useGenerateShoppingList(PLAN_ID),
      { operationMocks: [create.mock, add.mock] },
    );

    expect(await result.current.generateShoppingList({})).toBeNull();
    expect(create.fired).toHaveLength(0);
    expect(add.fired).toHaveLength(0);
    expect(toastService.error).toHaveBeenCalledWith(t('mealPlan.needsThePlan'));
  });

  it('refuses with no plan id at all', async () => {
    const create = createMock();
    const { result } = renderHookWithApollo(
      () => useGenerateShoppingList(null),
      { operationMocks: [create.mock] },
    );

    expect(await result.current.generateShoppingList({})).toBeNull();
    expect(create.fired).toHaveLength(0);
  });

  it('does not expose an offline gate: the action is derived, not requested', () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderHookWithApollo(() =>
      useGenerateShoppingList(PLAN_ID),
    );

    expect('isApiUnavailable' in result.current).toBe(false);
    expect(typeof result.current.generateShoppingList).toBe('function');
  });

  describe('a planned recipe the feed has not read yet', () => {
    it('refuses offline without asking the feed, firing nothing', async () => {
      useStore.setState({ apiReachable: false });
      landPlan();
      const create = createMock();
      const { result } = renderHookWithApollo(
        () => useGenerateShoppingList(PLAN_ID),
        { operationMocks: [create.mock] },
      );

      expect(
        await result.current.generateShoppingList({ checkPantry: false }),
      ).toBeNull();
      expect(catchUp).not.toHaveBeenCalled();
      expect(create.fired).toHaveLength(0);
      expect(toastService.error).toHaveBeenCalledWith(
        t('generateShoppingList.recipesNotHeld'),
      );
    });

    it('catches the feed up once online, and builds from the row it brings', async () => {
      landPlan();
      catchUp.mockImplementation(() => holdRecipe(twoLines()));
      const create = createMock();
      const { result } = renderHookWithApollo(
        () => useGenerateShoppingList(PLAN_ID),
        { operationMocks: [create.mock, addMock().mock] },
      );

      const response = await result.current.generateShoppingList({
        checkPantry: false,
      });

      expect(catchUp).toHaveBeenCalledTimes(1);
      expect(response).toEqual({ shoppingListId: 'list-1', lineCount: 2 });
    });

    it('refuses online once the feed brings no row of it, firing nothing', async () => {
      landPlan();
      const create = createMock();
      const { result } = renderHookWithApollo(
        () => useGenerateShoppingList(PLAN_ID),
        { operationMocks: [create.mock] },
      );

      const response = await result.current.generateShoppingList({
        checkPantry: false,
      });

      expect(response).toBeNull();
      expect(catchUp).toHaveBeenCalledTimes(1);
      expect(create.fired).toHaveLength(0);
      expect(toastService.error).toHaveBeenCalledWith(
        t('generateShoppingList.recipesNotHeld'),
      );
    });
  });

  // A recipe holding more lines than the derive takes would be added in part.
  it('refuses a plan with a recipe over the ingredient limit, without firing anything', async () => {
    landPlan();
    holdRecipe(manyLines(MAX_RECIPE_INGREDIENTS + 1));
    const create = createMock();
    const add = addMock();
    const { result } = renderHookWithApollo(
      () => useGenerateShoppingList(PLAN_ID),
      { operationMocks: [create.mock, add.mock] },
    );

    const response = await result.current.generateShoppingList({
      checkPantry: false,
    });

    expect(response).toBeNull();
    expect(create.fired).toHaveLength(0);
    expect(add.fired).toHaveLength(0);
    expect(toastService.error).toHaveBeenCalledTimes(1);
    // Names the recipe and the limit: no refresh brings the rest in.
    expect(toastService.error).toHaveBeenCalledWith(
      `"${RECIPE_NAME}" has more than 100 ingredients, so it can't be added to a shopping list in full.`,
    );
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it('derives the planned meals and skips the one with no recipe', async () => {
    useStore.setState({ apiReachable: false });
    landPlan();
    holdRecipe(twoLines());
    const create = createMock();
    const add = addMock();
    const { result } = renderHookWithApollo(
      () => useGenerateShoppingList(PLAN_ID),
      { operationMocks: [create.mock, add.mock] },
    );

    const response = await result.current.generateShoppingList({
      checkPantry: false,
    });

    expect(response).toEqual({ shoppingListId: 'list-1', lineCount: 2 });
    // One write: the create carries the lines and names the plan.
    expect(create.fired).toHaveLength(1);
    expect(add.fired).toHaveLength(0);
    expect(create.fired[0]).toMatchObject({ input: { mealPlanId: PLAN_ID } });
    // Two ingredients at double servings; the custom meal adds nothing.
    const items = sentItems(create.fired[0]);
    expect(items.map(i => i.quantity)).toEqual([6, 2]);
    // Each line names the plan and the meal it came from.
    expect(items.map(i => i.recipeContext)).toEqual([
      {
        mealPlanId: PLAN_ID,
        mealPlanItemId: 'mpi-1',
        addedContext: AddedContext.FromMealPlan,
        recipeId: 'recipe-1',
        recipeIngredientId: 'ri-1',
      },
      {
        mealPlanId: PLAN_ID,
        mealPlanItemId: 'mpi-1',
        addedContext: AddedContext.FromMealPlan,
        recipeId: 'recipe-1',
        recipeIngredientId: 'ri-2',
      },
    ]);
  });

  it('adds nothing for a recipe the device removed, asking the feed for nothing', async () => {
    landPlan();
    // Its scope is held and its row gone: a delete of the device's own, or
    // the server's removal.
    holdScopes(SyncScopeKind.Recipe, ['recipe-1']);
    const create = createMock();
    const { result } = renderHookWithApollo(
      () => useGenerateShoppingList(PLAN_ID),
      { operationMocks: [create.mock] },
    );

    const response = await result.current.generateShoppingList({
      checkPantry: false,
    });

    expect(response).toBeNull();
    expect(catchUp).not.toHaveBeenCalled();
    expect(create.fired).toHaveLength(0);
    expect(toastService.info).toHaveBeenCalledWith(
      t('generateShoppingList.nothingToAdd'),
    );
  });

  // Straight after an import a recipe's lines are held with `item: null`; the
  // server links them on a background job, and the feed brings the links.
  it('builds from a held recipe as it stands, leaving out a line not linked yet', async () => {
    landPlan();
    holdRecipe([
      ingredient('ri-1', 'item-1', 3),
      ingredient('ri-2', 'item-2', 1, { linked: false }),
    ]);
    const { result } = renderHookWithApollo(
      () => useGenerateShoppingList(PLAN_ID),
      { operationMocks: [createMock().mock, addMock().mock] },
    );

    const response = await result.current.generateShoppingList({
      checkPantry: false,
    });

    expect(catchUp).not.toHaveBeenCalled();
    expect(response).toEqual({ shoppingListId: 'list-1', lineCount: 1 });
  });

  describe('a derive the API takes in more than one batch', () => {
    it('sends 50 of 63 lines with the create, the rest as a batch, and reports all of them', async () => {
      useStore.setState({ apiReachable: false });
      landPlan(2);
      holdRecipe(manyLines(63));
      const create = createMock();
      const add = addMock();
      const { result } = renderHookWithApollo(
        () => useGenerateShoppingList(PLAN_ID),
        { operationMocks: [create.mock, add.mock] },
      );

      const response = await result.current.generateShoppingList({
        checkPantry: false,
      });

      const sizes = [...create.fired, ...add.fired].map(
        fired => sentItems(fired).length,
      );
      expect(sizes).toEqual([50, 13]);
      expect(response).toEqual({ shoppingListId: 'list-1', lineCount: 63 });
      expect(toastService.success).toHaveBeenCalledTimes(1);
      expect(toastService.success).toHaveBeenCalledWith(
        t('generateShoppingList.createdSuccess', {
          name: t('generateShoppingList.defaultName', { name: PLAN_NAME }),
          count: 63,
          shared: '',
        }),
      );
    });

    it('takes back the rows of a refused batch and reports no success', async () => {
      useStore.setState({ apiReachable: false });
      landPlan(2);
      holdRecipe(manyLines(3));
      const refused = recordMock(AddItemToShoppingListDocument, {
        data: {
          addItemsToShoppingList: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
            message: 'guest',
          },
        },
      });
      const { result } = renderHookWithApollo(
        () => useGenerateShoppingList(PLAN_ID),
        { operationMocks: [createMock().mock, refused.mock] },
      );

      const response = await result.current.generateShoppingList({
        checkPantry: false,
        shoppingListId: 'list-1',
      });

      expect(refused.fired).toHaveLength(1);
      expect(heldLineIds('list-1', false)).toEqual([]);
      expect(response).toBeNull();
      expect(toastService.success).not.toHaveBeenCalled();
      expect(toastService.error).toHaveBeenCalled();
    });
  });

  describe('into a list the person picked', () => {
    const generateInto = async (
      options: Parameters<
        ReturnType<typeof useGenerateShoppingList>['generateShoppingList']
      >[0],
    ) => {
      useStore.setState({ apiReachable: false });
      landPlan();
      holdRecipe(twoLines());
      const create = createMock();
      const add = addMock();
      const { result } = renderHookWithApollo(
        () => useGenerateShoppingList(PLAN_ID),
        { operationMocks: [create.mock, add.mock] },
      );
      const response = await result.current.generateShoppingList(options);
      return { response, create, add };
    };

    it('adds the lines to it and names it, rather than a list it made', async () => {
      const { response, create, add } = await generateInto({
        checkPantry: false,
        shoppingListId: 'list-9',
        shoppingListName: 'Weekly shop',
      });

      expect(response).toEqual({ shoppingListId: 'list-9', lineCount: 2 });
      expect(create.fired).toHaveLength(0);
      expect(add.fired).toHaveLength(1);
      expect(toastService.success).toHaveBeenCalledTimes(1);
      expect(toastService.success).toHaveBeenCalledWith(
        t('toasts.addedItemsToList', { count: 2, listName: 'Weekly shop' }),
      );
    });

    it('says the lines went to the shopping list when its name is not held', async () => {
      await generateInto({ checkPantry: false, shoppingListId: 'list-9' });

      expect(toastService.success).toHaveBeenCalledWith(
        t('toasts.addedItems', { count: 2 }),
      );
    });
  });

  it('deducts nothing and says the pantry was not checked when none of it is held', async () => {
    useStore.setState({ apiReachable: false });
    landPlan();
    holdRecipe(twoLines());
    const create = createMock();
    const { result } = renderHookWithApollo(
      () => useGenerateShoppingList(PLAN_ID),
      { operationMocks: [create.mock, addMock().mock] },
    );
    await act(async () => {
      await result.current.generateShoppingList();
    });

    expect(sentItems(create.fired[0]).map(item => item.quantity)).toEqual([
      6, 2,
    ]);
    expect(toastService.info).toHaveBeenCalledWith(
      t('generateShoppingList.pantryNotChecked'),
    );
    expect(toastService.info).not.toHaveBeenCalledWith(
      t('generateShoppingList.pantryPartlyChecked'),
    );
  });

  // A pantry the device holds is held whole, so the check is complete offline.
  describe('with the pantry held', () => {
    afterEach(() => {
      useStore.setState({
        user: null,
        selectedPantryId: null,
        isHomeSelectionReady: false,
      });
    });

    it('deducts the stock it holds, offline', async () => {
      useStore.setState({
        apiReachable: false,
        user: {
          id: 'user-1',
          email: 'cook@example.com',
          emailVerified: true,
          onBoarded: true,
        },
        selectedPantryId: 'pantry-1',
        isHomeSelectionReady: true,
      });
      landPlan();
      holdRecipe(twoLines());
      const create = createMock();
      landPantry({ id: 'pantry-1' });
      const stack = stackRow('pantry-1', { id: 'stack-1', quantity: 2 });
      landListSeed([
        {
          ...stack,
          itemId: 'item-1',
          item: { __typename: 'Item', id: 'item-1', version: 1 },
          unit: { ...stack.unit, id: 'unit-1' },
        },
      ]);

      const { result } = renderHookWithApollo(
        () => useGenerateShoppingList(PLAN_ID),
        { operationMocks: [create.mock, addMock().mock] },
      );
      await act(async () => {
        await result.current.generateShoppingList();
      });

      expect(sentItems(create.fired[0]).map(item => item.quantity)).toEqual([
        4, 2,
      ]);
      expect(toastService.info).not.toHaveBeenCalledWith(
        t('generateShoppingList.pantryPartlyChecked'),
      );
      expect(toastService.info).not.toHaveBeenCalledWith(
        t('generateShoppingList.pantryNotChecked'),
      );
    });
  });
});
