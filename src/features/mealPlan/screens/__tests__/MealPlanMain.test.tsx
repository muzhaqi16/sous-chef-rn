import React, { useEffect } from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { addDays } from 'date-fns';
import type { DocumentNode } from 'graphql';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  aMealPlan,
  aPlannedMeal,
  noMealPlans,
} from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { feedEngine } from '#apollo/feed/feedEngine';
import { kitTestIDs } from '#components/testIDs';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { useStore } from '#store';
import { t } from '#i18n';
import { toastService } from '#services/toastService';
import { toDateKey } from '#utils/dateUtils';
import { isRecord } from '#utils/isRecord';
import { MealType, MembershipRole } from '#graphql/generated/schemaTypes';
import {
  CreateMealPlanItemDocument,
  DeleteMealPlanDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { CreateMealTemplateDocument } from '#features/mealPlan/graphql/mealTemplate.generated';
import { MealPlanFiguresDocument } from '#features/mealPlan/hooks/useMealPlanFigures.generated';
import { MealPlanSettingsSheet } from '#features/mealPlan/components/MealPlanSettingsSheet';
import { SaveAsTemplateSheet } from '#features/mealPlan/components/SaveAsTemplateSheet';
import { DayMealList } from '#features/mealPlan/components/DayMealList';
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

const WEEK = {
  startDate: toDateKey(addDays(TODAY, -2)),
  endDate: toDateKey(addDays(TODAY, 4)),
};

/** Lasagna for dinner today, for three. */
const LASAGNA = aPlannedMeal({
  id: 'mpi-1',
  date: toDateKey(TODAY),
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
}

async function openPlans(
  server = new EdgeServer(),
  { plans = planOf('own'), seed = [] }: Visit = {},
) {
  renderOnDevice(
    <TabBarActionsProvider>
      <TabBar />
      <MealPlanMain />
    </TabBarActionsProvider>,
    {
      seed: [
        anAccount({ id: ME }),
        aRecipe({ id: 'recipe-1', name: 'Lasagna', servings: 4 }),
        ...(plans === 'unread' ? [] : [plans]),
        ...seed,
      ],
      link: server.link,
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

beforeEach(() => {
  jest.clearAllMocks();
  mockTrackingFoundation = false;
  shell.addMenu = undefined;
  useStore.setState({
    selectedMealPlanId: null,
    isOnline: true,
    apiReachable: true,
  });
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
    await openPlans(new EdgeServer(), { plans: noMealPlans });

    expect(screen.getByText(t('mealPlanEmpty.title'))).toBeTruthy();
    expect(mealAction()?.disabledReason).toBe(t('mealPlan.addNeedsPlan'));
  });

  // Plans the feed has not brought are not "no plan yet".
  it('says the plans are not on the device offline, and asks the feed again on a retry', async () => {
    useStore.setState({ apiReachable: false });
    const catchUp = jest.spyOn(feedEngine, 'catchUp');
    await openPlans(new EdgeServer(), { plans: 'unread' });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    expect(mealAction()?.disabledReason).toBe(t('mealPlan.needsThePlan'));
    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));

    expect(catchUp).toHaveBeenCalled();
  });

  // The figures are the server's: offline they say so, never zeros.
  it('shows the meals offline, and says the nutrition shows once online', async () => {
    useStore.setState({ apiReachable: false });
    const server = await openPlans(
      new EdgeServer().fails(
        MealPlanFiguresDocument,
        new Error('Network request failed'),
      ),
    );
    await server.answered(MealPlanFiguresDocument);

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
    await openPlans(new EdgeServer(), {
      plans: planOf('viewer'),
      seed: [guestInHome],
    });

    expect(mealAction()?.disabledReason).toBe(t('mealPlan.noAddPermission'));
  });

  it('waits while the plan it would add to is loading', async () => {
    await openPlans(new EdgeServer(), { plans: 'unread' });

    expect(mealAction()?.pending).toBe(true);
  });
});

describe('a meal', () => {
  it('is added on the day on screen, and the sheet closes', async () => {
    const server = await openPlans(
      new EdgeServer().answersFrom(CreateMealPlanItemDocument, variables => ({
        createMealPlanItem: {
          __typename: 'CreateMealPlanItemPayload',
          mealPlanItem: {
            id: mintedIdOf(variables),
            version: 1,
            mealPlanId: 'plan-1',
            date: toDateKey(TODAY),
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
      })),
    );
    act(() => {
      mealAction()?.onPress();
    });

    await act(async () => {
      await screen
        .UNSAFE_getByType(AddMealSheet)
        .props.onAddRecipe('recipe-1', 'LUNCH');
    });

    expect(inputsSent(server, CreateMealPlanItemDocument)).toEqual([
      expect.objectContaining({
        mealPlanId: 'plan-1',
        meal: { recipeId: 'recipe-1' },
        mealType: 'LUNCH',
        date: toDateKey(TODAY),
      }),
    ]);
    const [sent = {}] = server.requestsFor(CreateMealPlanItemDocument);
    expect(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle(mintedIdOf(sent))),
    ).toBeTruthy();
    expect(screen.UNSAFE_getByType(AddMealSheet).props.visible).toBe(false);
  });

  it('keeps a custom meal its name', async () => {
    const server = await openPlans();

    act(() => {
      void screen
        .UNSAFE_getByType(AddMealSheet)
        .props.onAddCustomMeal('Leftovers', 'LUNCH');
    });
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

    const cook = screen.UNSAFE_getByType(MarkCookedModal);
    expect(cook.props.visible).toBe(true);
    expect(cook.props.defaultServings).toBe(3);
  });

  it('is marked cooked as the cook sheet says, deducting from the pantry', async () => {
    const server = await openPlans();
    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')));

    act(() => {
      screen.UNSAFE_getByType(MarkCookedModal).props.onConfirm({
        servings: 3,
        deductFromPantry: true,
      });
    });
    await server.requested(UpdateMealPlanItemDocument);

    expect(inputsSent(server, UpdateMealPlanItemDocument)).toEqual([
      expect.objectContaining({
        id: 'mpi-1',
        isCompleted: true,
        deductFromPantry: true,
        servings: 3,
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

    expect(screen.UNSAFE_getByType(MarkCookedModal).props.visible).toBe(false);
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
  it('with the reviewed cook, completes the meal in the cook itself', async () => {
    mockTrackingFoundation = true;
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
              date: toDateKey(TODAY),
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
    );
    await userEvent
      .setup()
      .press(screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')));
    const sheet = screen.UNSAFE_getByType(MarkCookedModal);
    expect(sheet.props.visible).toBe(true);
    expect(sheet.props.defaultServings).toBe(3);

    let cooked: unknown;
    act(() => {
      cooked = sheet.props.onConfirm({
        servings: 4,
        deductFromPantry: true,
        useGranularDeduction: false,
      });
    });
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
        servings: 4,
        deductFromPantry: true,
        mealPlanItemId: 'mpi-1',
        mealPlanItemVersion: 1,
      }),
    ]);
    expect(server.requestsFor(UpdateMealPlanItemDocument)).toEqual([]);

    await server.release(MarkRecipeAsCookedDocument);
    await act(async () => {
      await cooked;
    });

    expect(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mpi-1')).props
        .accessibilityLabel,
    ).toBe(t('a11y.markIncomplete'));
    expect(toastService.success).toHaveBeenCalledWith(
      t('recipes.markedCookedNotDeducted'),
    );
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
    await openPlans(
      new EdgeServer().answers(CreateMealTemplateDocument, {
        createMealTemplate: null,
      }),
    );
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
    await openPlans(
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
