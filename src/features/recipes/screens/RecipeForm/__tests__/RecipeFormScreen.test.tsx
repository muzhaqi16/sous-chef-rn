import type { DocumentNode } from 'graphql';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { measuresAt } from '#/test-utils/builders/layout';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import { aRecipe, aRecipeAnswer } from '#/test-utils/builders/recipe';
import { namedUnit, theUnits } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderScreenOnDevice,
  standInText,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { requirePlatform } from '#platform/install';
import { lightTheme } from '#theme/themes';
import { isRecord } from '#utils/isRecord';
import {
  Diet,
  ErrorCode,
  ErrorDisposition,
  FeatureFlagName,
  ImageUploadPurpose,
  RecipeCaptureStatus,
  RecipeCategory,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { CreateImageUploadUrlDocument } from '#operations/image/imageUpload.generated';
import {
  MAX_RECIPE_INGREDIENTS,
  RECIPE_INGREDIENTS_PAGE_SIZE,
} from '#domain/recipeIngredientsPaging';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import {
  CreateRecipeDocument,
  GetRecipeDocument,
  UpdateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { RecipeCaptureDocument } from '#features/recipes/hooks/useRecipeCapture.generated';
import { ParsedIngredientLinesDocument } from '#features/recipes/hooks/useIngredientPaste.generated';
import { useRecipeCaptureStore } from '#features/recipes/store/recipeCaptureStore';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { messagesFor, notShown } from '#/test-utils/schemaMessages';
import type { RecipeFormState } from '#features/recipes/types';
import { recipeDetailScreens } from '../../registration';
import {
  recipeFormDefaults,
  recipeFormSchema,
} from '#features/recipes/utils/recipeFormConfig';

const t = translateIn('recipes');

/** The screen the form was opened from, beneath it until it leaves. */
const opener = () =>
  screen.getByText(standInText('Home'), { includeHiddenElements: true });

/** Where the page was last told to scroll. */
const scrolledTo = (): unknown =>
  jest.requireActual<{ default: { prototype: { scrollTo: jest.Mock } } }>(
    '@react-native/jest-preset/jest/mocks/ScrollView',
  ).default.prototype.scrollTo.mock.lastCall?.[0];

/** Presses the form's close; a picker's sheet renders its own after it. */
const close = () => {
  const [formClose] = screen.getAllByTestId(kitTestIDs.headerCloseButton);
  if (!formClose) throw new Error('no close');
  return userEvent.setup().press(formClose);
};

/** Whether leaving asked first: the discard alert was raised. */
const askedToDiscard = () =>
  jest
    .mocked(alertService.alert)
    .mock.calls.some(
      ([title]) => title === t('confirmations.discardChangesTitle'),
    );

/** The input of the first request for `document` the device sent. */
const firstInput = (server: EdgeServer, document: DocumentNode) => {
  const [first] = server.requestsFor(document);
  if (!first) throw new Error('the write was never sent');
  return first.input;
};

/** The server the form talks to, turning ingredient paste on unless said. */
const serving = ({ paste = true }: { paste?: boolean } = {}) =>
  new EdgeServer().answers(MyFeatureFlagsDocument, {
    me: {
      id: 'user-1',
      featureFlags: paste
        ? [{ flag: FeatureFlagName.IngredientPaste, isEnabled: true }]
        : [],
    },
  });

/** The server applying each create, under the id the device minted. */
const creating = (server: EdgeServer) =>
  server.answersFrom(CreateRecipeDocument, variables => ({
    createRecipe: {
      __typename: 'CreateRecipePayload',
      recipe: {
        id: isRecord(variables.input) ? String(variables.input.id) : '',
      },
    },
  }));

/** The form opened over `Home`: an edit with a `recipeId`, else a new recipe. */
function openForm(
  server: EdgeServer,
  params?: { recipeId?: string; captureId?: string },
  seed: Seed[] = [anAccount({ id: 'user-1' }), theUnits('tbsp')],
  { realLinks = false } = {},
) {
  const route = params?.recipeId ? 'RecipeEdit' : 'RecipeCreate';
  return renderScreenOnDevice(
    recipeDetailScreens[route],
    { name: route, params },
    { from: { name: 'Home' }, seed, link: server.link, realLinks },
  );
}

type RecipeAnswer = AnswerOf<typeof GetRecipeDocument>;

/** recipe-1 as the server answers it: one line, one step, at version 3. */
const feast = (
  fields: NonNullable<RecipeAnswer['recipe']> = {},
  { more = false }: { more?: boolean } = {},
): RecipeAnswer => ({
  recipe: {
    ...aRecipeAnswer(
      {
        id: 'recipe-1',
        name: 'Feast',
        lines: [{ id: 'ri-1', name: 'Salt', quantity: 1 }],
      },
      { more },
    ).recipe,
    version: 3,
    instructions: [{ number: 1, text: 'Cook' }],
    ...fields,
  },
});

/** An edit of recipe-1, opened once the server's answer lands. */
async function openEdit(
  server: EdgeServer,
  recipe: RecipeAnswer = feast(),
  links?: { realLinks: boolean },
) {
  server.answers(GetRecipeDocument, recipe);
  openForm(server, { recipeId: 'recipe-1' }, undefined, links);
  await server.answered(GetRecipeDocument);
}

/** The form's save, on the platform's bar. */
const formSave = () => screen.getByLabelText(t('labels.save'));
/** A list's add, and the title of the sheet it opens, both named by its label. */
const addButton = (name: string) => screen.getByRole('button', { name });
const editorTitle = (name: string) => screen.getByRole('header', { name });
/** The open list sheet's save; the form's own is labelled the same. */
const ingredientSave = () =>
  screen.getByTestId(recipesTestIDs.ingredientEditorSave);
const stepSave = () => screen.getByTestId(recipesTestIDs.stepEditorSave);

type User = ReturnType<typeof userEvent.setup>;

async function addIngredient(user: User, name: string) {
  await user.press(addButton(t('recipes.addIngredient')));
  await user.type(
    screen.getByPlaceholderText(t('recipes.ingredientNamePlaceholder')),
    name,
  );
  await user.press(ingredientSave());
}

async function addStep(user: User, instruction: string) {
  await user.press(addButton(t('recipes.addStep')));
  await user.type(
    screen.getByPlaceholderText(t('recipes.stepInstructionPlaceholder')),
    instruction,
  );
  await user.press(stepSave());
}

/** A new recipe with a name, a line and a step: all it needs to save. */
async function fillNew(user: User) {
  await user.type(
    screen.getByPlaceholderText(t('recipes.namePlaceholder')),
    'Miso salmon',
  );
  await addIngredient(user, 'Salmon');
  await addStep(user, 'Roast');
}

/** Presses a button of the last alert raised. */
async function answerAlert(text: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  const onPress = buttons?.find(button => button.text === text)?.onPress;
  if (!onPress) throw new Error(`no "${text}" in the last alert`);
  await act(async () => {
    onPress();
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  resetSessionScopedStores();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('a new recipe', () => {
  it('says on each field what it lacks, and saves nothing', async () => {
    const server = serving().holds(CreateRecipeDocument);
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');
    openForm(server);
    const user = userEvent.setup();

    await user.press(formSave());

    expect(screen.getByText(t('recipes.nameRequired'))).toBeTruthy();
    expect(screen.getByText(t('recipes.ingredientRequired'))).toBeTruthy();
    expect(screen.getByText(t('recipes.stepRequired'))).toBeTruthy();
    // A screen reader hears the first.
    expect(announce).toHaveBeenCalledWith(t('recipes.nameRequired'));

    // The list of ingredients has no input to focus: the page scrolls to it.
    measuresAt({ x: 0, y: 700, width: 390, height: 200 });
    await user.type(
      screen.getByPlaceholderText(t('recipes.namePlaceholder')),
      'Miso salmon',
    );
    await user.press(formSave());
    expect(scrolledTo()).toEqual({
      y: 700 - lightTheme.layout.pageTop,
      animated: true,
    });

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(server.requestsFor(CreateRecipeDocument)).toEqual([]);
    announce.mockRestore();
  });

  it('asks whether to publish it only with an account, as others see it there', () => {
    openForm(serving());
    expect(screen.getByText(t('labels.status'))).toBeTruthy();

    act(() => seedDevice(aDeviceProfile({ id: 'user-1' })));

    expect(screen.queryByText(t('labels.status'))).toBeNull();
    expect(screen.getByText(t('recipes.diets'))).toBeTruthy();
  });

  it('sends what was typed and picked', async () => {
    const server = serving().holds(CreateRecipeDocument);
    openForm(server);
    const user = userEvent.setup();
    await fillNew(user);
    await user.press(screen.getByText(t('recipes.diets')));
    await user.press(screen.getByText(t('recipes.diet.VEGETARIAN')));
    await user.press(screen.getByRole('button', { name: t('labels.done') }));

    await user.press(formSave());
    await server.requested(CreateRecipeDocument);

    expect(firstInput(server, CreateRecipeDocument)).toMatchObject({
      name: 'Miso salmon',
      ingredients: [expect.objectContaining({ name: 'Salmon' })],
      instructions: [expect.objectContaining({ text: 'Roast' })],
      dietary: expect.objectContaining({ diets: [Diet.Vegetarian] }),
    });
  });

  it('asks before leaving what was typed, and leaves without asking once it is saved', async () => {
    const server = creating(serving());
    openForm(server);
    const user = userEvent.setup();
    await fillNew(user);

    await close();
    expect(askedToDiscard()).toBe(true);
    expect(opener()).not.toBeVisible();
    jest.mocked(alertService.alert).mockClear();

    await user.press(formSave());
    await server.answered(CreateRecipeDocument);

    expect(opener()).toBeVisible();
    expect(askedToDiscard()).toBe(false);
  });

  it('takes no second save while one is out', async () => {
    const server = serving().holds(CreateRecipeDocument);
    openForm(server);
    const user = userEvent.setup();
    await fillNew(user);

    await user.press(formSave());
    await server.requested(CreateRecipeDocument);
    await user.press(formSave());

    expect(server.requestsFor(CreateRecipeDocument)).toHaveLength(1);
  });

  it('shows a refusal naming a field on that field, not in an alert', async () => {
    const server = serving().answers(CreateRecipeDocument, {
      createRecipe: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        disposition: ErrorDisposition.Fail,
        message: 'Name is too long',
        issues: [{ path: 'input.name' }],
      },
    });
    openForm(server);
    const user = userEvent.setup();
    await fillNew(user);

    await user.press(formSave());
    await server.answered(CreateRecipeDocument);

    // The refusal settles a few promise turns after its answer lands.
    await act(async () => undefined);

    expect(screen.getByText(t('recipes.createRecipeFailed'))).toBeTruthy();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(opener()).not.toBeVisible();
  });

  it('closes from its header, untouched, without asking', async () => {
    openForm(serving());

    await close();

    expect(opener()).toBeVisible();
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});

describe('its lists', () => {
  it('edit a line in place, remove it, and add the next from empty', async () => {
    openForm(serving());
    const user = userEvent.setup();
    await addIngredient(user, 'Salt');
    const name = () =>
      screen.getByPlaceholderText(t('recipes.ingredientNamePlaceholder'));

    await user.press(screen.getByText('Salt'));
    expect(editorTitle(t('recipes.editIngredient'))).toBeTruthy();
    expect(name().props.value).toBe('Salt');
    await user.clear(name());
    await user.type(name(), 'Sea salt');
    await user.press(ingredientSave());

    expect(screen.queryByText('Salt')).not.toBeOnTheScreen();
    expect(screen.getByText('Sea salt')).toBeTruthy();

    await user.press(
      screen.getByLabelText(t('a11y.removeNamed', { name: 'Sea salt' })),
    );
    expect(screen.queryByText('Sea salt')).not.toBeOnTheScreen();

    await user.press(addButton(t('recipes.addIngredient')));
    expect(editorTitle(t('recipes.addIngredient'))).toBeTruthy();
    expect(name().props.value).toBe('');
  });

  it('edit a step in place, remove it, and add the next from empty', async () => {
    openForm(serving());
    const user = userEvent.setup();
    await addStep(user, 'Roast');
    const instruction = () =>
      screen.getByPlaceholderText(t('recipes.stepInstructionPlaceholder'));

    await user.press(screen.getByText('Roast'));
    expect(editorTitle(t('recipes.editStep'))).toBeTruthy();
    expect(instruction().props.value).toBe('Roast');
    await user.clear(instruction());
    await user.type(instruction(), 'Roast for 20 minutes');
    await user.press(stepSave());

    expect(screen.queryByText('Roast')).not.toBeOnTheScreen();
    expect(screen.getByText('Roast for 20 minutes')).toBeTruthy();

    await user.press(
      screen.getByLabelText(
        t('a11y.removeNamed', { name: 'Roast for 20 minutes' }),
      ),
    );
    expect(screen.queryByText('Roast for 20 minutes')).not.toBeOnTheScreen();

    await user.press(addButton(t('recipes.addStep')));
    expect(editorTitle(t('recipes.addStep'))).toBeTruthy();
    expect(instruction().props.value).toBe('');
  });
});

// The unit field drops a pick on each keystroke, so a unit typed in full is
// text until the save resolves it.
describe('a unit typed on an ingredient, not picked', () => {
  it('sends the held unit it names, by its id', async () => {
    const server = serving().holds(CreateRecipeDocument);
    openForm(server);
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText(t('recipes.namePlaceholder')),
      'Miso salmon',
    );
    await user.press(addButton(t('recipes.addIngredient')));
    await user.type(
      screen.getByPlaceholderText(t('recipes.ingredientNamePlaceholder')),
      'Miso',
    );
    fireEvent.changeText(
      screen.getByPlaceholderText(t('recipes.quantityNoAmountPlaceholder')),
      '2',
    );
    fireEvent.changeText(
      screen.getByPlaceholderText(t('labels.pcsKgEtc')),
      'tbsp',
    );
    await user.press(ingredientSave());
    await addStep(user, 'Roast');

    await user.press(formSave());
    await server.requested(CreateRecipeDocument);

    expect(firstInput(server, CreateRecipeDocument)).toMatchObject({
      ingredients: [
        { name: 'Miso', quantity: { value: 2, unit: { id: 'unit-tbsp' } } },
      ],
    });
  });
});

describe('pasting ingredients', () => {
  it('reads pasted lines into the list, offering only the room it has', async () => {
    const server = serving().answers(ParsedIngredientLinesDocument, {
      parsedIngredientLines: [
        {
          originalText: '2 cups flour',
          name: 'flour',
          quantity: { value: 2, unit: namedUnit('cup') },
          preparation: null,
          note: null,
          isOptional: false,
          section: null,
          item: null,
        },
      ],
    });
    openForm(server);
    await server.answered(MyFeatureFlagsDocument);
    const user = userEvent.setup();
    await addIngredient(user, 'Salt');

    await user.press(screen.getByTestId(recipesTestIDs.pasteIngredientsButton));
    expect(
      screen.getByText(
        t('recipes.pasteIngredientsRoom', {
          count: MAX_RECIPE_INGREDIENTS - 1,
        }),
      ),
    ).toBeTruthy();
    await user.type(
      screen.getByTestId(recipesTestIDs.pasteIngredientsInput),
      '2 cups flour',
    );
    await user.press(screen.getByTestId(recipesTestIDs.pasteIngredientsAdd));
    await server.answered(ParsedIngredientLinesDocument);

    expect(screen.getByText('flour')).toBeTruthy();
  });

  it('is not offered without the capability', async () => {
    const server = serving({ paste: false });
    openForm(server);
    await server.answered(MyFeatureFlagsDocument);

    expect(
      screen.queryByTestId(recipesTestIDs.pasteIngredientsButton),
    ).not.toBeOnTheScreen();
  });
});

describe('a capture', () => {
  type Draft = NonNullable<
    NonNullable<
      AnswerOf<typeof RecipeCaptureDocument>['recipeCapture']
    >['draft']
  >;
  const line = (text: string) => ({
    originalText: text,
    name: text,
    quantity: null,
    item: null,
    candidates: [],
  });
  const captured = (server: EdgeServer, id: string, draft: Draft) =>
    server.answers(RecipeCaptureDocument, {
      recipeCapture: {
        id,
        status: RecipeCaptureStatus.Incomplete,
        recipe: null,
        draft,
      },
    });

  // A caption that lists ingredients and no method ends INCOMPLETE.
  it('opens filled with what an incomplete capture read, and asks for the rest on Save', async () => {
    const server = captured(
      serving().holds(CreateRecipeDocument),
      'capture-1',
      {
        name: 'Miso salmon',
        lines: ['2 tbsp white miso', '1 tbsp honey', 'salt, to taste'].map(
          line,
        ),
        steps: [],
      },
    );
    openForm(server, { captureId: 'capture-1' });
    await server.answered(RecipeCaptureDocument);

    expect(screen.getByDisplayValue('Miso salmon')).toBeTruthy();
    expect(screen.getByText('1 tbsp honey')).toBeTruthy();
    expect(screen.queryByText(t('recipes.stepRequired'))).toBeNull();
    await userEvent.setup().press(formSave());
    expect(screen.getByText(t('recipes.stepRequired'))).toBeTruthy();
    expect(server.requestsFor(CreateRecipeDocument)).toEqual([]);
  });

  it('saves a finished capture with all its page stated and the link it was read from, then clears it', async () => {
    useRecipeCaptureStore.getState().addReading({
      id: 'capture-2',
      source: 'text',
      label: 'Miso salmon',
      link: 'https://www.instagram.com/p/abc/',
      createdAt: new Date().toISOString(),
    });
    const server = captured(creating(serving()), 'capture-2', {
      name: 'Miso salmon',
      imageUploadKey: null,
      authorName: 'Ana',
      sourceName: 'instagram.com',
      statedCategory: RecipeCategory.MainCourse,
      diets: [Diet.Pescetarian],
      nutritionPerServing: { calories: 420 },
      lines: [line('salmon')],
      steps: [{ number: 1, text: 'Roast', section: 'Salmon' }],
    });
    openForm(server, { captureId: 'capture-2' });
    await server.answered(RecipeCaptureDocument);

    await userEvent.setup().press(formSave());
    await server.answered(CreateRecipeDocument);

    expect(firstInput(server, CreateRecipeDocument)).toMatchObject({
      attribution: {
        originalAuthor: 'Ana',
        sourceName: 'instagram.com',
        sourceUrl: 'https://www.instagram.com/p/abc/',
      },
      metadata: { recipeCategory: 'MAIN_COURSE' },
      dietary: { diets: ['PESCETARIAN'] },
      nutrition: { caloriesPerServing: 420 },
      instructions: [{ text: 'Roast', section: 'Salmon' }],
    });
    // It leaves the Recipes tab, where it waited.
    expect(
      useRecipeCaptureStore.getState().entries.map(entry => entry.id),
    ).not.toContain('capture-2');
  });

  it("saves a captured recipe with the page's photo, and says it goes with the recipe", async () => {
    const server = captured(
      serving().holds(CreateRecipeDocument),
      'capture-3',
      {
        name: 'Miso salmon',
        imageUploadKey: 'uploads/captured-photo',
        lines: [line('salmon')],
        steps: [{ number: 1, text: 'Roast', section: null }],
      },
    );
    openForm(server, { captureId: 'capture-3' });
    await server.answered(RecipeCaptureDocument);

    expect(screen.getByText(t('recipes.capturedPhotoKept'))).toBeTruthy();
    await userEvent.setup().press(formSave());
    await server.requested(CreateRecipeDocument);

    expect(firstInput(server, CreateRecipeDocument)).toMatchObject({
      media: { imageUploadKey: 'uploads/captured-photo' },
    });
  });

  // A day after the capture the page's staged photo is gone, and the API
  // refuses the whole create with a validation error naming no field.
  it("keeps the form when the page's photo has expired, and saves once it is removed", async () => {
    const server = captured(
      serving().answersFrom(
        CreateRecipeDocument,
        (variables): AnswerOf<typeof CreateRecipeDocument> => {
          const input = isRecord(variables.input) ? variables.input : {};
          return isRecord(input.media) && input.media.imageUploadKey
            ? {
                createRecipe: {
                  __typename: 'ValidationError',
                  code: ErrorCode.ValidationFailed,
                  disposition: ErrorDisposition.Fail,
                  message: 'Upload not found or unreadable',
                  issues: [],
                },
              }
            : {
                createRecipe: {
                  __typename: 'CreateRecipePayload',
                  recipe: { id: String(input.id) },
                },
              };
        },
      ),
      'capture-4',
      {
        name: 'Miso salmon',
        imageUploadKey: 'uploads/expired-photo',
        lines: [line('salmon')],
        steps: [{ number: 1, text: 'Roast', section: null }],
      },
    );
    openForm(server, { captureId: 'capture-4' });
    await server.answered(RecipeCaptureDocument);
    const user = userEvent.setup();

    await user.press(formSave());
    await server.answered(CreateRecipeDocument);
    await act(async () => undefined);

    expect(jest.mocked(alertService.alert).mock.lastCall?.[1]).toBe(
      t('errors.codes.validationFailed'),
    );
    expect(opener()).not.toBeVisible();
    expect(screen.getByDisplayValue('Miso salmon')).toBeTruthy();

    await user.press(screen.getByLabelText(t('a11y.removePhoto')));
    await user.press(formSave());
    await server.answered(CreateRecipeDocument, 2);
    await act(async () => undefined);

    expect(
      server
        .requestsFor(CreateRecipeDocument)
        .map(request =>
          isRecord(request.input) && isRecord(request.input.media)
            ? request.input.media.imageUploadKey
            : undefined,
        ),
    ).toEqual(['uploads/expired-photo', undefined]);
    expect(opener()).toBeVisible();
  });

  it('offers to read a capture again rather than a blank form', async () => {
    const server = captured(
      serving().fails(
        RecipeCaptureDocument,
        new Error('Network request failed'),
        { times: 1 },
      ),
      'capture-3',
      { name: 'Miso salmon', lines: [line('salmon')], steps: [] },
    );
    openForm(server, { captureId: 'capture-3' });
    await server.answered(RecipeCaptureDocument);

    expect(screen.getByText(t('dataState.errorTitle'))).toBeTruthy();
    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await server.answered(RecipeCaptureDocument, 2);

    expect(screen.getByDisplayValue('Miso salmon')).toBeTruthy();
  });
});

describe('an edit', () => {
  it('opens filled from the recipe, and sends the form it read', async () => {
    const server = serving().holds(UpdateRecipeDocument);
    await openEdit(server);

    expect(screen.getByDisplayValue('Feast')).toBeTruthy();
    await userEvent.setup().press(formSave());
    await server.requested(UpdateRecipeDocument);

    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([
      {
        input: expect.objectContaining({
          id: 'recipe-1',
          version: 3,
          name: 'Feast',
          // A count the recipe states keeps its unit, pieces.
          ingredients: [
            expect.objectContaining({
              name: 'Salt',
              quantity: { value: 1, unit: { id: 'unit-pc' } },
            }),
          ],
        }),
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
    ]);
  });

  it('asks before leaving once edited, and leaves without asking once saved', async () => {
    const server = serving().answers(UpdateRecipeDocument, {
      updateRecipe: {
        __typename: 'UpdateRecipePayload',
        recipe: { id: 'recipe-1' },
      },
    });
    await openEdit(server);
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue('Feast'), ' night');
    await close();
    expect(askedToDiscard()).toBe(true);
    expect(opener()).not.toBeVisible();
    jest.mocked(alertService.alert).mockClear();

    await user.press(formSave());
    await server.answered(UpdateRecipeDocument);

    expect(opener()).toBeVisible();
    expect(askedToDiscard()).toBe(false);
  });

  it('offers to read the recipe again in place of a blank form', async () => {
    const server = serving()
      .fails(GetRecipeDocument, new Error('Network request failed'), {
        times: 1,
      })
      .answers(GetRecipeDocument, feast());
    openForm(server, { recipeId: 'recipe-1' });
    await server.answered(GetRecipeDocument);

    expect(screen.getByText(t('dataState.errorTitle'))).toBeTruthy();
    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await server.answered(GetRecipeDocument, 2);

    expect(screen.getByDisplayValue('Feast')).toBeTruthy();
  });

  /** An edit whose save the server refuses for an edit made since. */
  const refusedAsStale = () =>
    serving().answers(UpdateRecipeDocument, {
      updateRecipe: {
        __typename: 'ConflictError',
        code: ErrorCode.VersionConflict,
        message: 'Stale',
      },
    });

  it('reloads the form from an edit made elsewhere when the save is refused for it', async () => {
    const server = refusedAsStale();
    await openEdit(server);
    await userEvent.setup().press(formSave());
    await server.answered(UpdateRecipeDocument);
    server.answers(
      GetRecipeDocument,
      feast({ name: 'Feast for six', version: 4 }),
    );

    await answerAlert(t('labels.refresh'));
    await server.answered(GetRecipeDocument, 2);

    expect(screen.getByDisplayValue('Feast for six')).toBeTruthy();
  });

  it('keeps the form, with what was typed, and says so when that reload fails', async () => {
    const server = refusedAsStale();
    await openEdit(server, feast(), { realLinks: true });
    await userEvent.setup().press(formSave());
    await server.answered(UpdateRecipeDocument);
    server.fails(
      GetRecipeDocument,
      aRefusal(TopLevelErrorCode.InternalServerError),
    );

    await answerAlert(t('labels.refresh'));
    await server.answered(GetRecipeDocument, 2);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('recipes.loadFailed'),
      t('errors.codes.genericRetry'),
    );
    expect(screen.getByDisplayValue('Feast')).toBeTruthy();
    expect(screen.queryByText(t('dataState.errorTitle'))).not.toBeOnTheScreen();
  });

  // `hasNextPage` on the one page the form reads: the form holds part of the
  // list, and no field of it can be fixed to make the save whole.
  it('sends nothing for a recipe over the ingredient limit, and says why', async () => {
    const server = serving().holds(UpdateRecipeDocument);
    await openEdit(server, feast({}, { more: true }));

    await userEvent.setup().press(formSave());

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('recipes.editIngredientsOverLimit', { count: MAX_RECIPE_INGREDIENTS }),
    );
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([]);
  });

  // A pending edit made elsewhere can propose more than the form allows.
  it('reports a list over the ingredient limit on its section, not in an alert', async () => {
    const server = serving().holds(UpdateRecipeDocument);
    await openEdit(
      server,
      feast({
        pendingRevision: {
          __typename: 'RecipeRevision',
          id: 'rev-1',
          proposed: {
            name: 'Feast',
            imageUrl: null,
            videoUrl: null,
            instructions: [{ number: 1, text: 'Cook' }],
            ingredients: Array.from(
              { length: MAX_RECIPE_INGREDIENTS + 1 },
              (_, sortOrder) => ({
                name: `Ingredient ${sortOrder}`,
                quantity: { value: 1, unit: namedUnit('pc') },
                sortOrder,
              }),
            ),
          },
        },
      }),
    );

    await userEvent.setup().press(formSave());

    expect(
      screen.getByText(
        t('recipes.ingredientsTooMany', { count: MAX_RECIPE_INGREDIENTS }),
      ),
    ).toBeTruthy();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([]);
  });
});

describe('its photo', () => {
  const CHOSEN = {
    uri: 'file:///chosen.jpg',
    type: 'image/jpeg',
    fileName: 'chosen.jpg',
    fileSize: 120_000,
  };

  /** The server handing out a recipe photo's upload. */
  const uploading = (server: EdgeServer) =>
    server.answers(CreateImageUploadUrlDocument, {
      createImageUploadUrl: {
        __typename: 'CreateImageUploadUrlPayload',
        url: 'https://store.example/upload',
        key: 'uploads/recipe-photo',
        fields: [],
      },
    });

  async function choosePhoto(user: User) {
    await user.press(screen.getByText(t('imagePicker.addPhoto')));
    await user.press(screen.getByText(t('imagePicker.chooseFromLibrary')));
  }

  let storage: ObjectStorage;

  beforeEach(() => {
    storage = new ObjectStorage();
    jest.mocked(launchImageLibrary).mockResolvedValue({ assets: [CHOSEN] });
  });

  afterEach(() => {
    storage.restore();
    useStore.setState({ isOnline: true, apiReachable: null });
  });

  it('uploads a photo as it is picked, shows it, and saves the recipe with it', async () => {
    const server = uploading(serving().holds(CreateRecipeDocument));
    openForm(server);
    const user = userEvent.setup();
    await fillNew(user);

    await choosePhoto(user);
    await server.answered(CreateImageUploadUrlDocument);
    await act(async () => undefined);
    const photo = screen.getByTestId(recipesTestIDs.recipeFormPhoto);
    await user.press(formSave());
    await server.requested(CreateRecipeDocument);

    expect(server.requestsFor(CreateImageUploadUrlDocument)).toMatchObject([
      { input: { purpose: ImageUploadPurpose.RecipeImage } },
    ]);
    expect(storage.posted.mock.calls).toEqual([
      ['https://store.example/upload'],
    ]);
    expect(photo.props.source).toEqual({ uri: CHOSEN.uri });
    expect(firstInput(server, CreateRecipeDocument)).toMatchObject({
      name: 'Miso salmon',
      media: { imageUploadKey: 'uploads/recipe-photo' },
    });
  });

  it('says a photo needs a connection offline, and saves the rest of an edit', async () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    // The offline queue answers a write it keeps with a null payload.
    const server = serving().answers(UpdateRecipeDocument, {
      updateRecipe: null,
    });
    openForm(server, { recipeId: 'recipe-1' }, [
      anAccount({ id: 'user-1' }),
      aRecipe({
        id: 'recipe-1',
        name: 'Feast',
        photo: 'https://img.example/feast.jpg',
        lines: [{ id: 'ri-1', name: 'Salt' }],
      }),
    ]);
    const user = userEvent.setup();
    await addStep(user, 'Cook');

    expect(screen.getByText(t('imageUpload.offlineError'))).toBeTruthy();
    await user.press(screen.getByTestId(recipesTestIDs.recipeFormPhoto));
    expect(screen.queryByText(t('imagePicker.chooseFromLibrary'))).toBeNull();

    await user.type(screen.getByDisplayValue('Feast'), ' night');
    await user.press(formSave());
    await act(async () => undefined);

    expect(launchImageLibrary).not.toHaveBeenCalled();
    expect(server.requestsFor(CreateImageUploadUrlDocument)).toEqual([]);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(opener()).toBeVisible();
    // The photo it has stays: the edit says nothing of it.
    expect(firstInput(server, UpdateRecipeDocument)).toMatchObject({
      name: 'Feast night',
      media: { imageUploadKey: undefined },
    });
  });

  it('says the upload failed, keeps what was typed, and saves without the photo', async () => {
    storage.answersNext(500);
    const server = uploading(serving().holds(CreateRecipeDocument));
    openForm(server);
    const user = userEvent.setup();
    await fillNew(user);

    await choosePhoto(user);
    await server.answered(CreateImageUploadUrlDocument);
    await act(async () => undefined);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('errors.uploadFailedTitle'),
      expect.any(String),
    );
    expect(screen.queryByTestId(recipesTestIDs.recipeFormPhoto)).toBeNull();
    expect(screen.getByDisplayValue('Miso salmon')).toBeTruthy();

    await user.press(formSave());
    await server.requested(CreateRecipeDocument);

    expect(firstInput(server, CreateRecipeDocument)).toMatchObject({
      name: 'Miso salmon',
      media: { imageUploadKey: undefined },
    });
  });
});

describe('each entry the schema refuses', () => {
  const TAGS = Array.from({ length: 11 }, (_, i) => `tag${i}`).join(',');
  const TIPS = 'x'.repeat(2001);

  const CASES: [
    string,
    Partial<RecipeFormState>,
    (user: User) => Promise<void>,
  ][] = [
    ['nothing entered', {}, async () => undefined],
    [
      'a video URL with no scheme, tips past their limit and a tag too many',
      { videoUrl: 'example.com', tips: TIPS, tags: TAGS },
      async user => {
        await user.type(
          screen.getByPlaceholderText(t('recipes.imageUrlPlaceholder')),
          'example.com',
        );
        await user.paste(
          screen.getByPlaceholderText(t('recipes.tipsPlaceholder')),
          TIPS,
        );
        await user.paste(
          screen.getByPlaceholderText(t('labels.commaSeparated')),
          TAGS,
        );
      },
    ],
    [
      'part of a serving, half a minute and calories left unfinished',
      {
        servings: '1.5',
        prepTimeMinutes: '1/2',
        cookTimeMinutes: '7.5',
        caloriesPerServing: '420/',
      },
      async user => {
        const over = async (label: string, typed: string) => {
          await user.clear(screen.getByLabelText(label));
          await user.type(screen.getByLabelText(label), typed);
        };
        await over(t('labels.servings'), '1.5');
        await over(t('recipes.prepTimeMin'), '1/2');
        await over(t('recipes.cookTimeMin'), '7.5');
        await over(t('recipes.caloriesPerServing'), '420/');
      },
    ],
  ];

  it.each(CASES)(
    'shows every message the schema reports: %s',
    async (_entry, entered, enter) => {
      const messages = await messagesFor(recipeFormSchema, {
        ...recipeFormDefaults(),
        ...entered,
      });
      expect(messages).not.toEqual([]);
      openForm(serving().holds(CreateRecipeDocument));
      const user = userEvent.setup();

      await enter(user);
      await user.press(formSave());

      expect(notShown(messages)).toEqual([]);
    },
  );
});
