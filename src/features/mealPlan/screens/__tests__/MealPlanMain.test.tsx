import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { addDays } from 'date-fns';
import type { DocumentNode } from 'graphql';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aHome } from '#/test-utils/builders/home';
import {
  aMealPlan,
  aMealTemplate,
  aPlannedMeal,
  aPlanNotRead,
  noMealPlans,
} from '#/test-utils/builders/mealPlan';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { aRecipe, theSaves } from '#/test-utils/builders/recipe';
import { theKitchenUnits } from '#/test-utils/builders/reference';
import {
  apiBecameReachable,
  EdgeServer,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { pressAdd, renderTabOnDevice } from '#/test-utils/builders/homeTabs';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { laysOut } from '#/test-utils/builders/layout';
import { noShoppingLists } from '#/test-utils/builders/shoppingList';
import { reachRead, reachReads } from '#/test-utils/builders/feed';
import { kitTestIDs } from '#components/testIDs';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import type { StockCheckAnswer } from '#entities/pantryItem/domain/stockCheck';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { fromDateKey, toDateKey } from '#domain/dateKey';
import { weekOf } from '#domain/week';
import { clockAt } from '#/test-utils/clockAt';
import { counted } from '#/test-utils/countedEvents';
import { windowIs } from '#/test-utils/deviceWindow';
import { formatWeekdayMonthDay } from '#utils/formatters/date';
import { isRecord } from '#utils/isRecord';
import { MealType, MembershipRole } from '#graphql/generated/schemaTypes';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
  DeleteMealPlanDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { CreateMealTemplateDocument } from '#features/mealPlan/graphql/mealTemplate.generated';
import { PlanPantryMatchesDocument } from '#features/mealPlan/offline/planPantryMatches.generated';
import { MealPlanFiguresDocument } from '#features/mealPlan/hooks/useMealPlanFigures.generated';
import {
  AddItemToShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  CreateShoppingListDocument,
  BulkUpdateShoppingListItemNotesDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  RecordPantryStockCheckDocument,
  StockCheckOfStacksDocument,
} from '#features/pantry/hooks/useStockCheck.generated';
import { MarkRecipeAsCookedDocument } from '#features/recipes/graphql/recipe.generated';
import { mealPlanDetailScreens } from '#features/mealPlan/screens/registration';
import { UpdateDietaryProfileDocument } from '#operations/user/user.generated';
import { navigationRef } from '#services/NavigationService';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('mealPlan');
const tPantry = translateIn('pantry');
const tProfile = translateIn('profile');
const tRecipes = translateIn('recipes');

const ME = 'user-1';
const TODAY = new Date();
/** The first day of today's week, which the strip opens on. */
const THIS_MONDAY = weekOf(toDateKey(TODAY)).startsOn;

const WEEK = {
  startsOn: toDateKey(addDays(TODAY, -2)),
  endsOn: toDateKey(addDays(TODAY, 4)),
};

/** Lasagna for dinner today, for three. */
const LASAGNA = aPlannedMeal({
  id: 'mpi-1',
  plannedOn: toDateKey(TODAY),
  mealType: 'DINNER',
  servings: 3,
  recipe: { id: 'recipe-1' },
  customMealName: null,
});

/** Who holds the plan: the person's own, or a household's they only view. */
type Holder = 'own' | 'viewer';
const planOf = (
  holder: Holder,
  meals: readonly PlannedMeal[] = [LASAGNA],
): Seed =>
  aMealPlan({
    id: 'plan-1',
    name: 'This week',
    ...WEEK,
    ...(holder === 'viewer' ? { ownerId: 'user-2', homeId: 'h1' } : {}),
    meals,
  });

/** The person a guest in `h1`, where a plan someone else holds is only read. */
const guestInHome = aHome({ id: 'h1', role: MembershipRole.Guest });

interface Visit {
  /** The plans the device holds, or none read yet. */
  plans?: Seed | 'unread';
  /** What else the device holds. */
  seed?: readonly Seed[];
  /** Whether the build ships the cook sheet. */
  cookSheet?: boolean;
  /** Whether the build ships the week planner; left out, as builds do by default. */
  weekPlanner?: boolean;
  /** The change feed runs, reading what the account reaches. */
  feed?: boolean;
  /** What the device shows is asked again once the API can be reached. */
  resync?: boolean;
}

async function openPlans(
  server = new EdgeServer(),
  {
    plans = planOf('own'),
    seed = [],
    cookSheet = false,
    weekPlanner,
    feed = false,
    resync = false,
  }: Visit = {},
) {
  renderTabOnDevice(
    'MealPlan',
    { name: 'MealPlanMain' },
    {
      screens: {
        RecipeDetail: standIn,
        WeekPlanner: standIn,
        DietaryProfile: standIn,
        CreateMealPlan: mealPlanDetailScreens.CreateMealPlan,
      },
      seed: [
        anAccount({ id: ME }),
        aRecipe({ id: 'recipe-1', name: 'Lasagna', servings: 4 }),
        ...(plans === 'unread' ? [] : [plans]),
        ...seed,
      ],
      link: server.link,
      buildFlags: {
        pantryTrackingFoundation: cookSheet,
        ...(weekPlanner === undefined ? {} : { weekPlanner }),
      },
      feed,
      resync,
    },
  );
  await act(async () => undefined);
  return server;
}

/** The inputs of every request for `document` the server received, oldest first. */
const inputsSent = (server: EdgeServer, document: DocumentNode) =>
  server
    .requestsFor(document)
    .map(({ input }) => (isRecord(input) ? input : {}));

/** The id the device minted for what it sent, as the server reads it. */
const mintedIdOf = ({ input }: { input?: unknown }) =>
  isRecord(input) && typeof input.id === 'string' ? input.id : '';

/** A server that makes each plan it is sent, for the person who sent it. */
const creatingPlans = () =>
  new EdgeServer().answersFrom(CreateMealPlanDocument, variables => ({
    createMealPlan: {
      __typename: 'CreateMealPlanPayload',
      mealPlan: {
        ...(isRecord(variables.input) ? variables.input : {}),
        user: { id: ME },
        createdBy: { id: ME },
      },
    },
  }));

/** The add-meal sheet's search field, shown while the sheet is open. */
const addMealSearch = () =>
  screen.queryByPlaceholderText(t('addMealSheet.searchPlaceholder'));

/** The cook sheet's confirm, shown while the sheet is open. */
const cookConfirm = () => screen.queryByTestId(recipesTestIDs.cookConfirm);

/** The cook sheet's servings field, which opens on the meal's three. */
const cookServings = () => screen.getByTestId(recipesTestIDs.cookServings);

/** Opens the plan's settings from its header. */
const openSettings = () =>
  userEvent
    .setup()
    .press(screen.getByLabelText(t('mealPlanMain.planSettingsLabel')));

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    selectedMealPlanId: null,
    mealPlanPickedOn: null,
    pendingTabAdd: null,
    isOnline: true,
    apiReachable: true,
  });
});

describe('the meal plan tab', () => {
  it("shows the day's meals, and opens a recipe meal", async () => {
    await openPlans();

    await userEvent.setup().press(screen.getByText('Lasagna'));

    expect(
      screen.getByText(standInText('RecipeDetail', { recipeId: 'recipe-1' })),
    ).toBeVisible();
  });

  it('opens a plan it is asked for by name on today, over the plan and day on screen', async () => {
    await openPlans(undefined, {
      seed: [
        aMealPlan({
          id: 'plan-2',
          name: 'Kids’ meals',
          ...WEEK,
          meals: [
            aPlannedMeal({
              id: 'mpi-kids',
              plannedOn: toDateKey(TODAY),
              customMealName: 'Pancakes',
            }),
          ],
        }),
      ],
    });
    const today = mealPlanTestIDs.weekStripDay(toDateKey(TODAY));
    const otherDay = toDateKey(
      addDays(TODAY, THIS_MONDAY === toDateKey(TODAY) ? 1 : -1),
    );
    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.weekStripDay(otherDay)));
    expect(screen.getByTestId(today)).not.toBeSelected();

    act(() => {
      navigationRef.navigate('Home', {
        screen: 'MealPlan',
        params: { screen: 'MealPlanMain', params: { planId: 'plan-2' } },
      });
    });

    expect(screen.getByText('Pancakes')).toBeVisible();
    expect(screen.queryByText('Lasagna')).not.toBeOnTheScreen();
    expect(screen.getByTestId(today)).toBeSelected();
  });

  it('makes a shopping list from the plan, and opens it', async () => {
    const server = new EdgeServer().answersFrom(
      CreateShoppingListDocument,
      variables => ({
        createShoppingList: {
          __typename: 'CreateShoppingListPayload',
          shoppingList: { id: mintedIdOf(variables), name: 'Lasagna shop' },
        },
      }),
    );
    await openPlans(server, {
      seed: [
        aRecipe({
          id: 'recipe-1',
          name: 'Lasagna',
          servings: 3,
          lines: [
            {
              id: 'ri-1',
              name: 'Passata',
              quantity: 0.4,
              unit: 'can',
              item: { id: 'item-passata' },
            },
          ],
        }),
      ],
    });
    const user = userEvent.setup();

    await user.press(
      screen.getByLabelText(t('mealPlanMain.generateShoppingListLabel')),
    );
    await user.press(
      screen.getByRole('button', { name: t('generateShoppingList.generate') }),
    );

    expect(await screen.findByText('Lasagna shop')).toBeVisible();
    expect(toastService.success).toHaveBeenCalledWith(
      t('generateShoppingList.toBuy', { count: 1 }),
      expect.anything(),
    );
  });

  it('ends the list it makes with the food left off, which can be added after all', async () => {
    useStore.setState({ isOnline: false, apiReachable: false });
    // The offline queue takes each write and answers nothing.
    const server = new EdgeServer()
      .answers(CreateShoppingListDocument, { createShoppingList: null })
      .answers(AddItemToShoppingListDocument, { addItemsToShoppingList: null })
      .fails(AddItemToShoppingListDocument, aRefusal('FORBIDDEN'), {
        times: 1,
      });
    await openPlans(server, {
      seed: [
        theKitchenUnits(),
        noShoppingLists,
        aRecipe({
          id: 'recipe-1',
          name: 'Lasagna',
          servings: 3,
          lines: [
            {
              id: 'ri-1',
              name: 'Rice',
              quantity: 300,
              unit: 'g',
              item: { id: 'item-rice' },
            },
            {
              id: 'ri-2',
              name: 'Stock',
              quantity: 1,
              unit: 'L',
              item: { id: 'item-stock' },
            },
          ],
        }),
        aHome({ id: 'h1', pantries: ['pantry-1'] }),
        aPantry({
          id: 'pantry-1',
          selected: true,
          items: [
            aPantryItem({
              id: 'stack-rice',
              item: { id: 'item-rice' },
              quantity: 1,
              unit: { symbol: 'kg', type: 'WEIGHT' },
            }),
          ],
        }),
      ],
    });
    const user = userEvent.setup();
    await user.press(
      screen.getByLabelText(t('mealPlanMain.generateShoppingListLabel')),
    );
    await user.press(
      screen.getByRole('button', { name: t('generateShoppingList.generate') }),
    );

    const openAtHome = async () =>
      user.press(
        await screen.findByRole('button', {
          name: /1 at home when checked, Rice/,
        }),
      );
    const addRice = () =>
      user.press(
        screen.getByRole('button', {
          name: t('labels.addNamed', { name: 'Rice' }),
        }),
      );
    await openAtHome();
    expect(screen.getByText('Had 1 kg, need 300 g')).toBeVisible();

    // Refused, it is among the food at home again.
    await addRice();
    expect(toastService.error).toHaveBeenCalled();
    await openAtHome();

    await addRice();
    expect(inputsSent(server, AddItemToShoppingListDocument).at(-1)).toEqual(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            item: { itemId: 'item-rice' },
            quantity: { value: 300, unit: { id: 'unit-g' } },
          }),
        ],
      }),
    );
    expect(screen.queryByText('Had 1 kg, need 300 g')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /at home when checked/ }),
    ).toBeNull();
    // Made offline: the check was partial, with no food left off to open.
    expect(
      screen.getByText(t('generateShoppingList.pantryPartlyChecked')),
    ).toBeVisible();
  });

  describe('made with food the server doubts', () => {
    /** An ingredient of the planned meal, and the doubted stack of it at home. */
    interface Ingredient {
      name: string;
      needs: [quantity: number, unit: string];
      /** What the server says the stack holds in the unit needed. */
      atHome?: { quantity: number; unit: string; held: number };
    }
    const RICE: Ingredient = {
      name: 'Rice',
      needs: [300, 'g'],
      atHome: { quantity: 1, unit: 'kg', held: 1000 },
    };
    const FLOUR: Ingredient = {
      name: 'Flour',
      needs: [200, 'g'],
      atHome: { quantity: 1, unit: 'kg', held: 1000 },
    };
    const stackOf = ({ name }: Ingredient) => `stack-${name}`;
    /** The pantry holding what `ingredients` have at home, less any used up. */
    const pantryWith = (
      ingredients: readonly Ingredient[],
      usedUp?: Ingredient,
    ) =>
      aPantry({
        id: 'pantry-1',
        selected: true,
        items: ingredients.flatMap(ingredient => {
          const { name, atHome } = ingredient;
          if (!atHome) return [];
          const { quantity, unit } = atHome;
          return [
            aPantryItem({
              id: stackOf(ingredient),
              name,
              item: { id: `item-${name}` },
              quantity: ingredient === usedUp ? 0 : quantity,
              unit: { symbol: unit, type: unit === 'pc' ? 'COUNT' : 'WEIGHT' },
            }),
          ];
        }),
      });
    const DOUBTED = {
      level: 'LOW' as const,
      reasons: ['NOT_CONFIRMED_RECENTLY' as const],
      lastConfirmedAt: null,
    };

    /** The list made from a plan that needs `ingredients`, on its screen. */
    const makeList = async (ingredients: readonly Ingredient[]) => {
      const server = new EdgeServer()
        // The queue takes each write to the list, whose own rows stand.
        .answers(CreateShoppingListDocument, { createShoppingList: null })
        .answers(BulkUpdateShoppingListItemNotesDocument, {
          bulkUpdateShoppingListItemNotes: null,
        })
        .answers(BulkRemoveItemsFromShoppingListDocument, {
          bulkRemoveItemsFromShoppingList: null,
        })
        .answers(PlanPantryMatchesDocument, {
          recipePantryMatches: [
            {
              ingredientMatches: ingredients.map(ingredient => ({
                ingredient: { id: `ri-${ingredient.name}` },
                stock: ingredient.atHome
                  ? {
                      stacks: [
                        {
                          heldQuantity: {
                            value: ingredient.atHome.held,
                            unitId: `unit-${ingredient.needs[1]}`,
                          },
                          pantryItem: {
                            id: stackOf(ingredient),
                            stockConfidence: DOUBTED,
                          },
                        },
                      ],
                    }
                  : { stacks: [] },
              })),
            },
          ],
        })
        .answersFrom(StockCheckOfStacksDocument, ({ ids }) => ({
          pantryItemsByIds: [ids].flat().map(id => ({
            id,
            version: 1,
            stockConfidence: DOUBTED,
          })),
        }));
      await openPlans(server, {
        cookSheet: true,
        seed: [
          theKitchenUnits(),
          noShoppingLists,
          aRecipe({
            id: 'recipe-1',
            name: 'Lasagna',
            servings: 3,
            lines: ingredients.map(({ name, needs: [quantity, unit] }) => ({
              id: `ri-${name}`,
              name,
              quantity,
              unit,
              item: { id: `item-${name}` },
            })),
          }),
          aHome({ id: 'h1', pantries: ['pantry-1'] }),
          pantryWith(ingredients),
        ],
      });
      const user = userEvent.setup();
      await user.press(
        screen.getByLabelText(t('mealPlanMain.generateShoppingListLabel')),
      );
      await user.press(
        screen.getByRole('button', {
          name: t('generateShoppingList.generate'),
        }),
      );
      return { server, user };
    };

    const offerOf = (count: number) =>
      tPantry('pantryScreen.stockCheckEntry', { count });

    it('offers to check it, and takes off what is at home after all', async () => {
      const LENTILS: Ingredient = {
        name: 'Lentils',
        needs: [400, 'g'],
        atHome: { quantity: 500, unit: 'g', held: 500 },
      };
      const BREAD: Ingredient = {
        name: 'Bread',
        needs: [300, 'g'],
        atHome: { quantity: 1, unit: 'pc', held: 510 },
      };
      const OATS: Ingredient = {
        name: 'Oats',
        needs: [300, 'g'],
        atHome: { quantity: 2, unit: 'kg', held: 2000 },
      };
      const SUGAR: Ingredient = {
        name: 'Sugar',
        needs: [300, 'g'],
        atHome: { quantity: 3, unit: 'kg', held: 3000 },
      };
      const firstRound = [RICE, LENTILS, FLOUR, BREAD, OATS];
      const { server, user } = await makeList([...firstRound, SUGAR]);
      const left = { value: 100, unitId: 'unit-g' };
      const none = { value: 0, unitId: 'unit-pc' };
      server.answers(RecordPantryStockCheckDocument, {
        recordPantryStockCheck: {
          __typename: 'RecordPantryStockCheckPayload',
          pantry: { id: 'pantry-1', homeId: 'h1', stockToConfirm: [] },
          results: [
            {
              pantryItemId: stackOf(LENTILS),
              didSucceed: true,
              failure: null,
              pantryItem: {
                id: stackOf(LENTILS),
                itemName: 'Lentils',
                quantity: { value: 100 },
                heldQuantity: left,
                amountLeft: { ...left, metric: left, imperial: left },
                trackingUnit: { id: 'unit-g' },
                packageSize: null,
                remaining: null,
                expiresOn: null,
                version: 2,
              },
            },
            {
              pantryItemId: stackOf(BREAD),
              didSucceed: true,
              failure: null,
              pantryItem: {
                id: stackOf(BREAD),
                itemName: 'Bread',
                quantity: { value: 0 },
                heldQuantity: none,
                amountLeft: { ...none, metric: none, imperial: none },
                trackingUnit: { id: 'unit-pc' },
                packageSize: null,
                remaining: null,
                expiresOn: null,
                version: 2,
              },
            },
            {
              pantryItemId: stackOf(FLOUR),
              didSucceed: false,
              failure: { code: 'VERSION_CONFLICT', issues: [] },
              pantryItem: null,
            },
          ],
        },
      });
      const answer = (ingredient: Ingredient, picked: StockCheckAnswer) =>
        user.press(
          screen.getByTestId(
            pantryTestIDs.stockCheckAnswer(stackOf(ingredient), picked),
          ),
        );

      expect(await screen.findByText(offerOf(6))).toBeVisible();
      expect(
        screen.getByText('May have 1 pc (about 510 g), enough if still there'),
      ).toBeVisible();
      act(() => {
        useStore.setState({ apiReachable: false });
      });
      expect(screen.queryByText(offerOf(6))).toBeNull();
      act(() => {
        useStore.setState({ apiReachable: true });
      });

      await user.press(screen.getByText(offerOf(6)));
      expect(server.requestsFor(StockCheckOfStacksDocument)).toEqual([
        expect.objectContaining({ ids: firstRound.map(stackOf) }),
      ]);
      await answer(RICE, 'STILL_HAVE');
      await answer(LENTILS, 'STILL_HAVE');
      await answer(LENTILS, 'SOME_LEFT');
      fireEvent.changeText(
        within(
          screen.getByTestId(pantryTestIDs.stockCheckRow(stackOf(LENTILS))),
        ).getByTestId(pantryTestIDs.countAmount),
        '100',
      );
      await answer(FLOUR, 'USED_UP');
      await answer(BREAD, 'USED_UP');
      await user.press(screen.getByTestId(pantryTestIDs.stockCheckSave));
      await server.answered(RecordPantryStockCheckDocument);

      expect(toastService.success).toHaveBeenLastCalledWith(
        t('generateShoppingList.cameOff', { count: 1 }),
      );
      expect(screen.getByText('Have 100 g of the 400 g needed')).toBeVisible();
      expect(screen.getByText('None left at home')).toBeVisible();
      expect(
        server.requestsFor(BulkUpdateShoppingListItemNotesDocument),
      ).toMatchObject([
        {
          input: {
            lineNotes: [
              { notes: 'Have 100 g of the 400 g needed' },
              { notes: 'None left at home' },
            ],
          },
        },
      ]);
      expect(
        screen.getByText('May have 1 kg, enough if still there'),
      ).toBeVisible();
      expect(screen.getByText(offerOf(3))).toBeVisible();
      await user.press(
        screen.getByRole('button', { name: /1 at home when checked, Rice/ }),
      );
      expect(
        screen.getByText('Had 1 kg, need 300 g · Confirmed'),
      ).toBeVisible();
    });

    it('offers to share the list once the check is put away', async () => {
      const others = ['Milk', 'Eggs', 'Bread', 'Oats'].map(
        (name): Ingredient => ({ name, needs: [1, 'pc'] }),
      );
      await makeList([RICE, FLOUR, ...others]);
      expect(await screen.findByText(offerOf(2))).toBeVisible();
      act(() => seedDevice(pantryWith([RICE, FLOUR], FLOUR)));
      expect(screen.getByText(offerOf(1))).toBeVisible();
      expect(screen.queryByTestId(shoppingListTestIDs.shareOffer)).toBeNull();

      fireEvent.press(screen.getByTestId(pantryTestIDs.stockCheckNotNow));

      expect(
        await screen.findByTestId(shoppingListTestIDs.shareOffer),
      ).toBeOnTheScreen();
      expect(screen.queryByText(offerOf(1))).toBeNull();

      // Food it did not ask about is still to check.
      act(() => seedDevice(pantryWith([RICE, FLOUR])));
      expect(screen.getByText(offerOf(1))).toBeVisible();
    });
  });

  describe('with no plan', () => {
    const NAME = 'Week one';
    const createScreen = () =>
      screen.queryByTestId(mealPlanTestIDs.createScreen);
    const typeName = (user: ReturnType<typeof userEvent.setup>) =>
      user.type(screen.getByTestId(mealPlanTestIDs.createNameInput), NAME);

    it('starts one from the +, saying why, then asks for the meal once', async () => {
      const server = await openPlans(creatingPlans(), { plans: noMealPlans });
      const user = userEvent.setup();

      await pressAdd();
      expect(screen.getByText(t('mealPlan.addNeedsPlan'))).toBeVisible();
      await typeName(user);
      await user.press(screen.getByLabelText(t('labels.save')));
      await server.answered(CreateMealPlanDocument);
      await act(async () => undefined);

      expect(createScreen()).toBeNull();
      expect(screen.getByText(NAME)).toBeVisible();
      expect(addMealSearch()).toBeVisible();
      expect(useStore.getState().pendingTabAdd).toBeNull();
    });

    it('asks for the meal after a plan made from a template too', async () => {
      await openPlans(creatingPlans(), {
        plans: noMealPlans,
        seed: [aMealTemplate({ id: 'template-1' })],
      });
      const user = userEvent.setup();

      await pressAdd();
      const form = within(screen.getByTestId(mealPlanTestIDs.createScreen));
      await user.press(form.getByText(t('mealPlan.orCreateFromTemplate')));
      await user.press(screen.getByText('Weeknights'));
      await user.press(
        screen.getByTestId(mealPlanTestIDs.templatePreviewConfirmButton),
      );
      await act(async () => undefined);

      expect(createScreen()).toBeNull();
      expect(addMealSearch()).toBeVisible();
    });

    it('starts one for an add Today handed over, and drops the add when closed', async () => {
      useStore
        .getState()
        .setPendingTabAdd({ tab: 'MealPlan', actionKey: 'meal' });
      await openPlans(new EdgeServer(), { plans: noMealPlans });
      expect(screen.getByText(t('mealPlan.addNeedsPlan'))).toBeVisible();

      act(() => navigationRef.goBack());
      await act(async () => undefined);

      expect(screen.getByText(t('mealPlanEmpty.title'))).toBeVisible();
      expect(createScreen()).toBeNull();
      expect(useStore.getState().pendingTabAdd).toBeNull();
    });

    it('asks for no meal after a plan created for its own sake', async () => {
      const server = await openPlans(creatingPlans(), { plans: noMealPlans });
      const user = userEvent.setup();

      await user.press(screen.getByText(t('mealPlanEmpty.createFirst')));
      expect(screen.queryByText(t('mealPlan.addNeedsPlan'))).toBeNull();
      await typeName(user);
      await user.press(screen.getByLabelText(t('labels.save')));
      await server.answered(CreateMealPlanDocument);
      await act(async () => undefined);

      expect(screen.getByText(NAME)).toBeVisible();
      expect(addMealSearch()).toBeNull();
    });
  });

  // Plans the feed has not brought are not "no plan yet".
  it('says the plans are not on the device offline', async () => {
    useStore.setState({ apiReachable: false });
    await openPlans(new EdgeServer(), { plans: 'unread' });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeVisible();
    await pressAdd();
    expect(toastService.info).toHaveBeenCalledWith(t('mealPlan.needsThePlan'));
    expect(screen.queryByTestId(mealPlanTestIDs.createScreen)).toBeNull();
  });

  it.each([
    ['are still being read', true, 'dataState.loading'],
    ['are not on the device offline', false, 'dataState.partialTitle'],
  ] as const)(
    "shows today's plan while the others %s, and its picker says so",
    async (_, apiReachable, said) => {
      useStore.setState({ apiReachable });
      await openPlans(new EdgeServer(), { seed: [aPlanNotRead] });

      expect(screen.getByText('Lasagna')).toBeVisible();
      await userEvent.setup().press(screen.getByText('This week'));
      expect(await screen.findByText(t(said))).toBeVisible();
    },
  );

  it('leaves the nutrition out without an account', async () => {
    await openPlans(new EdgeServer());
    act(() => seedDevice(aDeviceProfile({ id: ME })));

    expect(screen.getByText('Lasagna')).toBeTruthy();
    expect(screen.queryByText(t('mealPlanMain.nutritionNotHeld'))).toBeNull();
  });

  it("sums one serving of each of the picked day's meals, and says when some are unknown", async () => {
    const serving = (id: string, calories: number | null) => ({
      node: {
        id,
        usedPantryItems: [],
        nutrition: {
          calories,
          proteinGrams: null,
          carbsGrams: null,
          fatGrams: null,
        },
      },
    });
    const mealOn = (id: string, day: Date) =>
      aPlannedMeal({ id, plannedOn: toDateKey(day), customMealName: id });
    const server = await openPlans(
      new EdgeServer().answers(MealPlanFiguresDocument, {
        mealPlan: {
          id: 'plan-1',
          mealPlanItemsConnection: {
            edges: [
              serving('mpi-1', 500),
              serving('soup', 120),
              serving('salad', null),
              serving('other-day', 900),
            ],
          },
        },
      }),
      {
        plans: planOf('own', [
          LASAGNA,
          mealOn('soup', TODAY),
          mealOn('salad', TODAY),
          mealOn('other-day', addDays(TODAY, 1)),
        ]),
      },
    );
    await server.answered(MealPlanFiguresDocument);

    // Lasagna is planned for three; the day still counts one serving of it.
    await userEvent
      .setup()
      .press(
        screen.getByText(t('nutritionSummary.kcalPerServing', { count: 620 })),
      );

    expect(
      screen.getByText(
        t('nutritionSummary.dayCoverage', { known: 2, total: 3 }),
      ),
    ).toBeTruthy();
  });

  describe('the goals the plan tracks', () => {
    /** Lasagna tonight, 500 kcal a serving, on a plan tracking this profile. */
    const openTracking = async (dietaryProfileId: string) => {
      const server = await openPlans(
        new EdgeServer().answers(MealPlanFiguresDocument, {
          mealPlan: {
            id: 'plan-1',
            mealPlanItemsConnection: {
              edges: [
                {
                  node: {
                    id: 'mpi-1',
                    usedPantryItems: [],
                    nutrition: {
                      calories: 500,
                      proteinGrams: 30,
                      carbsGrams: 40,
                      fatGrams: 12,
                    },
                  },
                },
              ],
            },
          },
        }),
        {
          plans: aMealPlan({
            id: 'plan-1',
            ...WEEK,
            dietaryProfileId,
            meals: [LASAGNA],
          }),
          seed: [anAccount({ id: ME, dietaryProfile: { id: 'dp-1' } })],
        },
      );
      await server.answered(MealPlanFiguresDocument);
      await userEvent
        .setup()
        .press(screen.getByText(t('nutritionSummary.title')));
      return server;
    };
    const setCalories = async (calories: string) => {
      const user = userEvent.setup();
      await user.press(screen.getByText(t('nutritionGoal.setGoals')));
      await user.type(
        screen.getByPlaceholderText(
          tProfile('macroTargets.caloriesPlaceholder'),
        ),
        calories,
      );
      await user.press(
        screen.getByRole('button', { name: tProfile('labels.save') }),
      );
    };

    it('are set over the plan, which then shows what its dinners give of them', async () => {
      const server = await openTracking('dp-1');
      expect(screen.getByText(t('nutritionGoal.noneSet'))).toBeTruthy();

      await setCalories('2000');
      await server.receives(UpdateDietaryProfileDocument);

      expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
        { input: { calorieTarget: 2000 } },
      ]);
      expect(
        screen.queryByPlaceholderText(
          tProfile('macroTargets.caloriesPlaceholder'),
        ),
      ).toBeNull();
      expect(screen.getByText(t('nutritionGoal.planned.DINNER'))).toBeTruthy();
      expect(screen.getByText('500 / 2000')).toBeTruthy();
      expect(screen.queryByText(t('nutritionGoal.overallScore'))).toBeNull();
      expect(screen.queryByText(t('nutritionGoal.statusUnder'))).toBeNull();
    });

    it("say so when the picked day's meals pass one by themselves", async () => {
      await openTracking('dp-1');

      await setCalories('400');

      expect(
        await screen.findByText(
          t('nutritionSummary.dayOver', { nutrients: t('labels.calories') }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(t('nutritionGoal.statusOver'))).toBeTruthy();
    });

    it("stay out of the plan when they are someone else's", async () => {
      await openTracking('dp-2');

      expect(screen.getByText(t('nutritionSummary.planTotals'))).toBeTruthy();
      expect(screen.queryByText(t('nutritionSummary.goalProgress'))).toBeNull();
    });
  });

  // The figures are the server's: offline they say so, never zeros.
  it('shows the meals offline, and the nutrition once online', async () => {
    useStore.setState({ apiReachable: false });
    const server = await openPlans(
      new EdgeServer()
        .fails(MealPlanFiguresDocument, new Error('Network request failed'), {
          times: 1,
        })
        .answers(MealPlanFiguresDocument, {
          mealPlan: {
            id: 'plan-1',
            mealPlanItemsConnection: {
              edges: [
                {
                  node: {
                    id: 'mpi-1',
                    usedPantryItems: [],
                    nutrition: {
                      calories: 500,
                      proteinGrams: 30,
                      carbsGrams: 40,
                      fatGrams: 12,
                    },
                  },
                },
              ],
            },
          },
        }),
      { resync: true },
    );
    await server.answered(MealPlanFiguresDocument);

    expect(screen.getByText('Lasagna')).toBeTruthy();
    expect(screen.getByText(t('mealPlanMain.nutritionNotHeld'))).toBeTruthy();

    await apiBecameReachable();
    await server.answered(MealPlanFiguresDocument, 2);
    expect(
      screen.getByText(t('nutritionSummary.kcalPerServing', { count: 500 })),
    ).toBeTruthy();
  });

  it('opens a month from the calendar toggle', async () => {
    await openPlans();

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('calendarToggle.expandToMonth')));

    expect(
      screen.getByLabelText(t('calendarToggle.collapseToWeek')),
    ).toBeTruthy();
  });
});

describe('the calendar and the meals', () => {
  it('scroll as one on a phone on its side, keeping the day picked', async () => {
    await openPlans();
    const dayId = mealPlanTestIDs.weekStripDay(toDateKey(TODAY));
    const inTheList = () =>
      within(screen.getByTestId(mealPlanTestIDs.dayMealList)).queryByTestId(
        dayId,
      );
    expect(inTheList()).toBeNull();

    windowIs({ width: 915, height: 411 });
    expect(inTheList()).toBeSelected();
    expect(screen.getByText('Lasagna')).toBeVisible();

    windowIs({ width: 411, height: 915 });
    expect(inTheList()).toBeNull();
    expect(screen.getByTestId(dayId)).toBeSelected();
  });
});

describe('a day on a tablet', () => {
  const TABLET = { width: 834, height: 1194 };
  const TOMORROW = toDateKey(addDays(TODAY, 1));
  const LASAGNA_SERVING = '500 kcal · Protein 30 g · Carbs 40 g · Fat 12 g';
  const servingOnItsRow = () =>
    screen.queryByRole('button', { name: new RegExp(LASAGNA_SERVING) });
  /** Shown only while the day's nutrition is open. */
  const dayNutrition = () => screen.queryByText(t('nutritionSummary.dayBasis'));

  /** Lasagna today and nothing tomorrow, with the server's figures. */
  const openWithFigures = async () => {
    const server = await openPlans(
      new EdgeServer().answers(MealPlanFiguresDocument, {
        mealPlan: {
          id: 'plan-1',
          mealPlanItemsConnection: {
            edges: [
              {
                node: {
                  id: 'mpi-1',
                  usedPantryItems: [],
                  nutrition: {
                    calories: 500,
                    proteinGrams: 30,
                    carbsGrams: 40,
                    fatGrams: 12,
                  },
                },
              },
            ],
          },
        },
      }),
    );
    await server.answered(MealPlanFiguresDocument);
  };

  it("has the day's nutrition open beside its meals, an empty day keeping a place for each", async () => {
    windowIs(TABLET);
    await openWithFigures();
    const user = userEvent.setup();

    expect(dayNutrition()).toBeVisible();
    expect(servingOnItsRow()).toBeVisible();

    await user.press(
      screen.getByTestId(mealPlanTestIDs.weekStripDay(TOMORROW)),
    );
    expect(screen.getByText(t('emptyDay.title'))).toBeVisible();
    expect(dayNutrition()).not.toBeOnTheScreen();
    expect(screen.getByText(t('nutritionSummary.dailyAverages'))).toBeVisible();

    await user.press(
      screen.getByRole('button', {
        name: t('labels.addNamed', { name: t('labels.lunch') }),
      }),
    );
    expect(
      screen.getByText(
        t('addMealSheet.addToDay', {
          day: formatWeekdayMonthDay(addDays(TODAY, 1)),
        }),
      ),
    ).toBeVisible();
  });

  it('folds it to one line over the meals when its heading is pressed, and keeps it so', async () => {
    windowIs(TABLET);
    await openWithFigures();
    const user = userEvent.setup();
    const pressHeading = () =>
      user.press(screen.getByText(t('nutritionSummary.title')));

    await pressHeading();
    expect(dayNutrition()).not.toBeOnTheScreen();
    expect(
      screen.getByText(t('nutritionSummary.kcalPerServing', { count: 500 })),
    ).toBeVisible();
    expect(servingOnItsRow()).toBeVisible();

    screen.unmount();
    await openWithFigures();
    expect(dayNutrition()).not.toBeOnTheScreen();

    await pressHeading();
    expect(dayNutrition()).toBeVisible();
  });

  it('stands beside the meals while its figures are on their way, and folds', async () => {
    windowIs(TABLET);
    const server = await openPlans(
      new EdgeServer().holds(MealPlanFiguresDocument),
    );
    await server.receives(MealPlanFiguresDocument);
    expect(screen.getByLabelText(t('labels.loading'))).toBeVisible();

    await userEvent
      .setup()
      .press(screen.getByText(t('nutritionSummary.title')));
    expect(screen.queryByLabelText(t('labels.loading'))).toBeNull();
    expect(screen.getByText(t('labels.loading'))).toBeVisible();
  });

  it('says why it has no figures, folded or beside the meals', async () => {
    windowIs(TABLET);
    const server = await openPlans(
      new EdgeServer().fails(
        MealPlanFiguresDocument,
        aRefusal('INTERNAL_SERVER_ERROR'),
      ),
    );
    await server.answered(MealPlanFiguresDocument);
    const user = userEvent.setup();
    const heading = (expanded: boolean) =>
      screen.getByRole('button', {
        name: new RegExp(t('nutritionSummary.title')),
        expanded,
      });
    expect(screen.getByText(t('dataState.errorTitle'))).toBeVisible();

    await user.press(heading(true));
    expect(screen.getByText(t('dataState.errorTitle'))).toBeVisible();

    await user.press(heading(false));
    expect(heading(true)).toBeVisible();
  });

  it.each([
    ['half a tablet on its side', { width: 597, height: 834 }],
    ['a phone on its side', { width: 915, height: 411 }],
    ['text too large for two columns', { ...TABLET, fontScale: 1.4 }],
  ])('folds it over the meals, as on a phone: %s', async (_where, window) => {
    laysOut();
    windowIs(TABLET);
    await openWithFigures();

    windowIs(window);
    expect(dayNutrition()).not.toBeOnTheScreen();
    expect(servingOnItsRow()).not.toBeOnTheScreen();
    expect(screen.getByText('Lasagna')).toBeVisible();

    await userEvent
      .setup()
      .press(screen.getByText(t('nutritionSummary.title')));
    expect(dayNutrition()).toBeVisible();
  });
});

describe('planning the dinners', () => {
  const offer = () => screen.queryByTestId(mealPlanTestIDs.planDinners);
  const LUNCH = aPlannedMeal({
    id: 'mpi-lunch',
    plannedOn: toDateKey(TODAY),
    mealType: 'LUNCH',
  });
  const LAST_NIGHT = aPlannedMeal({
    id: 'mpi-past',
    plannedOn: toDateKey(addDays(TODAY, -1)),
    mealType: 'DINNER',
  });

  it('leads the empty tab, beside starting a plan by hand or from a template', async () => {
    await openPlans(undefined, { plans: noMealPlans });

    expect(screen.getByText(t('mealPlanEmpty.createFirst'))).toBeOnTheScreen();
    expect(
      screen.getByText(t('mealPlanEmpty.createFromTemplate')),
    ).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByText(t('weekPlanner.title')));

    expect(
      screen.getByText(standInText('WeekPlanner', { weekOf: THIS_MONDAY })),
    ).toBeVisible();
  });

  it('is offered over a plan with no dinner ahead', async () => {
    await openPlans(undefined, {
      plans: planOf('own', [LUNCH, LAST_NIGHT]),
    });

    await userEvent.setup().press(screen.getByText(t('weekPlanner.title')));

    expect(
      screen.getByText(standInText('WeekPlanner', { weekOf: THIS_MONDAY })),
    ).toBeVisible();
  });

  describe('on a Thursday, with a plan over two weeks', () => {
    /** Thursday 17 December 2026, in a week from Monday the 14th. */
    const THURSDAY = '2026-12-17';
    const twoWeeks = (holder: Holder = 'own') =>
      aMealPlan({
        id: 'plan-1',
        startsOn: '2026-12-14',
        endsOn: '2026-12-27',
        ...(holder === 'viewer' ? { ownerId: 'user-2', homeId: 'h1' } : {}),
        meals: [
          aPlannedMeal({
            id: 'mpi-fri',
            plannedOn: '2026-12-18',
            mealType: 'DINNER',
          }),
        ],
      });

    beforeEach(() => {
      const noon = fromDateKey(THURSDAY);
      noon.setHours(12);
      clockAt(noon);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('follows the week in view, offered for a later one with no dinner', async () => {
      await openPlans(undefined, { plans: twoWeeks() });
      const user = userEvent.setup();
      expect(offer()).not.toBeOnTheScreen();

      await user.press(screen.getByLabelText(t('a11y.nextWeek')));
      await user.press(screen.getByText(t('weekPlanner.title')));

      expect(
        screen.getByText(standInText('WeekPlanner', { weekOf: '2026-12-21' })),
      ).toBeVisible();
    });

    it("is in the plan's menu, for the week in view, with dinners planned or not", async () => {
      await openPlans(undefined, { plans: twoWeeks() });

      await openSettings();
      await userEvent.setup().press(screen.getByText(t('weekPlanner.title')));

      expect(
        screen.getByText(standInText('WeekPlanner', { weekOf: '2026-12-14' })),
      ).toBeVisible();
    });

    it.each([
      [
        'to a person who may only read the plan',
        { plans: twoWeeks('viewer'), seed: [guestInHome] },
      ],
      [
        'in a build without the planner',
        { plans: twoWeeks(), weekPlanner: false },
      ],
    ])("is not in the plan's menu %s", async (_, visit) => {
      await openPlans(undefined, visit);

      await openSettings();

      expect(
        screen.queryByText(t('weekPlanner.menuDescription')),
      ).not.toBeOnTheScreen();
    });
  });

  it.each([
    ['with a dinner ahead', { plans: planOf('own') }],
    [
      'to a person who may only read the plan',
      {
        plans: planOf('viewer', [LUNCH]),
        seed: [guestInHome],
      },
    ],
    [
      'in a build without the planner',
      { plans: planOf('own', [LUNCH]), weekPlanner: false },
    ],
  ])('is not offered %s', async (_, visit) => {
    await openPlans(undefined, visit);

    expect(offer()).not.toBeOnTheScreen();
  });
});

describe('its + action', () => {
  it('adds to a plan the person can edit, opening the add sheet', async () => {
    await openPlans();

    await pressAdd();

    expect(addMealSearch()).toBeVisible();
  });

  it('tells a viewer they cannot add', async () => {
    await openPlans(new EdgeServer(), {
      plans: planOf('viewer'),
      seed: [guestInHome],
    });

    await pressAdd();

    expect(toastService.info).toHaveBeenCalledWith(
      t('mealPlan.noAddPermission'),
    );
  });

  it('says it is loading the plan it would add to', async () => {
    await openPlans(new EdgeServer(), { plans: 'unread' });

    await pressAdd();

    expect(toastService.info).toHaveBeenCalledWith(t('labels.loading'));
  });
});

describe('a meal', () => {
  it('is added on the day on screen, its sheet closing at once and free to open for the next', async () => {
    const server = await openPlans(
      new EdgeServer()
        .answersFrom(CreateMealPlanItemDocument, variables => ({
          createMealPlanItem: {
            __typename: 'CreateMealPlanItemPayload',
            mealPlanItem: {
              id: mintedIdOf(variables),
              version: 1,
              mealPlanId: 'plan-1',
              plannedOn: toDateKey(TODAY),
              mealType: MealType.Lunch,
              servings: 4,
              recipe: { id: 'recipe-1', version: 1 },
              customMealName: null,
              notes: null,
              calories: null,
              isCompleted: false,
              completedAt: null,
              cookingLogId: null,
              usedPantryItems: [],
            },
            mealPlan: null,
          },
        }))
        .holds(CreateMealPlanItemDocument),
      { seed: [theSaves({ recipeId: 'recipe-1', card: { name: 'Lasagna' } })] },
    );
    const user = userEvent.setup();
    await pressAdd();
    expect(
      screen.getByText(
        t('addMealSheet.addToDay', { day: formatWeekdayMonthDay(TODAY) }),
      ),
    ).toBeVisible();

    await user.press(screen.getByRole('button', { name: t('labels.lunch') }));
    await user.press(
      screen.getByRole('button', {
        name: t('a11y.quickAdd', { name: 'Lasagna' }),
      }),
    );
    expect(addMealSearch()).not.toBeOnTheScreen();
    await pressAdd();
    await server.release(CreateMealPlanItemDocument);
    await server.answered(CreateMealPlanItemDocument);
    await act(async () => undefined);
    expect(addMealSearch()).toBeOnTheScreen();

    expect(inputsSent(server, CreateMealPlanItemDocument)).toEqual([
      expect.objectContaining({
        mealPlanId: 'plan-1',
        meal: { recipeId: 'recipe-1' },
        mealType: 'LUNCH',
        plannedOn: toDateKey(TODAY),
      }),
    ]);
    const [sent = {}] = server.requestsFor(CreateMealPlanItemDocument);
    expect(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle(mintedIdOf(sent))),
    ).toBeTruthy();
  });

  it('keeps a custom meal its name', async () => {
    const server = await openPlans();
    const user = userEvent.setup();
    await pressAdd();

    // Search shows the field's text at once; typing alone waits out a pause.
    await user.type(addMealSearch()!, 'Leftovers', { submitEditing: true });
    await user.press(
      screen.getByText(t('addMealSheet.addCustom', { query: 'Leftovers' })),
    );
    await server.requested(CreateMealPlanItemDocument);

    expect(inputsSent(server, CreateMealPlanItemDocument)).toEqual([
      expect.objectContaining({ meal: { customMealName: 'Leftovers' } }),
    ]);
  });

  it("that has a recipe asks how it was cooked, from the meal's servings", async () => {
    await openPlans();

    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')));

    expect(cookConfirm()).toBeVisible();
    expect(cookServings()).toHaveDisplayValue('3');
  });

  it('is marked cooked as the cook sheet says, deducting from the pantry', async () => {
    const server = await openPlans(
      new EdgeServer().answers(UpdateMealPlanItemDocument, {
        updateMealPlanItem: {
          __typename: 'UpdateMealPlanItemPayload',
          mealPlanItem: {
            id: 'mpi-1',
            mealPlanId: 'plan-1',
            isCompleted: true,
          },
          mealPlan: null,
        },
      }),
    );
    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')));

    await userEvent.setup().press(cookConfirm()!);
    await server.answered(UpdateMealPlanItemDocument);

    expect(inputsSent(server, UpdateMealPlanItemDocument)).toEqual([
      expect.objectContaining({
        id: 'mpi-1',
        isCompleted: true,
        shouldDeductFromPantry: true,
        servings: 3,
      }),
    ]);
    expect(counted('recipe_consumption_confirmed')).toEqual([
      expect.objectContaining({
        recipe_id: 'recipe-1',
        started_from: 'plan',
        state: 'recorded',
      }),
    ]);
  });

  // Unchecked since a cook completed it: checking it again cooks nothing more.
  it('a cook already completed is checked again with nothing cooked or deducted', async () => {
    const server = await openPlans(new EdgeServer(), {
      plans: planOf('own', [{ ...LASAGNA, cookingLogId: 'cook-earlier' }]),
    });

    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')));
    await server.requested(UpdateMealPlanItemDocument);

    expect(cookConfirm()).not.toBeOnTheScreen();
    expect(inputsSent(server, UpdateMealPlanItemDocument)).toEqual([
      {
        id: 'mpi-1',
        version: 1,
        isCompleted: true,
        completedAt: expect.any(String),
      },
    ]);
  });

  // COOK-02: the cook and the meal's completion are one write, so a lost
  // answer or another member's completion cannot deduct the meal twice.
  it('with the cook sheet, completes the meal in the cook itself', async () => {
    const server = await openPlans(
      new EdgeServer()
        .holds(MarkRecipeAsCookedDocument)
        .answers(MarkRecipeAsCookedDocument, {
          markRecipeAsCooked: {
            __typename: 'MarkRecipeAsCookedPayload',
            converged: false,
            skippedIngredients: [],
            cookingLog: { pantryItemsUsedConnection: { edges: [] } },
            mealPlanItem: {
              __typename: 'MealPlanItem',
              id: 'mpi-1',
              version: 2,
              mealPlanId: 'plan-1',
              plannedOn: toDateKey(TODAY),
              mealType: MealType.Dinner,
              servings: 3,
              recipe: { id: 'recipe-1', version: 1 },
              customMealName: null,
              notes: null,
              calories: null,
              isCompleted: true,
              completedAt: '2026-03-10T18:00:00.000Z',
              cookingLogId: 'cook-1',
              usedPantryItems: [],
            },
          },
        }),
      { cookSheet: true },
    );
    const user = userEvent.setup();
    await user.press(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')),
    );
    expect(cookServings()).toHaveDisplayValue('3');

    await user.clear(cookServings());
    await user.type(cookServings(), '4');
    await user.press(cookConfirm()!);
    await server.receives(MarkRecipeAsCookedDocument);

    // In flight, the meal already shows done, and nothing says it was cooked.
    expect(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')).props
        .accessibilityLabel,
    ).toBe(t('a11y.markIncomplete'));
    expect(toastService.success).not.toHaveBeenCalled();
    expect(inputsSent(server, MarkRecipeAsCookedDocument)).toEqual([
      expect.objectContaining({
        recipeId: 'recipe-1',
        servingsCooked: 4,
        shouldDeductFromPantry: true,
        mealPlanItemId: 'mpi-1',
        mealPlanItemVersion: 1,
      }),
    ]);
    expect(server.requestsFor(UpdateMealPlanItemDocument)).toEqual([]);

    await server.release(MarkRecipeAsCookedDocument);
    await server.answered(MarkRecipeAsCookedDocument);

    expect(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')).props
        .accessibilityLabel,
    ).toBe(t('a11y.markIncomplete'));
    expect(toastService.success).toHaveBeenCalledWith(
      tRecipes('recipes.markedCookedNotDeducted'),
      undefined,
    );
  });
});

describe('a planned meal, without an account', () => {
  it('is cooked from what the phone holds, in two taps', async () => {
    const server = new EdgeServer();
    renderTabOnDevice(
      'MealPlan',
      { name: 'MealPlanMain' },
      {
        seed: [
          aDeviceProfile(),
          theKitchenUnits(),
          aHome({ id: 'home-1', pantries: ['pantry-1'] }),
          aRecipe({
            id: 'recipe-1',
            name: 'Lasagna',
            servings: 6,
            lines: [{ id: 'ing-1', name: 'rice', quantity: 600, unit: 'g' }],
          }),
          aPantry({
            id: 'pantry-1',
            homeId: 'home-1',
            selected: true,
            items: [
              aPantryItem({
                id: 'pi-rice',
                name: 'Rice',
                quantity: 1,
                unit: { symbol: 'kg' },
              }),
            ],
          }),
          planOf('own'),
        ],
        link: server.link,
        realLinks: true,
        buildFlags: { pantryTrackingFoundation: false },
      },
    );
    await act(async () => undefined);
    const user = userEvent.setup();

    await user.press(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')),
    );
    await user.press(cookConfirm()!);

    expect(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')).props
        .accessibilityLabel,
    ).toBe(t('a11y.markIncomplete'));
    expect(toastService.success).toHaveBeenCalledWith(
      tRecipes('recipes.deductedFromPantry', { count: 1 }),
      undefined,
    );
    expect(server.requestsFor(MarkRecipeAsCookedDocument)).toEqual([]);

    await user.press(screen.getByTestId(kitTestIDs.tab('Pantry')));
    expect(screen.getByText('0.7 kg')).toBeVisible();
  });
});

describe('a plan', () => {
  it('asks the feed again on a pull', async () => {
    const server = await openPlans(new EdgeServer(), { feed: true });
    await reachRead(server);

    await pullToRefresh(screen.getByTestId(mealPlanTestIDs.dayMealList));

    await reachRead(server, 2);
    expect(reachReads(server)).toHaveLength(2);
  });

  it('closes the template sheet once saved as a template', async () => {
    const server = await openPlans(
      new EdgeServer().answers(CreateMealTemplateDocument, {
        createMealTemplate: null,
      }),
    );
    const user = userEvent.setup();
    await openSettings();
    await user.press(screen.getByText(t('labels.saveAsTemplate')));
    const name = screen.getByPlaceholderText(
      t('saveAsTemplate.templateNamePlaceholder'),
    );
    expect(name).toBeVisible();

    await user.clear(name);
    await user.type(name, 'Our week');
    const description = screen.getByPlaceholderText(
      t('saveAsTemplate.descriptionPlaceholder'),
    );
    const saveTemplate = () =>
      user.press(screen.getByRole('button', { name: t('labels.save') }));
    fireEvent.changeText(description, 'd'.repeat(2001));
    await saveTemplate();
    expect(
      screen.getByText(t('errors.textTooLong', { max: 2000 })),
    ).toBeVisible();
    fireEvent.changeText(description, '');
    await saveTemplate();
    await server.answered(CreateMealTemplateDocument);

    expect(inputsSent(server, CreateMealTemplateDocument)).toEqual([
      expect.objectContaining({ name: 'Our week' }),
    ]);
    expect(
      screen.queryByPlaceholderText(
        t('saveAsTemplate.templateNamePlaceholder'),
      ),
    ).not.toBeOnTheScreen();
  });

  it('says so once deleted, and leaves it unselected', async () => {
    const server = await openPlans(
      new EdgeServer().answers(DeleteMealPlanDocument, {
        deleteMealPlan: {
          __typename: 'DeleteMealPlanPayload',
          converged: false,
          mealPlan: { id: 'plan-1' },
        },
      }),
    );
    act(() => {
      useStore.setState({ selectedMealPlanId: 'plan-1' });
    });
    await openSettings();
    await userEvent
      .setup()
      .press(screen.getByText(t('mealPlanSettings.deletePlanLabel')));

    const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
    await act(async () => {
      buttons?.find(button => button.style === 'destructive')?.onPress?.();
    });
    await server.answered(DeleteMealPlanDocument);

    expect(toastService.success).toHaveBeenCalledWith(
      t('mealPlanMain.mealPlanDeleted'),
    );
    expect(useStore.getState().selectedMealPlanId).toBeNull();
  });
});
