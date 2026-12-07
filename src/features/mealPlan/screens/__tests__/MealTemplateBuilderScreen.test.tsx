import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { anAccount } from '#/test-utils/builders/account';
import { aMealTemplate, aTemplateMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { kitTestIDs } from '#components/testIDs';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useStore } from '#store';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { isRecord } from '#utils/isRecord';
import {
  CreateMealTemplateItemDocument,
  CreateMealTemplateDocument,
  DeleteMealTemplateItemDocument,
  UpdateMealTemplateDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import { AddMealSheet } from '#features/mealPlan/components/AddMealSheet';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MealTemplateBuilderScreen } from '../MealTemplateBuilderScreen';

jest.mock('#hooks/navigation/useAppNavigation');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const ME = 'user-1';

/** Week A, for three, with Lasagna for dinner on its second day. */
const weekA = (description = 'Easy week'): Seed =>
  aMealTemplate({
    id: 'tpl-1',
    name: 'Week A',
    description,
    servings: 3,
    tags: ['quick'],
    meals: [
      aTemplateMeal({
        id: 'item-1',
        dayOffset: 1,
        servings: 4,
        recipe: { id: 'recipe-1' },
        customMealName: null,
      }),
    ],
  });

/** The id the device minted for what it sent, as the server reads it. */
const mintedIdOf = ({ input }: { input?: unknown }) =>
  isRecord(input) && typeof input.id === 'string' ? input.id : '';

/** A server that makes each template it is sent. */
const creating = () =>
  new EdgeServer().answersFrom(CreateMealTemplateDocument, variables => ({
    createMealTemplate: {
      __typename: 'CreateMealTemplatePayload',
      mealTemplate: { id: mintedIdOf(variables) },
    },
  }));

interface Visit {
  /** The template being edited, as the device holds it; none opens a new one. */
  template?: Seed | null;
  /** Edits a template the device does not hold. */
  unheld?: boolean;
  cooksFor?: number | null;
  /** Whether the account's row lands only when the test says. */
  profileHeld?: boolean;
  server?: EdgeServer;
}

function openBuilder({
  template = null,
  unheld = false,
  cooksFor = 4,
  profileHeld = false,
  server = creating(),
}: Visit = {}) {
  const account = anAccount({
    id: ME,
    dietaryProfile: { id: 'profile-1', cooksFor },
  });
  const editing = template !== null || unheld;
  renderOnDevice(
    <MealTemplateBuilderScreen
      route={{ params: editing ? { templateId: 'tpl-1' } : undefined }}
    />,
    {
      seed: [
        // The recipe a saved meal names, and one the person can pick.
        aRecipe({ id: 'recipe-1', name: 'Lasagna' }),
        aRecipe({ id: 'recipe-2', name: 'Pho' }),
        ...(template ? [template] : []),
        ...(profileHeld ? [] : [account]),
      ],
      link: server.link,
    },
  );
  return {
    server,
    accountLands: () => {
      act(() => {
        seedDevice(account);
      });
    },
  };
}

const counter = (label: string) =>
  screen.getByLabelText(t('a11y.valueSuffix', { label }));

// Typed over whole, as a select-on-focus field is.
const setCounter = (label: string, value: string) => {
  fireEvent.changeText(counter(label), value);
};

/** The input of the first `document` the server received. */
const sentInput = (
  server: EdgeServer,
  document: DocumentNode,
): Record<string, unknown> => {
  const [first] = server.requestsFor(document);
  const input = first?.input;
  if (!isRecord(input)) throw new Error('nothing was sent');
  return input;
};

const save = () =>
  userEvent.setup().press(screen.getByLabelText(t('labels.save')));

beforeEach(() => {
  jest.clearAllMocks();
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

describe('a new template', () => {
  it('starts it and its meals at who the person cooks for', async () => {
    openBuilder({ cooksFor: 5 });

    expect(screen.getByText(t('labels.newTemplate'))).toBeTruthy();
    expect(counter(t('labels.defaultServings')).props.value).toBe('5');
    expect(counter(t('labels.servings')).props.value).toBe('5');
  });

  it("keeps a meal's chosen servings over a late answer", async () => {
    const { accountLands } = openBuilder({ cooksFor: 5, profileHeld: true });
    setCounter(t('labels.servings'), '3');

    accountLands();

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
    const { server } = openBuilder();
    const user = userEvent.setup();
    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'Something',
    );

    act(() => {
      screen
        .UNSAFE_getByType(AddMealSheet)
        .props.onAddRecipe('recipe-2', 'LUNCH');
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
    await save();
    await server.answered(CreateMealTemplateDocument);

    expect(sentInput(server, CreateMealTemplateDocument)).toMatchObject({
      items: [
        expect.objectContaining({
          mealType: 'LUNCH',
          meal: { recipeId: 'recipe-2' },
        }),
      ],
    });
  });

  it('is made with its meals, its tags tidied, and then left', async () => {
    const { server } = openBuilder();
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

    await save();
    await server.answered(CreateMealTemplateDocument);

    expect(sentInput(server, CreateMealTemplateDocument)).toMatchObject({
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

  it('stays open when the server refuses it', async () => {
    const { server } = openBuilder({
      server: new EdgeServer().fails(CreateMealTemplateDocument, {
        message: 'raw server English',
        extensions: { code: 'FORBIDDEN' },
      }),
    });
    await userEvent
      .setup()
      .type(screen.getByTestId(mealPlanTestIDs.templateNameInput), 'Week B');

    await save();
    await server.answered(CreateMealTemplateDocument);

    expect(mockNav.goBack).not.toHaveBeenCalled();
  });
});

describe('an edited template', () => {
  it('opens filled, its meals named by their recipes', async () => {
    openBuilder({ template: weekA() });

    expect(screen.getByText(t('labels.editTemplate'))).toBeTruthy();
    expect(screen.getByDisplayValue('Week A')).toBeTruthy();
    expect(screen.getByDisplayValue('Easy week')).toBeTruthy();
    expect(screen.getByText('Lasagna')).toBeTruthy();
    expect(
      screen.getByText(
        t('mealTemplateBuilder.itemSummary', {
          day: 2,
          meal: t(MEAL_TYPE_LABEL_KEYS.DINNER),
          servings: 4,
        }),
      ),
    ).toBeTruthy();
  });

  it('keeps what was typed when the feed brings the template again, and shows the rest as brought', async () => {
    openBuilder({ template: weekA() });
    await userEvent.setup().type(screen.getByDisplayValue('Week A'), ' plus');

    act(() => {
      seedDevice(weekA('Easy week, again'));
    });
    await act(async () => undefined);

    expect(screen.getByDisplayValue('Week A plus')).toBeTruthy();
    expect(screen.getByDisplayValue('Easy week, again')).toBeTruthy();
  });

  it('saves only what was changed, then leaves', async () => {
    const server = new EdgeServer().answers(UpdateMealTemplateDocument, {
      updateMealTemplate: {
        __typename: 'UpdateMealTemplatePayload',
        mealTemplate: { id: 'tpl-1' },
      },
    });
    openBuilder({ template: weekA(), server });
    await userEvent.setup().type(screen.getByDisplayValue('Week A'), ' plus');

    await save();
    await server.answered(UpdateMealTemplateDocument);

    expect(sentInput(server, UpdateMealTemplateDocument)).toEqual({
      id: 'tpl-1',
      version: 1,
      name: 'Week A plus',
    });
    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });

  it('shows the template as held when a save made elsewhere refuses it', async () => {
    const server = new EdgeServer().fails(UpdateMealTemplateDocument, {
      message: 'raw server English',
      extensions: { code: 'VERSION_CONFLICT' },
    });
    openBuilder({ template: weekA(), server });
    await userEvent.setup().type(screen.getByDisplayValue('Week A'), ' plus');

    await save();
    await server.answered(UpdateMealTemplateDocument);
    await act(async () => undefined);

    expect(screen.getByDisplayValue('Week A')).toBeTruthy();
    expect(alertService.alert).toHaveBeenCalledWith(
      t('errors.changedElsewhereTitle'),
      t('errors.changedElsewhereLatestShown'),
    );
    expect(mockNav.goBack).not.toHaveBeenCalled();
  });

  it('saves an edited meal in place, keeping its recipe, and clears the form', async () => {
    const server = new EdgeServer().answers(UpdateMealTemplateItemDocument, {
      updateMealTemplateItem: {
        __typename: 'UpdateMealTemplateItemPayload',
        mealTemplateItem: { id: 'item-1' },
      },
    });
    openBuilder({ template: weekA(), server });
    const user = userEvent.setup();

    await user.press(screen.getByText('Lasagna'));
    setCounter(t('labels.servings'), '6');
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    await server.answered(UpdateMealTemplateItemDocument);

    expect(sentInput(server, UpdateMealTemplateItemDocument)).toEqual({
      id: 'item-1',
      version: 1,
      servings: 6,
    });
    expect(screen.getByText(t('mealTemplateBuilder.addMeal'))).toBeTruthy();
  });

  it('adds a meal on the day typed, and removes a saved one', async () => {
    const server = new EdgeServer()
      .holds(CreateMealTemplateItemDocument)
      .holds(DeleteMealTemplateItemDocument);
    openBuilder({ template: weekA(), server });
    const user = userEvent.setup();

    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'Toast',
    );
    setCounter(t('mealTemplateBuilder.dayNumber'), '3');
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    await server.requested(CreateMealTemplateItemDocument);
    expect(sentInput(server, CreateMealTemplateItemDocument)).toMatchObject({
      templateId: 'tpl-1',
      dayOffset: 2,
      meal: { customMealName: 'Toast' },
    });

    await user.press(
      screen.getByLabelText(t('a11y.removeNamed', { name: 'Lasagna' })),
    );
    await server.requested(DeleteMealTemplateItemDocument);
    expect(sentInput(server, DeleteMealTemplateItemDocument)).toEqual({
      id: 'item-1',
    });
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
      seedDevice(weekA());
    });
    await act(async () => undefined);

    expect(screen.getByDisplayValue('Week A')).toBeTruthy();
  });
});
