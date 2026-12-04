import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import {
  inputOf,
  recordMock,
  renderWithApollo,
  seedFragment,
  seedQuery,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { recipeRead } from '#/test-utils/fixtures/recipeFixtures';
import {
  landTemplates,
  templateDinner,
  templateRow,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { kitTestIDs } from '#components/testIDs';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useStore } from '#store';
import { t } from '#i18n';
import { MealType, TemplateCategory } from '#graphql/generated/schemaTypes';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { GetDietaryProfileDocument } from '#operations/user/user.generated';
import { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import {
  CreateMealTemplateItemDocument,
  CreateMealTemplateDocument,
  DeleteMealTemplateItemDocument,
  UpdateMealTemplateDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import { PlannedRecipe_RecipeFragmentDoc } from '#features/mealPlan/hooks/usePlannedRecipe.generated';
import { AddMealSheet } from '#features/mealPlan/components/AddMealSheet';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MealTemplateBuilderScreen } from '../MealTemplateBuilderScreen';

jest.mock('#hooks/navigation/useAppNavigation');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const ME = 'user-1';

let log = operationLog();

const TEMPLATE = templateRow({
  id: 'tpl-1',
  name: 'Week A',
  description: 'Easy week',
  category: TemplateCategory.Weekly,
  defaultServings: 3,
  tags: ['quick'],
});

const LASAGNA_ITEM = templateDinner({
  id: 'item-1',
  templateId: 'tpl-1',
  dayOffset: 1,
  servings: 4,
  recipe: { __typename: 'Recipe', version: 1, id: 'recipe-1' },
});

interface Visit {
  /** The template being edited, as the device holds it; none opens a new one. */
  template?: typeof TEMPLATE | null;
  /** Edits a template the device does not hold. */
  unheld?: boolean;
  cooksFor?: number | null;
  profileHeld?: boolean;
  answers?: ReturnType<typeof recordMock>[];
}

function openBuilder({
  template = null,
  unheld = false,
  cooksFor = 4,
  profileHeld = false,
  answers = [],
}: Visit = {}) {
  const cache = makeCache();
  // A recipe the person can pick, held as its own page left it.
  seedQuery(cache, {
    query: GetRecipeDocument,
    variables: {
      id: 'recipe-2',
      ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
    },
    data: { recipe: recipeRead({ id: 'recipe-2', name: 'Pho' }) },
  });
  // The card a planned meal's recipe shows.
  seedFragment(cache, {
    id: 'Recipe:recipe-1',
    fragment: PlannedRecipe_RecipeFragmentDoc,
    fragmentName: 'PlannedRecipe_recipe',
    data: { __typename: 'Recipe', version: 1, id: 'recipe-1', name: 'Lasagna' },
  });
  if (template) landTemplates([template], [LASAGNA_ITEM]);
  const editing = template !== null || unheld;
  const profileRead = recordMock(GetDietaryProfileDocument, {
    held: profileHeld,
    data: {
      me: {
        __typename: 'User',
        id: ME,
        dietaryProfile: {
          __typename: 'DietaryProfile',
          id: 'profile-1',
          userId: ME,
          cooksFor,
          restrictions: [],
        },
      },
    },
  });
  const view = renderWithApollo(
    <MealTemplateBuilderScreen
      route={{ params: editing ? { templateId: 'tpl-1' } : undefined }}
    />,
    {
      cache,
      links: [log.link],
      operationMocks: [...answers.map(answer => answer.mock), profileRead.mock],
    },
  );
  return { ...view, cache, profileRead };
}

const counter = (label: string) =>
  screen.getByLabelText(t('a11y.valueSuffix', { label }));

// Typed over whole, as a select-on-focus field is.
const setCounter = (label: string, value: string) => {
  fireEvent.changeText(counter(label), value);
};

const sent = (write: ReturnType<typeof recordMock>) => {
  const [first] = write.fired;
  if (!first) throw new Error('nothing was sent');
  return inputOf(first);
};

beforeEach(() => {
  jest.clearAllMocks();
  openReplicaForSeeds();
  log = operationLog();
  useStore.setState({
    user: {
      id: ME,
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    isOnline: true,
    apiReachable: true,
  });
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('a new template', () => {
  it('starts it and its meals at who the person cooks for', async () => {
    openBuilder({ cooksFor: 5 });
    await log.landed(GetDietaryProfileDocument);

    expect(screen.getByText(t('labels.newTemplate'))).toBeTruthy();
    expect(counter(t('labels.defaultServings')).props.value).toBe('5');
    expect(counter(t('labels.servings')).props.value).toBe('5');
  });

  it("keeps a meal's chosen servings over a late answer", async () => {
    const { profileRead } = openBuilder({ cooksFor: 5, profileHeld: true });
    setCounter(t('labels.servings'), '3');

    profileRead.release();
    await log.landed(GetDietaryProfileDocument);

    expect(counter(t('labels.servings')).props.value).toBe('3');
  });

  it('holds its meals as drafts: added, edited in place, and removed', async () => {
    openBuilder();
    const user = userEvent.setup();
    expect(screen.getByText(t('mealTemplateBuilder.noMeals'))).toBeTruthy();

    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'Toast',
    );
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    await user.press(screen.getByText('Toast'));
    await user.clear(screen.getByTestId(mealPlanTestIDs.templateItemNameInput));
    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'French toast',
    );
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );

    expect(screen.queryByText('Toast')).not.toBeOnTheScreen();
    expect(screen.getByText('French toast')).toBeTruthy();

    await user.press(
      screen.getByLabelText(t('a11y.removeNamed', { name: 'French toast' })),
    );
    expect(screen.getByText(t('mealTemplateBuilder.noMeals'))).toBeTruthy();
  });

  it('names a picked recipe and takes its meal type, keeping no typed name', async () => {
    const created = recordMock(CreateMealTemplateDocument, { held: true });
    openBuilder({ answers: [created] });
    const user = userEvent.setup();
    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'Something',
    );

    act(() => {
      screen
        .UNSAFE_getByType(AddMealSheet)
        .props.onAddRecipe('recipe-2', MealType.Lunch);
    });
    expect(
      screen.getByTestId(mealPlanTestIDs.templateItemRecipe),
    ).toHaveTextContent('Pho');
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateNameInput),
      'Week B',
    );
    await user.press(screen.getByLabelText(t('labels.save')));
    await log.requested(CreateMealTemplateDocument);

    expect(sent(created)).toMatchObject({
      items: [
        expect.objectContaining({
          mealType: MealType.Lunch,
          meal: { recipeId: 'recipe-2' },
        }),
      ],
    });
  });

  it('is made with its meals, its tags tidied, and then left', async () => {
    const created = recordMock(CreateMealTemplateDocument, {
      dataFor: (variables): MockDataFor<typeof CreateMealTemplateDocument> => ({
        createMealTemplate: {
          __typename: 'CreateMealTemplatePayload',
          mealTemplate: { id: String(inputOf(variables).id) },
        },
      }),
    });
    openBuilder({ answers: [created] });
    const user = userEvent.setup();
    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'Toast',
    );
    setCounter(t('mealTemplateBuilder.dayNumber'), '3');
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateNameInput),
      'Week B',
    );
    await user.type(
      screen.getByPlaceholderText(t('labels.commaSeparated')),
      ' quick , easy ,',
    );

    await user.press(screen.getByLabelText(t('labels.save')));
    await log.landed(CreateMealTemplateDocument);
    await act(async () => undefined);

    expect(sent(created)).toMatchObject({
      name: 'Week B',
      tags: ['quick', 'easy'],
      items: [
        expect.objectContaining({
          dayOffset: 2,
          meal: { customMealName: 'Toast' },
        }),
      ],
    });
    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });
});

describe('an edited template', () => {
  it('opens filled, its meals named by their recipes', async () => {
    openBuilder({ template: TEMPLATE });
    await act(async () => undefined);

    expect(screen.getByText(t('labels.editTemplate'))).toBeTruthy();
    expect(screen.getByDisplayValue('Week A')).toBeTruthy();
    expect(screen.getByDisplayValue('Easy week')).toBeTruthy();
    expect(screen.getByText('Lasagna')).toBeTruthy();
    expect(
      screen.getByText(
        t('mealTemplateBuilder.itemSummary', {
          day: 2,
          meal: t(MEAL_TYPE_LABEL_KEYS[MealType.Dinner]),
          servings: 4,
        }),
      ),
    ).toBeTruthy();
  });

  it('keeps what was typed when the feed brings the template again', async () => {
    openBuilder({ template: TEMPLATE });
    await act(async () => undefined);
    const user = userEvent.setup();
    await user.type(screen.getByDisplayValue('Week A'), ' plus');

    act(() => {
      landListRows([
        {
          table: 'meal_template',
          row: { ...TEMPLATE, description: 'Easy week, again', version: 2 },
        },
      ]);
    });
    await act(async () => undefined);

    expect(screen.getByDisplayValue('Week A plus')).toBeTruthy();
  });

  it('saves an edited meal in place, keeping its recipe, and clears the form', async () => {
    const updated = recordMock(UpdateMealTemplateItemDocument, {
      data: {
        updateMealTemplateItem: {
          __typename: 'UpdateMealTemplateItemPayload',
          mealTemplateItem: { id: 'item-1' },
        },
      },
    });
    openBuilder({ template: TEMPLATE, answers: [updated] });
    await act(async () => undefined);
    const user = userEvent.setup();

    await user.press(screen.getByText('Lasagna'));
    setCounter(t('labels.servings'), '6');
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    await log.landed(UpdateMealTemplateItemDocument);
    await act(async () => undefined);

    expect(sent(updated)).toMatchObject({ id: 'item-1', servings: 6 });
    expect(sent(updated)).not.toHaveProperty('meal');
    expect(screen.getByText(t('mealTemplateBuilder.addMeal'))).toBeTruthy();
  });

  it('adds a meal on the day typed, and removes a saved one', async () => {
    const added = recordMock(CreateMealTemplateItemDocument, { held: true });
    const removed = recordMock(DeleteMealTemplateItemDocument, { held: true });
    openBuilder({ template: TEMPLATE, answers: [added, removed] });
    await act(async () => undefined);
    const user = userEvent.setup();

    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'Toast',
    );
    setCounter(t('mealTemplateBuilder.dayNumber'), '3');
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    await log.requested(CreateMealTemplateItemDocument);
    expect(sent(added)).toMatchObject({ templateId: 'tpl-1', dayOffset: 2 });

    await user.press(
      screen.getByLabelText(t('a11y.removeNamed', { name: 'Lasagna' })),
    );
    await log.requested(DeleteMealTemplateItemDocument);
    expect(sent(removed)).toMatchObject({ id: 'item-1' });
  });

  it('is saved, then left', async () => {
    const updated = recordMock(UpdateMealTemplateDocument, {
      data: {
        updateMealTemplate: {
          __typename: 'UpdateMealTemplatePayload',
          mealTemplate: { id: 'tpl-1' },
        },
      },
    });
    openBuilder({ template: TEMPLATE, answers: [updated] });
    await act(async () => undefined);

    await userEvent.setup().press(screen.getByLabelText(t('labels.save')));
    await log.landed(UpdateMealTemplateDocument);
    await act(async () => undefined);

    expect(sent(updated)).toMatchObject({ id: 'tpl-1', name: 'Week A' });
    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });

  // A blank form here would save over the template it could not read.
  it('says offline in place of a blank form, and fills once the feed brings it', async () => {
    useStore.setState({ apiReachable: false });
    const catchUp = jest.spyOn(feedEngine, 'catchUp');
    openBuilder({ unheld: true });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    expect(catchUp).toHaveBeenCalled();

    act(() => {
      useStore.setState({ apiReachable: true });
      landTemplates([TEMPLATE], [LASAGNA_ITEM]);
    });
    await act(async () => undefined);

    expect(screen.getByDisplayValue('Week A')).toBeTruthy();
  });
});
