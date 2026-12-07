import React from 'react';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { RefreshControl } from 'react-native';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  aRecipe,
  aRecipeAnswer,
  theSaves,
  type RecipeSeed,
  type SaveSeed,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import type { CatalogFetchStatus } from '#entities/recipe/domain/recipe';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { recordOpenedCatalogRecipe } from '#features/recipes/store/openedCatalogRecipes';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import {
  Diet,
  DietaryAlertState,
  ExternalSource,
} from '#graphql/generated/schemaTypes';
import { hasTipFact } from '#store/tipAccessors';
import { formatMonthDayYear } from '#utils/formatters/date';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import {
  AddRecipeToFavoritesDocument,
  ForkRecipeDocument,
  OpenCatalogRecipeDocument,
  GetRecipeDocument,
  MarkRecipeAsCookedDocument,
  MatchRecipeIngredientsToPantryDocument,
  UpdateFavoriteRecipeDocument,
  UpdateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { SaveRecipeSheet } from '#features/recipes/components/modals/SaveRecipeSheet/SaveRecipeSheet';
import { ManageRecipeSheet } from '#features/recipes/components/modals/ManageRecipeSheet/ManageRecipeSheet';
import { MarkCookedModal } from '#features/recipes/ui/MarkCookedModal';
import { RecipeDietaryAlertsDocument } from '#features/recipes/hooks/useRecipeDietaryAlerts.generated';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import { isRecord } from '#utils/isRecord';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { kitTestIDs } from '#components/testIDs';
import { RecipeDetail } from '../index';

jest.mock('#hooks/navigation/useAppNavigation');
// The route is the boundary: the screen reads which recipe from it.
const mockRoute: { params: Record<string, unknown> } = { params: {} };
jest.mock('@react-navigation/native', () => {
  const { useEffect: useMountEffect } = jest.requireActual('react');
  return {
    ...jest.requireActual('@react-navigation/native'),
    useFocusEffect: (effect: () => undefined | (() => void)) =>
      useMountEffect(effect, [effect]),
    useIsFocused: () => true,
    useRoute: () => mockRoute,
  };
});

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const ME = 'user-1';

type RecipeAnswer = AnswerOf<typeof GetRecipeDocument>['recipe'];

/** Ana's published lasagna for four, 45 minutes. */
const LASAGNA: RecipeSeed = {
  id: 'recipe-1',
  name: 'Lasagna',
  servings: 4,
  totalTimeMinutes: 45,
  status: 'PUBLISHED',
};

/** `seed` as the server answers it, with what the builder does not state. */
const answerOf = (
  seed: Partial<RecipeSeed>,
  more: NonNullable<RecipeAnswer> = {},
): RecipeAnswer => ({
  ...aRecipeAnswer({ ...LASAGNA, ...seed }).recipe,
  ...more,
});

interface Visit {
  /** The recipe the server answers; Lasagna unless stated, null for none. */
  recipe?: RecipeAnswer;
  /** The person's save of it on the device; none unless stated. */
  saved?: Omit<SaveSeed, 'recipeId'> | null;
  /** The recipe's reads fail. */
  readFails?: boolean;
  /** How the screen was reached; recipe-1 by its id unless stated. */
  params?: Record<string, unknown>;
  /** Whether to wait for the recipe's read. */
  awaitRead?: boolean;
  /** What else the device holds. */
  seed?: readonly Seed[];
  /** Requests pass through the app's own links (`renderOnDevice`). */
  realLinks?: boolean;
}

/** The detail screen opened on recipe-1, its read answered. */
async function openRecipe(
  {
    recipe = answerOf({}),
    saved = null,
    readFails = false,
    params = { recipeId: 'recipe-1' },
    awaitRead = true,
    seed = [],
    realLinks = false,
  }: Visit = {},
  server = new EdgeServer(),
) {
  mockRoute.params = params;
  if (readFails) {
    server.fails(GetRecipeDocument, new Error('Network request failed'));
  }
  server
    .answers(GetRecipeDocument, { recipe })
    .answers(MyFeatureFlagsDocument, { me: { id: ME, featureFlags: [] } });
  renderOnDevice(<RecipeDetail route={{ params: mockRoute.params }} />, {
    seed: [
      aHome({ id: 'h1', pantries: ['p1'] }),
      aShoppingList({ id: 'list-1', name: 'Groceries' }),
      theSaves(
        ...(saved ? [{ recipeId: 'recipe-1', folder: null, ...saved }] : []),
      ),
      ...seed,
    ],
    link: server.link,
    realLinks,
  });
  if (awaitRead) await server.answered(GetRecipeDocument);
  return server;
}

beforeEach(() => {
  jest.clearAllMocks();
  // A fresh session: no catalog recipe was opened on this device before.
  resetSessionScopedStores();
  useStore.setState({
    user: {
      id: ME,
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    selectedPantryId: 'p1',
    isOnline: true,
    apiReachable: true,
  });
});

/** Presses a header action, through the "more" menu when it overflowed there. */
async function pressHeaderAction(testID: string) {
  const shown = screen.queryByTestId(testID);
  if (shown) {
    await userEvent.setup().press(shown);
    return;
  }
  // An overflowed action runs once the menu has closed.
  fireEvent.press(screen.getByTestId(kitTestIDs.headerMoreButton));
  fireEvent.press(screen.getByTestId(testID));
  await act(() => Promise.resolve());
}

/** Whether the header offers an action, shown or in its "more" menu. */
function headerOffers(testID: string) {
  if (screen.queryByTestId(testID)) return true;
  const more = screen.queryByTestId(kitTestIDs.headerMoreButton);
  if (!more) return false;
  fireEvent.press(more);
  return screen.queryByTestId(testID) !== null;
}

/** Pulls the screen down to refresh it. */
function pull() {
  act(() => {
    screen.UNSAFE_getByType(RefreshControl).props.onRefresh();
  });
}

describe('a recipe', () => {
  it("shows its title, servings, time, diets and its provider's notice", async () => {
    await openRecipe({
      recipe: answerOf(
        { diets: [Diet.Vegetarian], description: 'A classic.' },
        {
          dataAttributions: [
            {
              source: ExternalSource.Spoonacular,
              notice: 'Recipe data by Spoonacular',
              licenseUrl: null,
              sourceUrl: null,
            },
          ],
        },
      ),
    });

    expect(screen.getAllByText('Lasagna').length).toBeGreaterThan(0);
    expect(
      screen.getByText(t('labels.servingsCount', { count: 4 })),
    ).toBeTruthy();
    expect(screen.getByText(t('labels.min', { count: 45 }))).toBeTruthy();
    expect(screen.getByText(t('labels.vegetarian'))).toBeTruthy();
    expect(screen.getByText('A classic.')).toBeTruthy();
    expect(screen.getByText('Recipe data by Spoonacular')).toBeTruthy();
  });

  it("shows its row's name offline when the device does not hold it", async () => {
    useStore.setState({ apiReachable: false });
    await openRecipe({
      params: { recipeId: 'recipe-1', row: { name: 'Lasagna, from the row' } },
      readFails: true,
    });

    expect(screen.getAllByText('Lasagna, from the row').length).toBeGreaterThan(
      0,
    );
  });

  it('names no time when it takes none', async () => {
    await openRecipe({ recipe: answerOf({ totalTimeMinutes: 0 }) });

    expect(
      screen.queryByText(t('labels.min', { count: 0 })),
    ).not.toBeOnTheScreen();
  });

  it('says a recipe with no record is not found', async () => {
    await openRecipe({ recipe: null });

    expect(screen.getByText(t('recipes.recipeNotFoundDb'))).toBeTruthy();
  });

  it('notes it was opened, for the tips', async () => {
    await openRecipe();

    expect(hasTipFact('recipeOpened', ME)).toBe(true);
  });
});

describe('cooking it', () => {
  const saved = (
    cookedCount: number,
    lastCookedAt: string | null,
  ): Pick<Visit, 'saved'> => ({
    saved: {
      folder: 'Weeknights',
      tags: ['quick'],
      notes: 'double cheese',
      personalRating: 4,
      cookedCount,
      lastCookedAt,
    },
  });

  it('offers to mark a recipe never cooked, with no saved details', async () => {
    await openRecipe();

    expect(screen.getByText(t('recipes.markCooked'))).toBeTruthy();
    expect(screen.queryByText(t('recipes.none'))).not.toBeOnTheScreen();
  });

  it("shows a saved recipe's folder, tags and notes, how often it was cooked, and when last", async () => {
    await openRecipe(saved(3, '2026-10-05T12:00:00.000Z'));

    expect(screen.getByText('Weeknights')).toBeTruthy();
    expect(screen.getAllByText('quick').length).toBeGreaterThan(0);
    expect(screen.getByText('double cheese')).toBeTruthy();
    expect(
      screen.getByText(
        t('recipes.cookedSummary', {
          count: 3,
          date: formatMonthDayYear(new Date('2026-10-05T12:00:00.000Z')),
        }),
      ),
    ).toBeTruthy();
  });

  it('says how often with no date on record', async () => {
    await openRecipe(saved(1, null));

    expect(
      screen.getByText(t('recipes.cookedCount', { count: 1 })),
    ).toBeTruthy();
  });

  // The dialog is opened through the cook control before its confirm is pressed.
  it('is marked cooked from its dialog, for who the person cooks for', async () => {
    // The review it asks for finds nothing to draw, so the cook goes ahead.
    const server = new EdgeServer().answers(
      MatchRecipeIngredientsToPantryDocument,
      { matchRecipeIngredientsToPantry: [] },
    );
    await openRecipe(
      {
        seed: [anAccount({ dietaryProfile: { id: 'profile-1', cooksFor: 2 } })],
      },
      server,
    );
    const user = userEvent.setup();

    await user.press(screen.getByText(t('recipes.markCooked')));
    // The cook sheet is presented with its form.
    expect(screen.UNSAFE_getByType(MarkCookedModal).props.visible).toBe(true);
    await user.press(screen.getByTestId(recipesTestIDs.cookConfirm));
    await server.requested(MarkRecipeAsCookedDocument);

    expect(
      server.requestsFor(MatchRecipeIngredientsToPantryDocument)[0],
    ).toMatchObject({ servings: 2 });
    expect(server.requestsFor(MarkRecipeAsCookedDocument)[0]).toMatchObject({
      input: { recipeId: 'recipe-1', servings: 2 },
    });
  });

  it('clears its rating when its own star is pressed again', async () => {
    const server = await openRecipe(saved(0, null));
    const [fourth] = screen.getAllByLabelText(
      t('a11y.rateStars', { count: 4 }),
    );
    if (!fourth) throw new Error('no fourth star');

    await userEvent.setup().press(fourth);
    await server.requested(UpdateFavoriteRecipeDocument);

    expect(server.requestsFor(UpdateFavoriteRecipeDocument)[0]).toMatchObject({
      input: { recipeId: 'recipe-1', personalRating: null },
    });
  });
});

describe("one's own recipe", () => {
  it('is edited and published from its header, and never forked or reported', async () => {
    const server = await openRecipe({
      recipe: answerOf(
        { status: 'DRAFT' },
        { createdBy: { id: ME, displayName: 'Sam', profile: null } },
      ),
    });

    await pressHeaderAction(recipesTestIDs.editButton);
    expect(mockNav.toRecipeEdit).toHaveBeenCalledWith({ recipeId: 'recipe-1' });
    await pressHeaderAction(recipesTestIDs.publishButton);
    await server.requested(UpdateRecipeDocument);

    expect(server.requestsFor(UpdateRecipeDocument)[0]).toMatchObject({
      input: { status: 'PUBLISHED' },
    });
    expect(headerOffers(recipesTestIDs.forkButton)).toBe(false);
    expect(headerOffers(recipesTestIDs.reportButton)).toBe(false);
  });
});

/** The `input` a request sent. */
const inputOf = (variables: Record<string, unknown>) => {
  const input: unknown = variables.input;
  return isRecord(input) ? input : {};
};

describe("someone else's recipe", () => {
  it('is forked into a recipe of ones own, which opens, and can be reported', async () => {
    const server = new EdgeServer().answersFrom(
      ForkRecipeDocument,
      variables => ({
        forkRecipe: {
          __typename: 'ForkRecipePayload',
          recipe: { id: String(inputOf(variables).newRecipeId) },
        },
      }),
    );
    await openRecipe({}, server);

    await pressHeaderAction(recipesTestIDs.forkButton);
    await server.answered(ForkRecipeDocument);

    // The fork mints its id, so the copy opens before the server answers.
    const [sent] = server.requestsFor(ForkRecipeDocument);
    expect(mockNav.toRecipeDetail).toHaveBeenCalledWith({
      recipeId: sent && inputOf(sent).newRecipeId,
    });
    expect(headerOffers(recipesTestIDs.editButton)).toBe(false);
    expect(headerOffers(recipesTestIDs.reportButton)).toBe(true);
  });
});

describe('saving it', () => {
  it('saves to Favorites from the heart, once while that save is out', async () => {
    const server = await openRecipe();
    const heart = screen.getByLabelText(t('recipes.favoriteA11y'));

    fireEvent.press(heart);
    await server.requested(AddRecipeToFavoritesDocument);
    fireEvent.press(heart);

    expect(server.requestsFor(AddRecipeToFavoritesDocument)).toEqual([
      {
        input: expect.objectContaining({
          recipeId: 'recipe-1',
          folder: 'Favorites',
        }),
      },
    ]);
  });

  it('shows it saved at once offline, from the device', async () => {
    useStore.setState({ apiReachable: false });
    const server = new EdgeServer().fails(
      AddRecipeToFavoritesDocument,
      new NetworkRequestError('Network request failed'),
    );
    await openRecipe(
      {
        seed: [anAccount(), aRecipe({ id: 'recipe-1', name: 'Lasagna' })],
        awaitRead: false,
        realLinks: true,
      },
      server,
    );

    fireEvent.press(screen.getByLabelText(t('recipes.favoriteA11y')));
    await act(() => Promise.resolve());

    expect(screen.getByLabelText(t('recipes.unfavoriteA11y'))).toBeTruthy();
  });

  it.each([
    ['saves one not saved, with a folder', null, 'save'],
    ['manages a saved one', { folder: 'Weeknights' }, 'manage'],
  ] as const)('from its folder, %s', async (_, saved, sheet) => {
    await openRecipe({ saved });

    await pressHeaderAction(recipesTestIDs.folderButton);

    // Only the sheet belonging to the recipe's current saved state opens.
    expect({
      save: screen.UNSAFE_getByType(SaveRecipeSheet).props.visible,
      manage: screen.UNSAFE_getByType(ManageRecipeSheet).props.visible,
    }).toEqual({ save: sheet === 'save', manage: sheet === 'manage' });
  });

  it('manages a favorite from its heart rather than saving it again', async () => {
    const server = await openRecipe({ saved: { folder: 'Favorites' } });

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('recipes.unfavoriteA11y')));

    expect(server.requestsFor(AddRecipeToFavoritesDocument)).toEqual([]);
  });
});

describe('a recipe it cannot read', () => {
  it('says so, offering a retry that reads it again', async () => {
    const server = await openRecipe({ readFails: true });
    const failed = server.requestsFor(GetRecipeDocument).length;
    server.recovers(GetRecipeDocument);

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await server.answered(GetRecipeDocument, failed + 1);

    expect(screen.getAllByText('Lasagna').length).toBeGreaterThan(0);
  });

  it('says offline that it needs the connection', async () => {
    useStore.setState({ apiReachable: false });
    await openRecipe({ readFails: true });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
  });

  it('keeps one on screen while it is read again', async () => {
    const server = await openRecipe();
    server.holds(GetRecipeDocument);

    pull();
    await server.receives(GetRecipeDocument, 2);

    expect(screen.getAllByText('Lasagna').length).toBeGreaterThan(0);
  });
});

describe('its source', () => {
  it('says so when its link cannot be opened', async () => {
    await openRecipe({
      recipe: answerOf({ source: 'Grandma' }, { sourceUrl: 'notaurl' }),
    });

    expect(
      screen.getByText(t('recipes.recipeFrom', { source: 'Grandma' })),
    ).toBeTruthy();
    await userEvent
      .setup()
      .press(screen.getByText(t('recipes.viewOriginalRecipe')));

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.linkNotOpenable'),
    );
  });
});

/** The ingredients the pantry lacks, as the API answers. */
const missingAnswer = (
  ids: string[],
): AnswerOf<typeof RecipeMissingIngredientsDocument> => ({
  recipe: {
    id: 'recipe-1',
    missingIngredientsConnection: {
      edges: ids.map(id => ({ node: { id } })),
    },
  },
});

describe('its ingredients', () => {
  const WITH_BOTH = answerOf({
    lines: [
      { id: 'ing-1', name: 'Garlic' },
      { id: 'ing-2', name: 'Onion' },
    ],
  });

  /** The lines a request adds, by id. */
  const lineIdsOf = (variables: Record<string, unknown>) => {
    const items: unknown = inputOf(variables).items;
    return Array.isArray(items)
      ? items.flatMap(item =>
          isRecord(item) && typeof item.id === 'string' ? [item.id] : [],
        )
      : [];
  };

  beforeEach(() => {
    useStore.setState({ selectedShoppingListId: 'list-1' });
  });

  it('adds one to the list on a tap, then says it is on the list', async () => {
    const server = new EdgeServer().answersFrom(
      AddItemToShoppingListDocument,
      variables => ({
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          results: lineIdsOf(variables).map(id => ({
            success: true,
            item: { id },
          })),
        },
      }),
    );
    await openRecipe({ recipe: WITH_BOTH }, server);

    await userEvent
      .setup()
      .press(screen.getByTestId(recipesTestIDs.ingredientTile(0)));
    await server.answered(AddItemToShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toHaveLength(1);
    expect(
      screen.getByTestId(recipesTestIDs.ingredientTile(0)).props
        .accessibilityLabel,
    ).toContain(t('labels.onYourList'));
  });

  it('opens what a flagged one means for the household instead of adding it', async () => {
    const server = new EdgeServer().answers(RecipeDietaryAlertsDocument, {
      recipe: {
        id: 'recipe-1',
        ingredientsConnection: {
          edges: [
            {
              node: {
                id: 'ing-1',
                dietaryAlerts: [{ state: DietaryAlertState.Contains }],
              },
            },
          ],
        },
      },
    });
    await openRecipe({ recipe: WITH_BOTH }, server);
    await server.answered(RecipeDietaryAlertsDocument);

    await userEvent
      .setup()
      .press(screen.getByTestId(recipesTestIDs.ingredientTile(0)));

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
  });

  it.each([
    [
      'only what the pantry lacks',
      ['ing-2'],
      t('recipes.addMissing', { count: 1 }),
    ],
    ['all of them when it lacks all', ['ing-1', 'ing-2'], t('recipes.addAll')],
  ])('offers to add %s', async (_, lacked, offered) => {
    const server = new EdgeServer().answers(
      RecipeMissingIngredientsDocument,
      missingAnswer(lacked),
    );
    await openRecipe({ recipe: WITH_BOTH }, server);
    await server.answered(RecipeMissingIngredientsDocument);

    expect(screen.getByText(offered)).toBeTruthy();
  });

  it('names a new list after the recipe', async () => {
    const server = new EdgeServer().answers(
      RecipeMissingIngredientsDocument,
      missingAnswer(['ing-1', 'ing-2']),
    );
    await openRecipe({ recipe: WITH_BOTH }, server);
    await server.answered(RecipeMissingIngredientsDocument);
    const user = userEvent.setup();

    await user.press(screen.getByText(t('recipes.addAll')));
    await user.press(screen.getByText(t('shoppingListPicker.newList')));

    expect(
      screen.getByPlaceholderText(
        t('shoppingListPicker.newListNamePlaceholder'),
      ).props.value,
    ).toBe('Lasagna');
  });

  it('offers no add when the pantry holds them all', async () => {
    const server = new EdgeServer().answers(
      RecipeMissingIngredientsDocument,
      missingAnswer([]),
    );
    await openRecipe({ recipe: WITH_BOTH }, server);
    await server.answered(RecipeMissingIngredientsDocument);

    expect(screen.queryByText(t('recipes.addAll'))).not.toBeOnTheScreen();
    expect(
      screen.queryByText(t('recipes.addMissing', { count: 0 })),
    ).not.toBeOnTheScreen();
  });
});

describe('a catalog recipe', () => {
  const PHO = {
    provider: ExternalSource.Spoonacular,
    externalId: '999',
    name: 'Pho',
    imageUrl: null,
  };
  /** Pho as the API holds it once opened: no one in the app wrote it. */
  const pho = (catalog: CatalogFetchStatus = 'SYNCED') =>
    answerOf({ id: 'recipe-9', name: 'Pho', catalog }, { createdBy: null });
  /** The server opens Pho as `recipe`. */
  const opens = (server: EdgeServer, recipe = pho()) =>
    server.answers(OpenCatalogRecipeDocument, {
      upsertExternalRecipe: {
        __typename: 'UpsertExternalRecipePayload',
        recipe,
        created: true,
      },
    });
  const cannotOpen = (server: EdgeServer) =>
    server.fails(
      OpenCatalogRecipeDocument,
      new Error('Network request failed'),
    );

  it('shows its row while the API opens it, then reads the recipe it opened', async () => {
    const server = opens(new EdgeServer()).holds(OpenCatalogRecipeDocument);
    await openRecipe(
      { params: { catalog: PHO }, recipe: pho(), awaitRead: false },
      server,
    );
    await server.requested(OpenCatalogRecipeDocument);
    expect(screen.getAllByText('Pho').length).toBeGreaterThan(0);
    // Reviews belong to a recipe the API holds.
    expect(screen.queryByText(t('recipes.reviews'))).not.toBeOnTheScreen();

    await server.release(OpenCatalogRecipeDocument);
    // The open settles a few promise turns after its answer lands.
    await act(async () => undefined);

    // The open answers with the recipe, which the screen then reads by its id.
    expect(
      screen.getByText(t('labels.servingsCount', { count: 4 })),
    ).toBeTruthy();
    expect(server.requestsFor(OpenCatalogRecipeDocument)).toHaveLength(1);
  });

  it('says why it could not be opened', async () => {
    const server = cannotOpen(new EdgeServer());
    await openRecipe({ params: { catalog: PHO }, awaitRead: false }, server);
    await server.answered(OpenCatalogRecipeDocument);
    // The open settles a few promise turns after its answer lands.
    await act(async () => undefined);

    expect(screen.getByText(t('labels.tryAgain'))).toBeTruthy();
    expect(
      screen.queryByText(t('recipes.recipeNotFound')),
    ).not.toBeOnTheScreen();
  });

  it('reads the recipe this device opened before while the API opens it again', async () => {
    recordOpenedCatalogRecipe(PHO, 'recipe-9');
    const server = opens(new EdgeServer()).holds(OpenCatalogRecipeDocument);
    await openRecipe({ params: { catalog: PHO }, recipe: pho() }, server);

    expect(
      screen.getByText(t('labels.servingsCount', { count: 4 })),
    ).toBeTruthy();
  });

  it('reads the recipe this device opened before when the API cannot open it now', async () => {
    recordOpenedCatalogRecipe(PHO, 'recipe-9');
    const server = cannotOpen(new EdgeServer());
    await openRecipe({ params: { catalog: PHO }, recipe: pho() }, server);
    await server.answered(OpenCatalogRecipeDocument);
    await act(async () => undefined);

    expect(
      screen.getByText(t('labels.servingsCount', { count: 4 })),
    ).toBeTruthy();
    expect(screen.queryByText(t('labels.tryAgain'))).not.toBeOnTheScreen();
  });

  it("never reads another provider's recipe with the same id for it", async () => {
    recordOpenedCatalogRecipe(
      { provider: ExternalSource.Edamam, externalId: PHO.externalId },
      'recipe-9',
    );
    const server = opens(new EdgeServer()).holds(OpenCatalogRecipeDocument);
    await openRecipe(
      { params: { catalog: PHO }, recipe: pho(), awaitRead: false },
      server,
    );
    await server.requested(OpenCatalogRecipeDocument);

    // A recipe the device found would be read as the screen mounts.
    expect(server.requestsFor(GetRecipeDocument)).toEqual([]);
  });

  it("carries the row's photo into its hero while it opens", async () => {
    const server = opens(new EdgeServer()).holds(OpenCatalogRecipeDocument);
    await openRecipe(
      {
        params: {
          catalog: { ...PHO, imageUrl: 'https://img.example/pho.jpg' },
        },
        awaitRead: false,
      },
      server,
    );
    await server.requested(OpenCatalogRecipeDocument);

    expect(
      screen.UNSAFE_getByProps({ sharedTransitionTag: 'recipe-image-999' }),
    ).toBeTruthy();
  });

  it.each([
    [
      'saved, waits without being asked to save',
      true,
      'recipes.catalogPendingSavedSubtitle',
    ],
    ['not saved, asks to be saved', false, 'recipes.catalogPendingSubtitle'],
  ] as const)('not yet fetched and %s', async (_, isSaved, said) => {
    await openRecipe({
      recipe: answerOf({ catalog: 'PENDING' }, { createdBy: null }),
      saved: isSaved ? {} : null,
    });

    expect(screen.getByText(t(said))).toBeTruthy();
    // Only a whole recipe can be forked.
    expect(headerOffers(recipesTestIDs.forkButton)).toBe(false);
  });

  it.each([
    ['not yet fetched', 'PENDING'],
    ['its source could not find', 'NOT_FOUND'],
  ] as const)('is opened again on a pull while %s', async (_, catalog) => {
    const server = opens(new EdgeServer(), pho(catalog));
    await openRecipe(
      { params: { catalog: PHO }, recipe: pho(catalog), awaitRead: false },
      server,
    );
    await server.answered(OpenCatalogRecipeDocument);
    // The open settles a few promise turns after its answer lands.
    await act(async () => undefined);

    pull();

    await server.answered(OpenCatalogRecipeDocument, 2);
    await act(async () => undefined);
  });

  it('keeps one not yet fetched on screen when opening it again fails', async () => {
    const server = opens(new EdgeServer(), pho('PENDING'));
    await openRecipe(
      { params: { catalog: PHO }, recipe: pho('PENDING'), awaitRead: false },
      server,
    );
    await server.answered(OpenCatalogRecipeDocument);
    await act(async () => undefined);

    cannotOpen(server);
    pull();
    await server.answered(OpenCatalogRecipeDocument, 2);
    await act(async () => undefined);

    expect(screen.getByText(t('recipes.catalogPendingSubtitle'))).toBeTruthy();
    expect(screen.queryByText(t('labels.tryAgain'))).not.toBeOnTheScreen();
  });

  it('reads one opened by its id again on a pull, never opening it from its row', async () => {
    const server = await openRecipe({
      params: { recipeId: 'recipe-9', catalog: PHO },
      recipe: pho('PENDING'),
    });

    pull();
    await server.answered(GetRecipeDocument, 2);

    expect(server.requestsFor(OpenCatalogRecipeDocument)).toEqual([]);
  });
});
