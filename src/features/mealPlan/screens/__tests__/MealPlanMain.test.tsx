import React, { useEffect } from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { addDays } from 'date-fns';
import { makeCache } from '#apollo/cache';
import {
  inputOf,
  recordMock,
  renderWithApollo,
  seedFragment,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import type {
  MealPlanItemRow,
  MealPlanRow,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  landPlans,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import { feedEngine } from '#apollo/feed/feedEngine';
import { kitTestIDs } from '#components/testIDs';
import { operationLog } from '#/test-utils/operationLog';
import { useStore } from '#store';
import { t } from '#i18n';
import { toastService } from '#services/toastService';
import { toDateKey } from '#utils/dateUtils';
import { MealType, MembershipRole } from '#graphql/generated/schemaTypes';
import {
  CreateMealPlanItemDocument,
  DeleteMealPlanDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { CreateMealTemplateDocument } from '#features/mealPlan/graphql/mealTemplate.generated';
import { MealPlanSettingsSheet } from '#features/mealPlan/components/MealPlanSettingsSheet';
import { SaveAsTemplateSheet } from '#features/mealPlan/components/SaveAsTemplateSheet';
import { DayMealList } from '#features/mealPlan/components/DayMealList';
import { PlannedRecipe_RecipeFragmentDoc } from '#features/mealPlan/hooks/usePlannedRecipe.generated';
import {
  TabBarActionsProvider,
  useTabBarSetters,
  useTabBarState,
  type TabBarAddAction,
} from '#context/TabBarActionsContext';
import { AddMealSheet } from '#features/mealPlan/components/AddMealSheet';
import { MarkCookedModal } from '#features/recipes/ui/MarkCookedModal';
import { MarkRecipeAsCookedDocument } from '#features/recipes/graphql/recipe.generated';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { MealPlanMain } from '../MealPlanMain';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';

jest.mock('#hooks/navigation/useAppNavigation');
// The reviewed cook is a capability; every other flag reads as the build has it.
let mockTrackingFoundation = false;
jest.mock('#hooks/settings/useFeatureFlag', () => {
  const actual = jest.requireActual('#hooks/settings/useFeatureFlag');
  return {
    useFeatureFlag: (flag: string) =>
      flag === 'pantryTrackingFoundation'
        ? mockTrackingFoundation
        : actual.useFeatureFlag(flag),
  };
});
// Navigation is the boundary: no navigator, so the tab counts as focused.
jest.mock('@react-navigation/native', () => {
  const { useEffect: useMountEffect } = jest.requireActual('react');
  return {
    ...jest.requireActual('@react-navigation/native'),
    useFocusEffect: (effect: () => undefined | (() => void)) =>
      useMountEffect(effect, [effect]),
    useIsFocused: () => true,
  };
});

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const ME = 'user-1';
const TODAY = new Date();

/** What the shell's tab bar reads from the screen. */
const shell: { addMenu?: readonly TabBarAddAction[] } = {};
function TabBar() {
  const { setActiveTab } = useTabBarSetters();
  const { addMenu } = useTabBarState();
  useEffect(() => {
    setActiveTab('MealPlan');
  }, [setActiveTab]);
  useEffect(() => {
    shell.addMenu = addMenu;
  });
  return null;
}
const mealAction = () => shell.addMenu?.find(action => action.key === 'meal');

let log = operationLog();

const WEEK = {
  startDate: toDateKey(addDays(TODAY, -2)),
  endDate: toDateKey(addDays(TODAY, 4)),
};

/** Who holds the plan: the person's own, or a household's they only view. */
type Holder = 'own' | 'viewer';
const holderOf = (holder: Holder): Pick<MealPlanRow, 'user' | 'homeId'> =>
  holder === 'own'
    ? { user: { __typename: 'User', id: ME }, homeId: null }
    : { user: { __typename: 'User', id: 'user-2' }, homeId: 'h1' };

const planOf = (holder: Holder): MealPlanRow =>
  planRow({ id: 'plan-1', name: 'This week', ...WEEK, ...holderOf(holder) });

const LASAGNA = recipeDinner({
  id: 'mpi-1',
  mealPlanId: 'plan-1',
  date: toDateKey(TODAY),
  mealType: MealType.Dinner,
  servings: 3,
  recipe: { __typename: 'Recipe', version: 1, id: 'recipe-1' },
});

interface Visit {
  /** The plans the device holds; none means no plan yet, unread none read yet. */
  plans?: MealPlanRow[] | 'unread';
  meals?: MealPlanItemRow[];
  answers?: ReturnType<typeof recordMock>[];
}

async function openPlans({
  plans = [planOf('own')],
  meals = [LASAGNA],
  answers = [],
}: Visit = {}) {
  if (plans !== 'unread') landPlans(plans, meals);
  const cache = makeCache();
  seedFragment(cache, {
    id: 'Recipe:recipe-1',
    fragment: PlannedRecipe_RecipeFragmentDoc,
    fragmentName: 'PlannedRecipe_recipe',
    data: {
      __typename: 'Recipe',
      version: 1,
      id: 'recipe-1',
      name: 'Lasagna',
      servings: 4,
    },
  });
  renderWithApollo(
    <TabBarActionsProvider>
      <TabBar />
      <MealPlanMain />
    </TabBarActionsProvider>,
    {
      cache,
      links: [log.link],
      operationMocks: answers.map(answer => answer.mock),
    },
  );
  await act(async () => undefined);
}

holdListsInReplica();

beforeEach(() => {
  jest.clearAllMocks();
  mockTrackingFoundation = false;
  log = operationLog();
  shell.addMenu = undefined;
  useStore.setState({
    user: {
      id: ME,
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    selectedHomeId: 'h1',
    selectedMealPlanId: null,
    isOnline: true,
    apiReachable: true,
  });
  // A plan someone else holds in the home is read by a guest there.
  holdHomes([{ id: 'h1', name: 'Home', role: MembershipRole.Guest }], ME);
  mockNav.navigation.getState.mockReturnValue({
    type: 'tab',
    index: 0,
    routes: [{ name: 'MealPlan' }],
  });
});

describe('the meal plan tab', () => {
  it("shows the day's meals, and opens a recipe meal", async () => {
    await openPlans();

    await userEvent.setup().press(screen.getByText('Lasagna'));

    expect(mockNav.toRecipeDetail).toHaveBeenCalledWith({
      recipeId: 'recipe-1',
    });
  });

  it('points at starting a plan when there is none', async () => {
    await openPlans({ plans: [] });

    expect(screen.getByText(t('mealPlanEmpty.title'))).toBeTruthy();
    expect(mealAction()?.disabledReason).toBe(t('mealPlan.addNeedsPlan'));
  });

  // Plans the feed has not brought are not "no plan yet".
  it('says the plans are not on the device offline, and asks the feed again on a retry', async () => {
    useStore.setState({ apiReachable: false });
    const catchUp = jest.spyOn(feedEngine, 'catchUp');
    await openPlans({ plans: 'unread' });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    expect(mealAction()?.disabledReason).toBe(t('mealPlan.needsThePlan'));
    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));

    expect(catchUp).toHaveBeenCalled();
  });

  // The figures are the server's: offline they say so, never zeros.
  it('shows the meals offline, and says the nutrition shows once online', async () => {
    useStore.setState({ apiReachable: false });
    await openPlans();

    expect(screen.getByText('Lasagna')).toBeTruthy();
    expect(screen.getByText(t('mealPlanMain.nutritionNotHeld'))).toBeTruthy();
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

describe('its + action', () => {
  it('adds to a plan the person can edit, opening the add sheet', async () => {
    await openPlans();

    act(() => {
      mealAction()?.onPress();
    });

    expect(mealAction()?.disabledReason).toBeUndefined();
    expect(screen.UNSAFE_getByType(AddMealSheet).props.visible).toBe(true);
  });

  it('tells a viewer they cannot add', async () => {
    await openPlans({ plans: [planOf('viewer')] });

    expect(mealAction()?.disabledReason).toBe(t('mealPlan.noAddPermission'));
  });

  it('waits while the plan it would add to is loading', async () => {
    await openPlans({ plans: 'unread' });

    expect(mealAction()?.pending).toBe(true);
  });
});

describe('a meal', () => {
  it('is added on the day on screen, and the sheet closes', async () => {
    const created = recordMock(CreateMealPlanItemDocument, {
      dataFor: (variables): MockDataFor<typeof CreateMealPlanItemDocument> => ({
        createMealPlanItem: {
          __typename: 'CreateMealPlanItemPayload',
          mealPlanItem: {
            id: String(inputOf(variables).id),
            date: String(inputOf(variables).date),
          },
          mealPlan: { id: 'plan-1', ...WEEK },
        },
      }),
    });
    await openPlans({ answers: [created] });
    act(() => {
      mealAction()?.onPress();
    });

    await act(async () => {
      await screen
        .UNSAFE_getByType(AddMealSheet)
        .props.onAddRecipe('recipe-1', MealType.Lunch);
    });

    expect(inputOf(created.fired[0] ?? {})).toMatchObject({
      mealPlanId: 'plan-1',
      meal: { recipeId: 'recipe-1' },
      mealType: MealType.Lunch,
      date: toDateKey(TODAY),
    });
    expect(screen.UNSAFE_getByType(AddMealSheet).props.visible).toBe(false);
  });

  it('keeps a custom meal its name', async () => {
    const created = recordMock(CreateMealPlanItemDocument, { held: true });
    await openPlans({ answers: [created] });

    act(() => {
      void screen
        .UNSAFE_getByType(AddMealSheet)
        .props.onAddCustomMeal('Leftovers', MealType.Lunch);
    });
    await log.requested(CreateMealPlanItemDocument);

    expect(inputOf(created.fired[0] ?? {})).toMatchObject({
      meal: { customMealName: 'Leftovers' },
    });
  });

  it("that has a recipe asks how it was cooked, from the meal's servings", async () => {
    await openPlans();

    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')));

    const cook = screen.UNSAFE_getByType(MarkCookedModal);
    expect(cook.props.visible).toBe(true);
    expect(cook.props.defaultServings).toBe(3);
  });

  it('is marked cooked as the cook sheet says, deducting from the pantry', async () => {
    const updated = recordMock(UpdateMealPlanItemDocument, { held: true });
    await openPlans({ answers: [updated] });
    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')));

    act(() => {
      screen.UNSAFE_getByType(MarkCookedModal).props.onConfirm({
        servings: 3,
        deductFromPantry: true,
      });
    });
    await log.requested(UpdateMealPlanItemDocument);

    expect(inputOf(updated.fired[0] ?? {})).toMatchObject({
      id: 'mpi-1',
      isCompleted: true,
      deductFromPantry: true,
      servings: 3,
    });
  });

  // Unchecked since a cook completed it: checking it again cooks nothing more.
  it('a cook already completed is checked again with nothing cooked or deducted', async () => {
    const updated = recordMock(UpdateMealPlanItemDocument, { held: true });
    await openPlans({
      meals: [{ ...LASAGNA, cookingLogId: 'cook-earlier' }],
      answers: [updated],
    });

    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')));
    await log.requested(UpdateMealPlanItemDocument);

    expect(screen.UNSAFE_getByType(MarkCookedModal).props.visible).toBe(false);
    expect(inputOf(updated.fired[0] ?? {})).toEqual({
      id: 'mpi-1',
      version: 1,
      isCompleted: true,
      completedAt: expect.any(String),
    });
  });

  // COOK-02: the cook and the meal's completion are one write, so a lost
  // answer or another member's completion cannot deduct the meal twice.
  it('with the reviewed cook, completes the meal in the cook itself', async () => {
    mockTrackingFoundation = true;
    const cooked = recordMock(MarkRecipeAsCookedDocument, {
      held: true,
      data: {
        markRecipeAsCooked: {
          __typename: 'MarkRecipeAsCookedPayload',
          converged: false,
          skippedIngredients: [],
          mealPlanItem: {
            ...LASAGNA,
            __typename: 'MealPlanItem',
            version: 2,
            isCompleted: true,
            completedAt: '2026-03-10T18:00:00.000Z',
            cookingLogId: 'cook-1',
            usedPantryItems: [],
          },
        },
      },
    });
    const updated = recordMock(UpdateMealPlanItemDocument, { held: true });
    await openPlans({ answers: [cooked, updated] });
    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')));
    const sheet = screen.UNSAFE_getByType(MarkCookedModal);
    expect(sheet.props.visible).toBe(true);
    expect(sheet.props.defaultServings).toBe(3);

    act(() => {
      sheet.props.onConfirm({
        servings: 4,
        deductFromPantry: true,
        useGranularDeduction: false,
      });
    });
    await log.requested(MarkRecipeAsCookedDocument);
    await act(async () => undefined);

    expect(inputOf(cooked.fired[0] ?? {})).toMatchObject({
      recipeId: 'recipe-1',
      servings: 4,
      deductFromPantry: true,
      mealPlanItemId: 'mpi-1',
      mealPlanItemVersion: 1,
    });
    expect(updated.fired).toEqual([]);

    cooked.release();
    await log.landed(MarkRecipeAsCookedDocument);
    await act(async () => undefined);
    expect(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')).props
        .accessibilityLabel,
    ).toBe(t('a11y.markIncomplete'));
  });
});

describe('a plan', () => {
  it('asks the feed again on a pull', async () => {
    const catchUp = jest.spyOn(feedEngine, 'catchUp');
    await openPlans();

    act(() => {
      screen.UNSAFE_getByType(DayMealList).props.onRefresh();
    });

    expect(catchUp).toHaveBeenCalled();
  });

  it('closes the template sheet once saved as a template', async () => {
    const created = recordMock(CreateMealTemplateDocument, {
      dataFor: (variables): MockDataFor<typeof CreateMealTemplateDocument> => ({
        createMealTemplate: {
          __typename: 'CreateMealTemplatePayload',
          mealTemplate: { id: String(inputOf(variables).id) },
        },
      }),
    });
    await openPlans({ answers: [created] });
    act(() => {
      screen.UNSAFE_getByType(MealPlanSettingsSheet).props.onSaveAsTemplate();
    });
    expect(screen.UNSAFE_getByType(SaveAsTemplateSheet).props.visible).toBe(
      true,
    );

    await act(async () => {
      await screen.UNSAFE_getByType(SaveAsTemplateSheet).props.onSave({
        mealPlanId: 'plan-1',
        name: 'Our week',
      });
    });

    expect(screen.UNSAFE_getByType(SaveAsTemplateSheet).props.visible).toBe(
      false,
    );
  });

  it('says so once deleted, and leaves it unselected', async () => {
    const deleted = recordMock(DeleteMealPlanDocument, {
      data: {
        deleteMealPlan: {
          __typename: 'DeleteMealPlanPayload',
          converged: false,
          mealPlan: { id: 'plan-1' },
        },
      },
    });
    await openPlans({ answers: [deleted] });
    act(() => {
      useStore.setState({ selectedMealPlanId: 'plan-1' });
    });

    await act(async () => {
      await screen
        .UNSAFE_getByType(MealPlanSettingsSheet)
        .props.onDelete('plan-1');
    });

    expect(toastService.success).toHaveBeenCalledWith(
      t('mealPlanMain.mealPlanDeleted'),
    );
    expect(useStore.getState().selectedMealPlanId).toBeNull();
  });
});
