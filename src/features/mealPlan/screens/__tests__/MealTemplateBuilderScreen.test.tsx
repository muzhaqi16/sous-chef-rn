import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aMealTemplate, aTemplateMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe, theSaves } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { tapUndo } from '#/test-utils/undo';
import { kitTestIDs } from '#components/testIDs';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { isRecord } from '#utils/isRecord';
import {
  CreateMealTemplateItemDocument,
  CreateMealTemplateDocument,
  DeleteMealTemplateItemDocument,
  UpdateMealTemplateDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MealTemplateBuilderScreen } from '../MealTemplateBuilderScreen';

const t = translateIn('mealPlan');

/** The tabs the builder was opened from, beneath it. */
const tabs = () =>
  screen.getByText(standInText('Home'), { includeHiddenElements: true });

const ME = 'user-1';

/** Week A, for three: Lasagna for four on its second day, soup stating none on its fourth. */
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
      aTemplateMeal({
        id: 'item-2',
        dayOffset: 3,
        mealType: 'LUNCH',
        servings: null,
        customMealName: 'Soup',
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
        // The recipe a saved meal names, and one the person saved to pick.
        aRecipe({ id: 'recipe-1', name: 'Lasagna' }),
        aRecipe({ id: 'recipe-2', name: 'Pho' }),
        theSaves({ recipeId: 'recipe-2', card: { name: 'Pho' } }),
        ...(template ? [template] : []),
        ...(profileHeld ? [] : [account]),
      ],
      link: server.link,
      from: { name: 'Home' },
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

const counter = (label: string) => screen.getByLabelText(label);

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

/** Each sheet renders inline in Jest, with its own close; the screen's comes first. */
const close = () =>
  userEvent
    .setup()
    .press(screen.getAllByTestId(kitTestIDs.headerCloseButton)[0]!);

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: ME,
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    isOnline: true,
    apiReachable: true,
  });
});

describe('a new template', () => {
  it('starts it and its meals at who the person cooks for', async () => {
    openBuilder({ cooksFor: 5 });

    expect(
      screen.getByPlaceholderText(t('mealTemplateBuilder.namePlaceholder')),
    ).toHaveDisplayValue('');
    expect(counter(t('labels.defaultServings')).props.value).toBe('5');
    expect(counter(t('labels.servings')).props.value).toBe('5');
  });

  it("keeps a meal's chosen servings over a late answer", async () => {
    const { accountLands } = openBuilder({ cooksFor: 5, profileHeld: true });
    setCounter(t('labels.servings'), '3');

    accountLands();

    expect(counter(t('labels.servings')).props.value).toBe('3');
  });

  it('holds its meals as drafts: added, edited in place, removed, and put back', async () => {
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

    await tapUndo();
    expect(screen.getByText('French toast')).toBeTruthy();
  });

  it('holds one meal per day and meal type, offering the next free day after each', async () => {
    openBuilder();
    const user = userEvent.setup();
    const dayField = () => counter(t('mealTemplateBuilder.dayNumber'));
    const addMeal = async (name: string) => {
      await user.type(
        screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
        name,
      );
      await user.press(
        screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
      );
    };
    await addMeal('Toast');
    expect(dayField().props.value).toBe('2');
    // The next meal is a new one: nothing is said of it before its own Add.
    const nameField = screen.getByTestId(mealPlanTestIDs.templateItemNameInput);
    await user.type(nameField, 'P');
    await user.clear(nameField);
    expect(
      screen.queryByText(t('mealTemplateBuilder.itemNameRequiredMessage')),
    ).toBeNull();

    setCounter(t('mealTemplateBuilder.dayNumber'), '1');
    await addMeal('Porridge');
    expect(screen.queryByText('Porridge')).toBeNull();
    expect(
      screen.getByText(t('mealTemplateBuilder.slotTaken')),
    ).toBeOnTheScreen();

    setCounter(t('mealTemplateBuilder.dayNumber'), '2');
    expect(screen.queryByText(t('mealTemplateBuilder.slotTaken'))).toBeNull();
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    expect(screen.getByText('Porridge')).toBeOnTheScreen();
  });

  it('names a picked recipe and takes its meal type, keeping no typed name', async () => {
    const { server } = openBuilder();
    const user = userEvent.setup();
    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'Something',
    );

    await user.press(screen.getByText(t('mealTemplateBuilder.chooseRecipe')));
    await user.press(screen.getByRole('button', { name: t('labels.lunch') }));
    await user.press(
      screen.getByRole('button', { name: t('a11y.quickAdd', { name: 'Pho' }) }),
    );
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

  it('asks before leaving its meals unsaved, and is made with them, its tags tidied, then left', async () => {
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
    await close();
    expect(alertService.alert).toHaveBeenCalledWith(
      t('confirmations.discardChangesTitle'),
      t('confirmations.discardChanges'),
      expect.anything(),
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
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(tabs()).toBeVisible();
  });

  it('says which meal it was made without, and why, then is left', async () => {
    const server = new EdgeServer().answersFrom(
      CreateMealTemplateDocument,
      variables => ({
        createMealTemplate: {
          __typename: 'CreateMealTemplatePayload',
          mealTemplate: { id: mintedIdOf(variables) },
          unsavedMeals: (isRecord(variables.input)
            ? [variables.input.items].flat()
            : []
          ).map(input => ({
            mealTemplateItemId: mintedIdOf({ input }),
            failure: { code: 'NOT_FOUND', issues: [] },
          })),
        },
      }),
    );
    openBuilder({ server });
    const user = userEvent.setup();
    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'Toast',
    );
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateNameInput),
      'Week B',
    );

    await save();
    await server.answered(CreateMealTemplateDocument);

    expect(toastService.info).toHaveBeenCalledWith(
      t('leftOutMeals.recipeGone', { count: 1, names: 'Toast' }),
    );
    expect(tabs()).toBeVisible();
  });

  it('stays open when the server refuses it', async () => {
    const { server } = openBuilder({
      server: new EdgeServer().fails(
        CreateMealTemplateDocument,
        aRefusal('FORBIDDEN'),
      ),
    });
    await userEvent
      .setup()
      .type(screen.getByTestId(mealPlanTestIDs.templateNameInput), 'Week B');

    await save();
    await server.answered(CreateMealTemplateDocument);

    expect(tabs()).not.toBeVisible();
  });
});

describe('an edited template', () => {
  it('opens filled, its meals named by their recipes', async () => {
    openBuilder({ template: weekA() });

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
    // A meal stating none is for the template's own.
    expect(
      screen.getByText(
        t('mealTemplateBuilder.itemSummary', {
          day: 4,
          meal: t(MEAL_TYPE_LABEL_KEYS.LUNCH),
          servings: 3,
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
    const description = screen.getByPlaceholderText(
      t('mealTemplateBuilder.descriptionPlaceholder'),
    );
    fireEvent.changeText(description, 'd'.repeat(2001));

    await save();
    expect(
      screen.getByText(t('errors.textTooLong', { max: 2000 })),
    ).toBeOnTheScreen();
    fireEvent.changeText(description, 'Quick');
    await save();
    await server.answered(UpdateMealTemplateDocument);

    expect(sentInput(server, UpdateMealTemplateDocument)).toEqual({
      id: 'tpl-1',
      version: 1,
      name: 'Week A plus',
      description: 'Quick',
    });
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(tabs()).toBeVisible();
  });

  it('shows the template as held when a save made elsewhere refuses it', async () => {
    const server = new EdgeServer().fails(
      UpdateMealTemplateDocument,
      aRefusal('VERSION_CONFLICT'),
    );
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
    expect(tabs()).not.toBeVisible();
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

  it('adds a meal on the day typed, and removes a saved one, which Undo adds again', async () => {
    const server = new EdgeServer()
      .holds(CreateMealTemplateItemDocument)
      .answers(DeleteMealTemplateItemDocument, {
        deleteMealTemplateItem: null,
      });
    openBuilder({ template: weekA(), server });
    const user = userEvent.setup();

    await user.type(
      screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
      'Toast',
    );
    // What was typed stays as typed, and is refused on its field.
    setCounter(t('mealTemplateBuilder.dayNumber'), '0');
    setCounter(t('labels.servings'), '1.5');
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
    );
    expect(
      screen.getByText(t('mealTemplateBuilder.dayRange', { max: 366 })),
    ).toBeOnTheScreen();
    expect(screen.getByText(t('errors.field.servingsMade'))).toBeOnTheScreen();
    expect(counter(t('labels.servings')).props.value).toBe('1.5');

    setCounter(t('mealTemplateBuilder.dayNumber'), '3');
    setCounter(t('labels.servings'), '2');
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
    await server.answered(DeleteMealTemplateItemDocument);
    expect(sentInput(server, DeleteMealTemplateItemDocument)).toEqual({
      id: 'item-1',
    });

    await tapUndo();
    await server.requested(CreateMealTemplateItemDocument, 2);
    expect(
      server.requestsFor(CreateMealTemplateItemDocument).at(-1)?.input,
    ).toMatchObject({
      templateId: 'tpl-1',
      dayOffset: 1,
      servings: 4,
      meal: { recipeId: 'recipe-1' },
    });
    expect(screen.getByText('Lasagna')).toBeTruthy();
  });

  it.each([
    { of: 'a new template', template: null },
    {
      of: 'a saved one',
      template: aMealTemplate({
        id: 'tpl-1',
        name: 'Week A',
        meals: [
          aTemplateMeal({
            id: 'item-1',
            mealType: 'BREAKFAST',
            customMealName: 'Toast',
          }),
        ],
      }),
    },
  ])(
    'keeps the meal given a removed one’s day and type, and says so on Undo: $of',
    async ({ template }) => {
      openBuilder({
        template,
        server: new EdgeServer()
          .holds(CreateMealTemplateItemDocument)
          .answers(DeleteMealTemplateItemDocument, {
            deleteMealTemplateItem: null,
          }),
      });
      const user = userEvent.setup();
      const addOnFirstDay = async (name: string) => {
        setCounter(t('mealTemplateBuilder.dayNumber'), '1');
        await user.type(
          screen.getByTestId(mealPlanTestIDs.templateItemNameInput),
          name,
        );
        await user.press(
          screen.getByTestId(mealPlanTestIDs.templateSubmitItemButton),
        );
      };
      if (!template) await addOnFirstDay('Toast');

      await user.press(
        screen.getByLabelText(t('a11y.removeNamed', { name: 'Toast' })),
      );
      await addOnFirstDay('Porridge');
      await tapUndo();

      expect(toastService.info).toHaveBeenCalledWith(
        t('mealTemplateBuilder.notPutBack', { name: 'Toast' }),
      );
      expect(screen.getByText('Porridge')).toBeOnTheScreen();
      expect(screen.queryByText('Toast')).toBeNull();
    },
  );

  // A blank form here would save over the template it could not read.
  it('says offline in place of a blank form, and fills once the feed brings it', async () => {
    useStore.setState({ apiReachable: false });
    openBuilder({ unheld: true });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();

    act(() => {
      useStore.setState({ apiReachable: true });
      seedDevice(weekA());
    });
    await act(async () => undefined);

    expect(screen.getByDisplayValue('Week A')).toBeTruthy();
  });
});
