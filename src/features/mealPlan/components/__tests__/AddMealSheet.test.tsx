'use no memo';
import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  answerReachAgain,
  reachRead,
  refuseReach,
} from '#/test-utils/builders/feed';
import { aPantry } from '#/test-utils/builders/pantry';
import { seedDevice } from '#/test-utils/builders/seed';
import { aHome } from '#/test-utils/builders/home';
import {
  aRecipe,
  aRecipeAnswer,
  noOtherRecipes,
  theSaves,
  type SaveSeed,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { kitTestIDs } from '#components/testIDs';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { Diet, ExternalSource } from '#graphql/generated/schemaTypes';
import {
  GetRecipeDocument,
  OpenCatalogRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  SearchRecipesConnectionDocument,
  type SearchRecipesConnectionQuery,
} from '#features/recipes/hooks/useRecipeSearch.generated';
import { RecipeDietaryAlertsDocument } from '#features/recipes/hooks/useRecipeDietaryAlerts.generated';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { MealTimesDocument } from '#features/mealPlan/hooks/useMealIsOver.generated';
import { useOpenedCatalogRecipesStore } from '#features/recipes/store/openedCatalogRecipes';
import { AddMealSheet } from '../AddMealSheet';

const t = translateIn('mealPlan');

/** Two saves the device holds, the newest first. */
const PASTA: SaveSeed = {
  recipeId: 'r1',
  savedAt: '2026-11-02T10:00:00.000Z',
  card: { name: 'Pasta Carbonara', servings: 4, totalTimeMinutes: 30 },
};
const SALAD: SaveSeed = {
  recipeId: 'r2',
  savedAt: '2026-11-01T10:00:00.000Z',
  card: { name: 'Chicken Salad', servings: 2, totalTimeMinutes: 15 },
};

type FoundNode =
  SearchRecipesConnectionQuery['searchRecipesConnection']['edges'][number]['node'];
type FoundRecipe = Omit<
  Extract<FoundNode, { __typename: 'Recipe' }>,
  '__typename'
>;
type FoundHit = Extract<FoundNode, { __typename: 'CatalogRecipeHit' }>;

const searchNode = (node: FoundRecipe | FoundHit): FoundNode =>
  '__typename' in node ? node : { __typename: 'Recipe', ...node };

/** The server answering every catalog search with `found`. */
const searching = (
  found: ReadonlyArray<FoundRecipe> | ReadonlyArray<FoundHit> = [],
) =>
  new EdgeServer().answers(SearchRecipesConnectionDocument, {
    searchRecipesConnection: {
      edges: found.map(node => ({ node: searchNode(node) })),
      isCatalogAvailable: true,
    },
  });

const defaultProps = {
  visible: true,
  onClose: jest.fn(),
  onAddRecipe: jest.fn(),
  onAddCustomMeal: jest.fn(),
};

/** The sheet over the saves given, its requests sent to `server`. */
function openSheet(
  ui: React.ReactElement = <AddMealSheet {...defaultProps} />,
  server: EdgeServer = searching(),
  saves: readonly SaveSeed[] = [PASTA, SALAD],
) {
  renderOnDevice(ui, { seed: [theSaves(...saves)], link: server.link });
  return server;
}

const searchField = () =>
  screen.getByPlaceholderText('Search recipes or add a custom meal...');

/** The person, on the test's clock. */
let user: ReturnType<typeof userEvent.setup>;

/** The field reports what was typed once typing has paused this long. */
const SEARCH_QUIET_MS = 500;

/** Types `text` and waits out the field's pause, so the sheet filters by it. */
const typeQuery = async (text: string) => {
  await user.type(searchField(), text);
  act(() => jest.advanceTimersByTime(SEARCH_QUIET_MS));
};

/** Types `text` and presses the keyboard's Search. */
const typeAndSearch = (text: string) =>
  user.type(searchField(), text, { submitEditing: true });

/** A button, by what it is called. */
const button = (name: string) => screen.getByRole('button', { name });

/** What the open preview's add is called, for the recipe it shows. */
const previewAdd = (name: string) => t('labels.addNamed', { name });

beforeEach(() => {
  jest.useFakeTimers();
  user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AddMealSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('your saved recipes', () => {
    it('are said to be none once the ones they wrote are read too', () => {
      renderOnDevice(<AddMealSheet {...defaultProps} />, {
        seed: [anAccount({ id: 'user-1' }), theSaves()],
        link: searching().link,
      });
      expect(screen.getByTestId(kitTestIDs.stateLoading)).toBeVisible();
      expect(screen.queryByText(t('addMealSheet.noSavedRecipes'))).toBeNull();
      expect(screen.queryByText(t('addMealSheet.typeANameInstead'))).toBeNull();

      act(() => {
        seedDevice(noOtherRecipes());
      });

      expect(screen.getByText(t('addMealSheet.noSavedRecipes'))).toBeVisible();
      expect(
        screen.getByText(t('addMealSheet.typeANameInstead')),
      ).toBeVisible();
      expect(screen.queryByTestId(kitTestIDs.stateLoading)).toBeNull();
    });

    it('could not be read when the ones they wrote were not, until a retry', async () => {
      const server = searching();
      refuseReach(server);
      renderOnDevice(<AddMealSheet {...defaultProps} />, {
        seed: [anAccount({ id: 'user-1' }), theSaves()],
        link: server.link,
        feed: true,
      });
      await act(() => reachRead(server));

      expect(screen.getByTestId(kitTestIDs.stateError)).toBeVisible();
      expect(screen.queryByText(t('addMealSheet.noSavedRecipes'))).toBeNull();

      answerReachAgain(server);
      await user.press(button(t('labels.tryAgain')));
      await act(() => reachRead(server, 2));

      expect(screen.getByText(t('addMealSheet.noSavedRecipes'))).toBeVisible();
    });

    it('are followed by the ones they wrote, found by name too', async () => {
      const mine = { id: 'user-1', name: 'Sam' };
      renderOnDevice(<AddMealSheet {...defaultProps} />, {
        seed: [anAccount({ id: mine.id }), theSaves(PASTA)],
        link: searching().link,
      });
      // Theirs are still to be read.
      expect(screen.getByText('Pasta Carbonara')).toBeVisible();
      expect(screen.queryByTestId(kitTestIDs.stateLoading)).toBeNull();

      act(() =>
        seedDevice(
          aRecipe({ id: 'own-1', name: 'Milk rice', author: mine }),
          aRecipe({
            id: PASTA.recipeId,
            name: 'Pasta Carbonara',
            author: mine,
          }),
        ),
      );

      expect(screen.getAllByText('Pasta Carbonara')).toHaveLength(1);
      expect(screen.getByText('Milk rice')).toBeVisible();

      await typeQuery('milk');

      expect(screen.getByText('Milk rice')).toBeVisible();
      expect(screen.queryByText('Pasta Carbonara')).toBeNull();
    });

    afterEach(() => {
      useStore.setState({ user: null, isOnline: true, apiReachable: null });
    });

    it('are unavailable offline before the device holds them, never "none"', () => {
      useStore.setState({
        user: {
          id: 'user-1',
          email: null,
          isEmailVerified: true,
          isOnboarded: true,
        },
        isOnline: false,
        apiReachable: null,
      });
      renderOnDevice(<AddMealSheet {...defaultProps} />, {
        link: searching().link,
      });

      expect(screen.getByText(t('errors.notAvailableOffline'))).toBeVisible();
      expect(
        screen.queryByText(t('addMealSheet.noSavedRecipes')),
      ).not.toBeOnTheScreen();
    });
  });

  describe('the meal it plans', () => {
    const MEAL_TIMES = [
      { mealType: 'BREAKFAST' as const, time: '08:00' },
      { mealType: 'BRUNCH' as const, time: null },
      { mealType: 'LUNCH' as const, time: '12:30' },
      { mealType: 'SNACK' as const, time: null },
      { mealType: 'DINNER' as const, time: '18:30' },
      { mealType: 'DESSERT' as const, time: null },
    ];

    it.each([
      [9, 'BREAKFAST'],
      [14, 'LUNCH'],
      [21, 'DINNER'],
    ] as const)(
      'at %i:00 is the meal of that part of the day',
      async (hour, meal) => {
        jest.setSystemTime(new Date(2026, 11, 1, hour));
        const server = searching().answers(MealTimesDocument, {
          me: { id: 'user-1', mealTimes: MEAL_TIMES },
        });
        openSheet(undefined, server);
        await act(() => server.answered(MealTimesDocument));

        await user.press(button('Quick add Pasta Carbonara'));

        expect(defaultProps.onAddRecipe).toHaveBeenCalledWith('r1', meal);
      },
    );

    it('is the one asked for, whatever the hour', async () => {
      jest.setSystemTime(new Date(2026, 11, 1, 9));
      const server = searching().answers(MealTimesDocument, {
        me: { id: 'user-1', mealTimes: MEAL_TIMES },
      });
      openSheet(
        <AddMealSheet {...defaultProps} initialMealType="DESSERT" />,
        server,
      );
      await act(() => server.answered(MealTimesDocument));

      await user.press(button('Quick add Pasta Carbonara'));

      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith('r1', 'DESSERT');
    });
  });

  it('stops the search at the longest query the API takes', async () => {
    openSheet();

    await user.type(searchField(), 'a'.repeat(201));

    expect(searchField()).toHaveDisplayValue('a'.repeat(200));
  });

  it('shows its title and every meal type', () => {
    openSheet();
    expect(screen.getByText('Add a meal')).toBeVisible();
    expect(screen.getByText('Breakfast')).toBeVisible();
    expect(screen.getByText('Lunch')).toBeVisible();
    expect(screen.getByText('Dinner')).toBeVisible();
    expect(screen.getByText('Snack')).toBeVisible();
    expect(screen.getByText('Brunch')).toBeVisible();
    expect(screen.getByText('Dessert')).toBeVisible();
  });

  it('renders recipe servings and time metadata', () => {
    openSheet();
    expect(screen.getByText(/30 min • 4 servings/)).toBeVisible();
    expect(screen.getByText(/15 min • 2 servings/)).toBeVisible();
  });

  it('leaves an unpublished recipe out of the picker, searching included', async () => {
    openSheet(undefined, undefined, [
      PASTA,
      SALAD,
      { recipeId: 'r-gone', card: null },
    ]);

    await typeQuery('Pasta');

    expect(screen.getByText('Pasta Carbonara')).toBeVisible();
    expect(screen.queryByText('Chicken Salad')).not.toBeOnTheScreen();
  });

  it('shows custom meal option when search query has text', async () => {
    openSheet();
    await typeQuery('Tacos');
    expect(screen.getByText(/Add "Tacos" as custom meal/)).toBeVisible();
  });

  it('keeps "Your recipes" section header while searching with matches', async () => {
    openSheet();
    expect(screen.getByText('Your recipes')).toBeVisible();
    await typeQuery('Pasta');
    // The header labels the saved-recipe matches, separating them from the
    // API results rendered below.
    expect(screen.getByText('Your recipes')).toBeVisible();
  });

  it('drops "Your recipes" section header when no saved recipe matches', async () => {
    openSheet();
    expect(screen.getByText('Your recipes')).toBeVisible();
    await typeQuery('zzz');
    expect(screen.queryByText('Your recipes')).not.toBeOnTheScreen();
  });

  it('narrows the saved-recipe rows to search matches', async () => {
    openSheet();
    expect(screen.getByText('Pasta Carbonara')).toBeVisible();
    expect(screen.getByText('Chicken Salad')).toBeVisible();

    await typeQuery('pasta');

    // Matching is case-insensitive and drops non-matching rows from the list
    // itself, rather than rendering them as empty cells.
    expect(screen.getByText('Pasta Carbonara')).toBeVisible();
    expect(screen.queryByText('Chicken Salad')).not.toBeOnTheScreen();
  });

  it('shows the no-results message once the catalog search settles empty', async () => {
    const server = openSheet();
    await typeQuery('zzz');

    expect(screen.queryByText('Pasta Carbonara')).not.toBeOnTheScreen();
    expect(screen.queryByText('Chicken Salad')).not.toBeOnTheScreen();
    expect(
      screen.queryByText('No recipes match your search'),
    ).not.toBeOnTheScreen();

    await user.press(button('Search all recipes for "zzz"'));

    await server.answered(SearchRecipesConnectionDocument);
    expect(server.requestsFor(SearchRecipesConnectionDocument)).toHaveLength(1);
    expect(screen.getByText('No recipes match your search')).toBeVisible();
  });

  describe('offline', () => {
    beforeEach(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    afterEach(() => {
      useStore.setState({ isOnline: true, apiReachable: null });
    });

    it('offers no catalog search, and says a wider one needs a connection', async () => {
      openSheet();
      await typeQuery('zzz');

      expect(
        screen.queryByText('Search all recipes for "zzz"'),
      ).not.toBeOnTheScreen();
      expect(
        screen.queryByText('No recipes match your search'),
      ).not.toBeOnTheScreen();
      expect(
        screen.getByText(t('empty.noHeldMatchFor', { query: 'zzz' })),
      ).toBeVisible();
      expect(
        screen.getByText(t('empty.widerSearchNeedsConnection')),
      ).toBeVisible();
    });

    it('keeps the matches it holds, and says the rest needs a connection', async () => {
      openSheet();
      await typeQuery('pasta');

      expect(screen.getByText('Pasta Carbonara')).toBeVisible();
      expect(
        screen.getByText(t('errors.offlineSearchUnavailable')),
      ).toBeVisible();
    });
  });

  it('keeps the matches it holds without an account, and says the rest needs one', async () => {
    openSheet();
    act(() =>
      seedDevice(
        aRecipe({ id: PASTA.recipeId, name: 'Pasta Carbonara' }),
        aDeviceProfile(),
      ),
    );
    await typeQuery('pasta');

    expect(screen.getByText('Pasta Carbonara')).toBeVisible();
    expect(screen.getByText(t('errors.searchNeedsAccount'))).toBeVisible();
  });

  it('asks the catalog only when Search is pressed, never while typing', async () => {
    const server = openSheet();

    await typeQuery('Lasagna');
    expect(button('Search all recipes for "Lasagna"')).toBeVisible();
    expect(server.requestsFor(SearchRecipesConnectionDocument)).toEqual([]);

    // The keyboard's Search, which `userEvent` sends only at the end of typing.
    fireEvent(searchField(), 'submitEditing');

    await server.answered(SearchRecipesConnectionDocument);
    expect(server.requestsFor(SearchRecipesConnectionDocument)).toEqual([
      expect.objectContaining({ query: 'Lasagna' }),
    ]);
    expect(
      screen.queryByText('Search all recipes for "Lasagna"'),
    ).not.toBeOnTheScreen();
  });

  describe('a saved recipe', () => {
    it('is planned by its +, and the sheet closes', async () => {
      openSheet();
      await user.press(button('Quick add Pasta Carbonara'));

      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith(
        'r1',
        expect.anything(),
      );
      expect(defaultProps.onClose).toHaveBeenCalled();
    });

    it('opens its preview on a tap, and plans nothing', async () => {
      openSheet();
      await user.press(screen.getByText('Pasta Carbonara'));

      expect(button(previewAdd('Pasta Carbonara'))).toBeVisible();
      expect(defaultProps.onAddRecipe).not.toHaveBeenCalled();
      expect(defaultProps.onClose).not.toHaveBeenCalled();
    });

    it('is planned from its preview, on the meal picked', async () => {
      openSheet(<AddMealSheet {...defaultProps} initialMealType="LUNCH" />);
      await user.press(screen.getByText('Pasta Carbonara'));
      await user.press(button(previewAdd('Pasta Carbonara')));

      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith('r1', 'LUNCH');
      expect(defaultProps.onClose).toHaveBeenCalled();
    });

    it('says in its preview whom a flagged ingredient concerns, and plans nothing', async () => {
      const server = searching()
        .answers(
          GetRecipeDocument,
          aRecipeAnswer({
            id: 'r1',
            name: 'Pasta Carbonara',
            lines: [{ id: 'line-1', name: 'peanuts' }],
          }),
        )
        .answers(RecipeDietaryAlertsDocument, {
          recipe: {
            id: 'r1',
            ingredientsConnection: {
              edges: [
                {
                  node: {
                    id: 'line-1',
                    dietaryAlerts: [
                      {
                        state: 'CONTAINS',
                        membership: { id: 'member-h1-user-2' },
                        restriction: {
                          id: 'allergy',
                          intolerance: 'PEANUT',
                          severity: 'ALLERGY',
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        });
      renderOnDevice(<AddMealSheet {...defaultProps} />, {
        seed: [
          aHome({ id: 'h1', members: [{ userId: 'user-2', name: 'Ana' }] }),
          aPantry({ id: 'p1', homeId: 'h1', selected: true }),
          theSaves(PASTA),
        ],
        link: server.link,
      });
      await user.press(screen.getByText('Pasta Carbonara'));
      await server.answered(RecipeDietaryAlertsDocument);
      await user.press(screen.getByTestId(recipesTestIDs.ingredientTile(0)));

      expect(screen.getByText('Ana')).toBeOnTheScreen();
      expect(defaultProps.onAddRecipe).not.toHaveBeenCalled();
    });

    it('leaves the search as it was when the preview goes back', async () => {
      openSheet();
      await typeQuery('pasta');
      await user.press(screen.getByText('Pasta Carbonara'));
      await user.press(button(t('labels.goBack')));

      expect(
        screen.queryByRole('button', { name: previewAdd('Pasta Carbonara') }),
      ).not.toBeOnTheScreen();
      expect(screen.getAllByText('Pasta Carbonara')).not.toHaveLength(0);
      expect(screen.queryByText('Chicken Salad')).not.toBeOnTheScreen();
      expect(defaultProps.onClose).not.toHaveBeenCalled();
    });
  });

  describe('a catalog result', () => {
    // An open records its id, which a later test would otherwise inherit.
    beforeEach(() => {
      useOpenedCatalogRecipesStore.setState({ recipeIds: {} });
    });

    const lasagna: FoundHit = {
      __typename: 'CatalogRecipeHit',
      provider: ExternalSource.Spoonacular,
      providerRecipeId: '42',
      name: 'Lasagna',
      imageUrl: 'https://img.spoonacular.com/recipes/42-312x231.jpg',
      servings: 6,
      totalTimeMinutes: 45,
      diets: [],
      freeOf: [],
      likes: 3,
    };

    /** Its open, answered as the API made it `recipe-42`. */
    const opening = () =>
      searching([lasagna]).answers(OpenCatalogRecipeDocument, {
        upsertExternalRecipe: {
          __typename: 'UpsertExternalRecipePayload',
          recipe: { id: 'recipe-42' },
        },
      });

    const searchLasagna = async (server: EdgeServer) => {
      openSheet(undefined, server);
      await typeAndSearch('Lasagna');
      await server.answered(SearchRecipesConnectionDocument);
    };

    it('is opened through the API by its provider and id, then planned', async () => {
      const server = opening();
      await searchLasagna(server);
      await user.press(button('Quick add Lasagna'));

      await server.answered(OpenCatalogRecipeDocument);
      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith(
        'recipe-42',
        expect.anything(),
      );
      expect(server.requestsFor(OpenCatalogRecipeDocument)).toEqual([
        expect.objectContaining({
          input: {
            source: ExternalSource.Spoonacular,
            externalId: '42',
            name: 'Lasagna',
          },
        }),
      ]);
    });

    // The preview opens it to show it; its add plans the id that open
    // recorded, with no second open.
    it('opens its preview on a tap, planning nothing until its add, by the id its open recorded', async () => {
      const server = opening();
      await searchLasagna(server);
      await user.press(screen.getByText('Lasagna'));
      await server.answered(OpenCatalogRecipeDocument);

      expect(button(previewAdd('Lasagna'))).toBeVisible();
      expect(defaultProps.onAddRecipe).not.toHaveBeenCalled();

      await user.press(button(previewAdd('Lasagna')));

      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith(
        'recipe-42',
        expect.anything(),
      );
      expect(server.requestsFor(OpenCatalogRecipeDocument)).toHaveLength(1);
    });

    it('stays open with the reason when the API cannot open it', async () => {
      const server = searching([lasagna]).answers(OpenCatalogRecipeDocument, {
        upsertExternalRecipe: { __typename: 'NotFoundError' },
      });
      await searchLasagna(server);
      await user.press(button('Quick add Lasagna'));

      await server.answered(OpenCatalogRecipeDocument);
      expect(toastService.error).toHaveBeenCalledWith('Recipe not found');
      expect(defaultProps.onAddRecipe).not.toHaveBeenCalled();
      expect(defaultProps.onClose).not.toHaveBeenCalled();
    });
  });

  describe('a recipe the API holds', () => {
    const held = (id: string, name: string): FoundRecipe => ({
      version: 1,
      id,
      name,
      imageUrl: null,
      servings: 4,
      totalTimeMinutes: 20,
      diets: [Diet.Vegetarian],
      freeOf: [],
    });

    it('is planned by its id, with no open', async () => {
      const server = openSheet(undefined, searching([held('r9', 'Beef Stew')]));
      await typeAndSearch('Stew');
      await server.answered(SearchRecipesConnectionDocument);
      await user.press(button('Quick add Beef Stew'));

      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith(
        'r9',
        expect.anything(),
      );
      expect(server.requestsFor(OpenCatalogRecipeDocument)).toEqual([]);
    });

    it('is listed once when it is also saved', async () => {
      const server = openSheet(
        undefined,
        searching([held('r1', 'Pasta Carbonara'), held('r10', 'Pasta Bake')]),
      );
      await typeAndSearch('Pasta');

      await server.answered(SearchRecipesConnectionDocument);
      expect(screen.getByText('Pasta Bake')).toBeVisible();
      expect(screen.getAllByText('Pasta Carbonara')).toHaveLength(1);
    });

    it('is listed once when it is saved but its name does not hold the search', async () => {
      const server = openSheet(
        undefined,
        searching([held('r2', 'Chicken Salad')]),
      );
      await typeAndSearch('chiken');

      await server.answered(SearchRecipesConnectionDocument);
      expect(screen.getByText('Chicken Salad')).toBeVisible();
      expect(screen.getAllByText('Chicken Salad')).toHaveLength(1);
    });
  });
});
