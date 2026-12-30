import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { StackActions } from '@react-navigation/native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, type PantryItemSeed } from '#/test-utils/builders/pantry';
import {
  aRecipe,
  aRemovedRecipe,
  theSaves,
  type SaveSeed,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { kitTestIDs } from '#components/testIDs';
import { Diet } from '#graphql/generated/schemaTypes';
import { RemoveRecipeFromFavoritesDocument } from '#features/recipes/graphql/recipe.generated';
import { SavedRecipeMatchesDocument } from '#features/recipes/offline/recipeMatches.generated';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { translateIn, type TranslationKey } from '#i18n';
import { navigationRef } from '#services/NavigationService';
import { useStore } from '#store';
import { recipeDetailScreens } from '../registration';

const t = translateIn('recipes');

/** Saves of recipes the device does not hold, listed from their cards. */
const APPLE: SaveSeed = {
  recipeId: 'recipe-apple',
  folder: 'Weeknights',
  tags: ['Quick'],
  savedAt: '2026-11-03T10:00:00.000Z',
  card: { name: 'Apple pie', description: 'A crumble top' },
};
const BANANA: SaveSeed = {
  recipeId: 'recipe-banana',
  folder: null,
  tags: ['Vegan'],
  savedAt: '2026-11-02T10:00:00.000Z',
  card: { name: 'Banana bread' },
};
const CARROT: SaveSeed = {
  recipeId: 'recipe-carrot',
  folder: 'Weeknights',
  tags: ['Party'],
  savedAt: '2026-11-01T10:00:00.000Z',
  card: { name: 'Carrot cake' },
};

function openSaved(seed: Seed[], server = new EdgeServer()) {
  renderScreenOnDevice(
    recipeDetailScreens.SavedRecipes,
    { name: 'SavedRecipes' },
    {
      screens: { RecipeDetail: standIn },
      seed: [anAccount({ id: 'user-1' }), ...seed],
      link: server.link,
    },
  );
  return server;
}

const tab = (id: string) =>
  screen.getByTestId(
    kitTestIDs.filterTab(recipesTestIDs.savedRecipesFilterTabPrefix, id),
  );

const search = async (term: string) => {
  const user = userEvent.setup();
  const field = screen.getByPlaceholderText(
    t('recipes.savedRecipesSearchPlaceholder'),
  );
  await user.clear(field);
  await user.type(field, term);
};

/** The recipes the list shows, by name, in its order. */
const shown = () =>
  screen
    .queryAllByLabelText(/^(Apple pie|Banana bread|Carrot cake|Leek soup)$/)
    .map(card => String(card.props.accessibilityLabel));

/** Pulls a card and takes it off the saved list. */
const remove = (name: string) =>
  fireEvent(
    screen.getByLabelText(new RegExp(`^${name}`)),
    'accessibilityAction',
    { nativeEvent: { actionName: 'delete' } },
  );

const goOffline = () =>
  useStore.setState({ isOnline: false, apiReachable: null });

/** Signed in on a device that has not read the account, so holds no save. */
const signedInUnread = () => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: null,
      isEmailVerified: true,
      isOnboarded: true,
    },
  });
  renderScreenOnDevice(recipeDetailScreens.SavedRecipes, {
    name: 'SavedRecipes',
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

afterEach(() => {
  useStore.setState({ user: null, isOnline: true, apiReachable: null });
});

describe('the saved list', () => {
  it('shows each saved recipe newest first, from its card, and opens one', async () => {
    openSaved([theSaves(CARROT, APPLE, BANANA)]);

    expect(shown()).toEqual(['Apple pie', 'Banana bread', 'Carrot cake']);
    expect(screen.getAllByText(/4 servings/)).toHaveLength(3);
    await userEvent.setup().press(screen.getByLabelText('Apple pie'));

    expect(
      screen.getByText(
        standInText('RecipeDetail', { recipeId: 'recipe-apple' }),
      ),
    ).toBeVisible();
  });

  it('shows a held recipe as the device holds it, and none the device removed', () => {
    openSaved([
      aRecipe({ id: 'recipe-leek', name: 'Leek soup' }),
      aRemovedRecipe('recipe-carrot'),
      theSaves(
        {
          recipeId: 'recipe-leek',
          savedAt: '2026-11-04T10:00:00.000Z',
          card: { name: 'Old name' },
        },
        CARROT,
        BANANA,
      ),
    ]);

    expect(shown()).toEqual(['Leek soup', 'Banana bread']);
    expect(screen.queryByLabelText('Old name')).toBeNull();
  });

  it('keeps an unpublished recipe listed, as gone and removable', async () => {
    const server = openSaved([
      theSaves({ recipeId: 'recipe-gone', card: null }),
    ]);

    expect(screen.getByText(t('errors.resourceGone'))).toBeOnTheScreen();
    expect(screen.queryByText(/servings/)).toBeNull();
    remove(t('errors.resourceGone'));
    await server.receives(RemoveRecipeFromFavoritesDocument);

    expect(server.requestsFor(RemoveRecipeFromFavoritesDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ recipeId: 'recipe-gone' }),
      }),
    ]);
  });

  it('takes one off at once, and sends its removal', async () => {
    const server = openSaved([theSaves(APPLE)]);

    remove('Apple pie');
    await server.receives(RemoveRecipeFromFavoritesDocument);

    expect(shown()).toEqual([]);
    expect(server.requestsFor(RemoveRecipeFromFavoritesDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ recipeId: 'recipe-apple' }),
      }),
    ]);
  });

  it('lists offline from the saves the device holds', () => {
    goOffline();
    openSaved([theSaves(APPLE, BANANA)]);

    expect(shown()).toEqual(['Apple pie', 'Banana bread']);
  });

  it('waits for the account while it is not held', () => {
    signedInUnread();

    expect(screen.getByTestId(kitTestIDs.stateLoading)).toBeOnTheScreen();
  });

  it('says offline, never that none are saved, while the device holds none', () => {
    goOffline();
    signedInUnread();

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeOnTheScreen();
    expect(
      screen.queryByText(t('recipes.savedRecipesEmptyTitle')),
    ).not.toBeOnTheScreen();
  });

  it('says none are saved once the account is held with none', () => {
    openSaved([theSaves()]);

    expect(screen.getByText(t('recipes.savedRecipesEmptyTitle'))).toBeTruthy();
  });

  it('reads nothing signed out, and says none are saved', () => {
    renderScreenOnDevice(recipeDetailScreens.SavedRecipes, {
      name: 'SavedRecipes',
    });

    expect(screen.getByText(t('recipes.savedRecipesEmptyTitle'))).toBeTruthy();
    expect(screen.queryByText(t('dataState.errorTitle'))).not.toBeOnTheScreen();
  });
});

describe('nothing saved', () => {
  it.each<[string, Seed[], TranslationKey<'recipes'>]>([
    ['points at recipe search', [], 'recipes.savedRecipesEmptyDescription'],
    [
      'points at the person’s own recipes without an account',
      [aDeviceProfile({ id: 'user-1' })],
      'recipes.savedRecipesEmptyWithoutAccount',
    ],
  ])('%s', (_what, who, description) => {
    openSaved([theSaves(), ...who]);

    expect(screen.getByText(t(description))).toBeVisible();
  });
});

describe('a search', () => {
  it('finds a recipe by its name or its description', async () => {
    openSaved([theSaves(APPLE, BANANA, CARROT)]);

    await search('carrot');
    expect(shown()).toEqual(['Carrot cake']);

    await search('crumble');
    expect(shown()).toEqual(['Apple pie']);
  });

  it('names what it looked for when nothing matches', async () => {
    openSaved([theSaves(APPLE, BANANA)]);

    await search('lasagna');

    expect(
      screen.getByText(t('empty.noResultsFor', { query: 'lasagna' })),
    ).toBeTruthy();
  });
});

describe('the folder filter', () => {
  it('shows the picked folder, names it, and clears with All', async () => {
    openSaved([theSaves(APPLE, BANANA, CARROT)]);
    const user = userEvent.setup();
    expect(tab('all')).toBeSelected();
    expect(tab('folder')).not.toBeSelected();

    await user.press(tab('folder'));
    await user.press(screen.getByRole('button', { name: 'Weeknights' }));

    expect(shown()).toEqual(['Apple pie', 'Carrot cake']);
    expect(within(tab('folder')).getByText('Weeknights')).toBeTruthy();
    expect(tab('folder')).toBeSelected();
    expect(tab('all')).not.toBeSelected();

    await user.press(tab('all'));
    expect(shown()).toEqual(['Apple pie', 'Banana bread', 'Carrot cake']);
  });

  it('clears the search with the rest', async () => {
    openSaved([theSaves(APPLE, BANANA)]);
    const user = userEvent.setup();
    await search('pie');
    await user.press(tab('folder'));
    await user.press(screen.getByRole('button', { name: 'Weeknights' }));

    await user.press(tab('all'));

    expect(
      screen.getByPlaceholderText(t('recipes.savedRecipesSearchPlaceholder'))
        .props.value,
    ).toBe('');
    expect(shown()).toEqual(['Apple pie', 'Banana bread']);
  });
});

describe('the tag filter', () => {
  it('is not offered while no save carries a tag', () => {
    openSaved([theSaves({ recipeId: 'recipe-rice', card: { name: 'Rice' } })]);

    expect(
      screen.queryByTestId(
        kitTestIDs.filterTab(
          recipesTestIDs.savedRecipesFilterTabPrefix,
          'tags',
        ),
      ),
    ).not.toBeOnTheScreen();
  });

  it('offers every tag the saves carry, and shows recipes with any picked', async () => {
    openSaved([theSaves(APPLE, BANANA, CARROT)]);
    const user = userEvent.setup();

    await user.press(tab('tags'));
    await user.press(screen.getByRole('checkbox', { name: 'Party' }));
    await user.press(screen.getByRole('checkbox', { name: 'Vegan' }));

    expect(shown()).toEqual(['Banana bread', 'Carrot cake']);
    expect(
      within(tab('tags')).getByText(t('recipes.tagCount', { count: 2 })),
    ).toBeTruthy();
  });
});

/** What the server says a pantry covers of a recipe, by ingredient name. */
interface Judged {
  short?: readonly Line[];
  unsure?: readonly Line[];
  expired?: readonly Line[];
  basics?: readonly Line[];
  breaksDiet?: boolean;
}

/** By recipe; null for one it could not judge. */
type Library = Record<string, Judged | null>;

/** One of a recipe's ingredient lines, of the item it names unless told. */
type Line = string | { name: string; item: string | null };

const lines = (stated: readonly Line[] = []) =>
  stated.map(line => {
    const { name, item } =
      typeof line === 'string' ? { name: line, item: line } : line;
    return {
      id: `line-${name}`,
      name,
      item: item === null ? null : { id: item, version: 1 },
    };
  });

const matchOf = (judged: Judged, servings: number) => ({
  servingsToCook: servings,
  shortIngredients: lines(judged.short),
  uncertainIngredients: lines(judged.unsure),
  expiredIngredients: lines(judged.expired),
  untrackedBasics: lines(judged.basics),
  hasDietaryConflict: judged.breaksDiet ?? false,
});

/** Answers the library `size` saves a page, each recipe stated to serve four. */
const judges = (
  server: EdgeServer,
  library: (asked: { pantryId: string; servings: number }) => Library,
  size = 100,
) =>
  server.answersFrom(SavedRecipeMatchesDocument, variables => {
    const servings = Number(variables.servingsToCook ?? 4);
    const all = Object.entries(
      library({ pantryId: String(variables.pantryId), servings }),
    );
    const from = Number(variables.after ?? 0);
    return {
      me: {
        id: 'user-1',
        savedRecipesConnection: {
          edges: all.slice(from, from + size).map(([id, judged]) => ({
            node: {
              id: `save-${id}`,
              recipe: {
                id,
                pantryMatch: judged && matchOf(judged, servings),
              },
            },
          })),
          pageInfo: {
            hasNextPage: from + size < all.length,
            endCursor: String(from + size),
          },
        },
      },
    };
  });

const kitchenWith = (quantity: number): Seed =>
  aPantry({
    id: 'pantry-1',
    name: 'Kitchen',
    homeId: 'home-1',
    selected: true,
    items: [{ id: 'eggs', name: 'Eggs', quantity }],
  });

const KITCHEN_HOME = { id: 'home-1', pantries: ['pantry-1', 'pantry-2'] };

const HOME: Seed[] = [
  aHome(KITCHEN_HOME),
  aPantry({ id: 'pantry-2', name: 'Cabin', homeId: 'home-1' }),
  kitchenWith(2),
];

describe('the pantry filter', () => {
  const openWithPantry = (
    saves: readonly SaveSeed[],
    server: EdgeServer,
    buildFlags = { savedRecipeMatching: true },
    held: readonly Seed[] = [],
  ) => {
    useStore.setState({ selectedHomeId: 'home-1' });
    renderScreenOnDevice(
      recipeDetailScreens.SavedRecipes,
      { name: 'SavedRecipes' },
      {
        screens: { RecipeDetail: standIn },
        seed: [
          anAccount({ id: 'user-1' }),
          ...HOME,
          ...held,
          theSaves(...saves),
        ],
        link: server.link,
        buildFlags,
      },
    );
    return userEvent.setup();
  };

  /** The recipes listed, whatever their cards say beside the name. */
  const listed = () =>
    screen
      .queryAllByLabelText(/^(Apple pie|Banana bread|Carrot cake|Recipe \d+)/)
      .map(card => String(card.props.accessibilityLabel).split(',')[0]);

  const card = (name: string) => screen.getByLabelText(new RegExp(`^${name}`));

  const answered = (server: EdgeServer, nth = 1) =>
    server.answered(SavedRecipeMatchesDocument, nth);

  afterEach(() => {
    useStore.setState({ selectedHomeId: null, selectedPantryId: null });
  });

  it('is not offered, and asks nothing, with the build flag off', async () => {
    const server = judges(new EdgeServer(), () => ({}));
    openWithPantry([APPLE], server, { savedRecipeMatching: false });

    expect(screen.queryByText(t('recipes.canMake'))).toBeNull();
    expect(listed()).toEqual(['Apple pie']);
    expect(server.requestsFor(SavedRecipeMatchesDocument)).toEqual([]);
  });

  it('says on each card what the pantry holds, and narrows to what can be made, then to what is missing one or two', async () => {
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': { basics: ['Salt'] },
      // An ingredient on two lines is one to buy, or to check.
      // The recipe has lost its water since it was judged.
      'recipe-banana': {
        short: ['Eggs', 'Milk', { name: 'eggs, beaten', item: 'Eggs' }],
        basics: ['Salt', 'Water'],
      },
      'recipe-carrot': {
        expired: [
          { name: 'Cream', item: null },
          { name: 'cream', item: null },
          { name: 'Crème fraîche', item: null },
          { name: 'creme fraiche', item: null },
        ],
      },
    }));
    const required = ['Eggs', 'Milk', 'eggs, beaten', 'Flour', 'Salt'].map(
      name => ({ id: `line-${name}`, name }),
    );
    const user = openWithPantry([APPLE, BANANA, CARROT], server, undefined, [
      aRecipe({
        id: 'recipe-banana',
        name: 'Banana bread',
        lines: [
          ...required,
          { id: 'line-Nuts', name: 'Nuts', isOptional: true },
        ],
      }),
    ]);
    await answered(server);

    expect(listed()).toEqual(['Apple pie', 'Banana bread', 'Carrot cake']);
    expect(card('Banana bread')).toHaveAccessibleName(
      /1 of 3 ingredients in your pantry, 2 to buy$/,
    );
    const matchedAgainst = t('recipes.matchedAtOwnServings', {
      pantry: 'Kitchen',
    });
    expect(screen.queryByText(matchedAgainst)).toBeNull();

    await user.press(tab('canMake'));
    expect(listed()).toEqual(['Apple pie']);
    expect(tab('canMake')).toBeSelected();
    expect(screen.getByText(matchedAgainst)).toBeVisible();
    // A basic nobody entered is assumed, and never named.
    expect(card('Apple pie')).not.toHaveAccessibleName(/Salt/);
    expect(
      screen.getByText(
        t('recipes.moreToCheck', { count: 1, all: t('labels.all') }),
      ),
    ).toBeVisible();

    await user.press(tab('missingFew'));
    expect(listed()).toEqual(['Banana bread']);
    expect(card('Banana bread')).toHaveAccessibleName(
      /To buy: Eggs, Milk, .*1 of 3 ingredients in your pantry, 2 to buy$/,
    );

    await user.press(tab('all'));
    expect(listed()).toEqual(['Apple pie', 'Banana bread', 'Carrot cake']);
    expect(
      screen.getByText(
        t('recipes.pastItsDate', { names: 'Cream, Crème fraîche' }),
      ),
    ).toBeVisible();
    // Every mode reads the one answer.
    expect(server.requestsFor(SavedRecipeMatchesDocument)).toHaveLength(1);
  });

  it('opens on the next visit with what it was last told by the same diets, until it is told again', async () => {
    let short = ['Eggs'];
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': { short },
    }));
    openWithPantry([APPLE], server);
    await answered(server);

    short = ['Milk'];
    server.holds(SavedRecipeMatchesDocument);
    const replaceWith = (name: 'RecipeDetail' | 'SavedRecipes') =>
      act(async () =>
        navigationRef.dispatch(
          StackActions.replace(name, { recipeId: 'recipe-apple' }),
        ),
      );
    await replaceWith('RecipeDetail');
    expect(listed()).toEqual([]);
    await replaceWith('SavedRecipes');
    await server.receives(SavedRecipeMatchesDocument, 2);
    expect(card('Apple pie')).toHaveAccessibleName(/To buy: Eggs/);

    await server.release(SavedRecipeMatchesDocument);
    await answered(server, 2);
    expect(card('Apple pie')).toHaveAccessibleName(/To buy: Milk/);

    await replaceWith('RecipeDetail');
    await act(async () =>
      seedDevice(
        anAccount({
          id: 'user-1',
          restrictions: [{ id: 'diet-vegan', diet: Diet.Vegan }],
        }),
      ),
    );
    server.holds(SavedRecipeMatchesDocument);
    await replaceWith('SavedRecipes');
    await server.receives(SavedRecipeMatchesDocument, 3);
    expect(card('Apple pie')).not.toHaveAccessibleName(/To buy/);
  });

  it('keeps the folder and the search when the mode is turned off', async () => {
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': {},
      'recipe-banana': {},
      'recipe-carrot': { short: ['Carrots'] },
    }));
    const user = openWithPantry([APPLE, BANANA, CARROT], server);
    await user.press(tab('folder'));
    await user.press(screen.getByRole('button', { name: 'Weeknights' }));
    await user.press(tab('canMake'));
    await answered(server);
    expect(listed()).toEqual(['Apple pie']);

    await user.press(tab('canMake'));

    expect(listed()).toEqual(['Apple pie', 'Carrot cake']);
    expect(tab('folder')).toBeSelected();
    expect(server.requestsFor(SavedRecipeMatchesDocument)).toHaveLength(1);
  });

  it('narrows by text and tag within a mode, from the one answer', async () => {
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': {},
      'recipe-banana': {},
      'recipe-carrot': { short: ['Carrots'] },
    }));
    const user = openWithPantry([APPLE, BANANA, CARROT], server);
    await user.press(tab('canMake'));
    await answered(server);
    expect(listed()).toEqual(['Apple pie', 'Banana bread']);

    await search('crumble');
    expect(listed()).toEqual(['Apple pie']);
    await search('bread');
    expect(listed()).toEqual(['Banana bread']);

    await user.press(tab('tags'));
    await user.press(screen.getByRole('checkbox', { name: 'Quick' }));
    expect(listed()).toEqual([]);
    expect(
      screen.getByText(t('empty.noResultsFor', { query: 'bread' })),
    ).toBeVisible();
    expect(server.requestsFor(SavedRecipeMatchesDocument)).toHaveLength(1);
  });

  it('finds a match past the first page, and says it is checking until the last one', async () => {
    const saves = Array.from(
      { length: 41 },
      (_each, at): SaveSeed => ({
        recipeId: `recipe-${at}`,
        savedAt: new Date(Date.UTC(2026, 10, 30, 0, 60 - at)).toISOString(),
        card: { name: `Recipe ${at}` },
      }),
    );
    const server = judges(
      new EdgeServer(),
      () =>
        Object.fromEntries(
          saves.map(({ recipeId }) => [
            recipeId,
            recipeId === 'recipe-40' ? {} : { short: ['A', 'B', 'C'] },
          ]),
        ),
      40,
    ).holds(SavedRecipeMatchesDocument, {
      when: variables => variables.after !== null,
    });
    const user = openWithPantry(saves, server);

    await user.press(tab('canMake'));
    await answered(server);

    expect(listed()).toEqual([]);
    expect(screen.getByText(t('recipes.matchingSaved'))).toBeVisible();
    expect(screen.queryByText(t('recipes.noSavedMatchTitle'))).toBeNull();

    await server.release(SavedRecipeMatchesDocument);
    await answered(server, 2);

    expect(listed()).toEqual(['Recipe 40']);
    expect(screen.queryByText(t('recipes.matchingSaved'))).toBeNull();
  });

  it('says none match only once every recipe is judged, with a way back to all of them', async () => {
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': { short: ['Eggs'] },
      'recipe-banana': { breaksDiet: true },
    }));
    const user = openWithPantry([APPLE, BANANA], server);

    await user.press(tab('canMake'));
    await answered(server);

    expect(screen.getByText(t('recipes.noSavedMatchTitle'))).toBeVisible();
    await user.press(screen.getByTestId(recipesTestIDs.savedMatchShowAll));
    expect(listed()).toEqual(['Apple pie', 'Banana bread']);
    expect(screen.getByText(t('recipes.breaksDiet'))).toBeVisible();
  });

  it('counts a save the server left out as one to check, which its card says, and an unpublished one as neither', async () => {
    const server = judges(new EdgeServer(), () => ({ 'recipe-banana': null }));
    const user = openWithPantry(
      [APPLE, BANANA, { recipeId: 'recipe-gone', card: null }],
      server,
    );

    await user.press(tab('canMake'));
    await answered(server);

    expect(screen.getByText(t('recipes.noSavedMatchTitle'))).toBeVisible();
    expect(
      screen.getByText(
        t('recipes.moreToCheck', { count: 2, all: t('labels.all') }),
      ),
    ).toBeVisible();

    await user.press(tab('all'));
    expect(card('Apple pie')).toHaveAccessibleName(
      new RegExp(t('recipes.notCheckedYet')),
    );
    expect(card('Banana bread')).toHaveAccessibleName(
      new RegExp(t('recipes.notJudged')),
    );
  });

  it('keeps what it read when a page fails, says so, and reads again', async () => {
    const server = judges(
      new EdgeServer(),
      () => ({ 'recipe-apple': {}, 'recipe-banana': {} }),
      1,
    ).fails(SavedRecipeMatchesDocument, aRefusal('INTERNAL_SERVER_ERROR'), {
      when: variables => variables.after !== null,
      times: 1,
    });
    const user = openWithPantry([APPLE, BANANA], server);

    await user.press(tab('canMake'));
    await answered(server, 2);

    expect(listed()).toEqual(['Apple pie']);
    expect(screen.getByText(t('recipes.matchingIncomplete'))).toBeVisible();

    await user.press(screen.getByTestId(recipesTestIDs.savedMatchRetry));
    await answered(server, 4);

    expect(listed()).toEqual(['Apple pie', 'Banana bread']);
    expect(screen.queryByText(t('recipes.matchingIncomplete'))).toBeNull();
  });

  it('says it could not check when nothing was read, with a retry and a way back', async () => {
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': {},
    })).fails(SavedRecipeMatchesDocument, aRefusal('INTERNAL_SERVER_ERROR'), {
      times: 1,
    });
    const user = openWithPantry([APPLE], server);

    await user.press(tab('canMake'));
    await answered(server);

    expect(screen.getByTestId(kitTestIDs.stateError)).toBeOnTheScreen();
    expect(screen.queryByText(t('recipes.noSavedMatchTitle'))).toBeNull();
    expect(
      screen.getByTestId(recipesTestIDs.savedMatchShowAll),
    ).toBeOnTheScreen();
    await user.press(screen.getByText(t('labels.tryAgain')));
    await answered(server, 2);
    expect(listed()).toEqual(['Apple pie']);
  });

  it('judges again for the people chosen, and each card says for how many', async () => {
    const server = judges(new EdgeServer(), ({ servings }) => ({
      'recipe-apple': servings > 4 ? { short: ['Eggs'] } : {},
    }));
    const user = openWithPantry([APPLE], server);
    await user.press(tab('canMake'));
    await answered(server);
    expect(
      screen.getByText(t('labels.servingsCount', { count: 4 })),
    ).toBeVisible();

    await user.press(screen.getByTestId(recipesTestIDs.savedMatchServings));
    await user.press(screen.getByLabelText(t('a11y.morePeople')));
    await user.press(screen.getByRole('button', { name: t('labels.save') }));
    await answered(server, 2);

    expect(listed()).toEqual([]);
    expect(
      screen.getByText(
        t('recipes.matchedForPeople', { pantry: 'Kitchen', count: 5 }),
      ),
    ).toBeVisible();
    await user.press(tab('missingFew'));
    expect(
      screen.getByText(t('labels.servingsCount', { count: 5 })),
    ).toBeVisible();
  });

  it('judges again when the pantry’s stock changes', async () => {
    let eggs = 2;
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': eggs < 4 ? { short: ['Eggs'] } : {},
    }));
    const user = openWithPantry([APPLE], server);
    await user.press(tab('canMake'));
    await answered(server);
    expect(listed()).toEqual([]);

    eggs = 4;
    await act(async () => seedDevice(kitchenWith(4)));
    await answered(server, 2);
    expect(listed()).toEqual(['Apple pie']);

    // What fitted the last stock is shown only while the new one is checked.
    server
      .fails(SavedRecipeMatchesDocument, aRefusal('INTERNAL_SERVER_ERROR'))
      .holds(SavedRecipeMatchesDocument);
    await act(async () => seedDevice(kitchenWith(1)));
    expect(listed()).toEqual(['Apple pie']);
    expect(screen.getByText(t('recipes.matchingSaved'))).toBeVisible();
    await server.release(SavedRecipeMatchesDocument);
    await answered(server, 3);

    expect(listed()).toEqual([]);
    expect(screen.getByTestId(kitTestIDs.stateError)).toBeOnTheScreen();
  });

  /** A held jar of eggs, a stack with every fact a match may read. */
  const jarOf = (over: Partial<PantryItemSeed> = {}): Seed =>
    aPantry({
      id: 'pantry-1',
      name: 'Kitchen',
      homeId: 'home-1',
      selected: true,
      items: [
        {
          id: 'eggs',
          name: 'Eggs',
          quantity: 2,
          netWeight: 400,
          netWeightUnit: { symbol: 'g' },
          remainingNetWeight: 800,
          expiresOn: '2027-01-10',
          expiryKind: 'LABEL',
          ...over,
        },
      ],
    });

  const judgedOnce = async (server: EdgeServer) => {
    const user = openWithPantry([APPLE], server, undefined, [jarOf()]);
    await user.press(tab('canMake'));
    await answered(server);
  };

  it.each<[string, Partial<PantryItemSeed>]>([
    ['another food', { item: { id: 'item-duck' }, name: 'Duck eggs' }],
    ['a new amount', { quantity: 5 }],
    ['a new unit', { unit: { symbol: 'jar' } }],
    ['a new package size', { netWeight: 500 }],
    ['a part used', { heldQuantity: 1.5, remainingNetWeight: 600 }],
    ['a new date', { expiresOn: '2026-01-01' }],
    ['a date of another kind', { expiryKind: 'LONG_LIFE_ESTIMATE' }],
  ])('judges again for a stack with %s', async (_change, over) => {
    const server = judges(new EdgeServer(), () => ({ 'recipe-apple': {} }));
    await judgedOnce(server);

    await act(async () => seedDevice(jarOf(over)));
    await answered(server, 2);

    expect(server.requestsFor(SavedRecipeMatchesDocument)).toHaveLength(2);
  });

  it.each<[string, Partial<PantryItemSeed>]>([
    ['a note', { storageNotes: 'Top shelf' }],
    [
      'a picture',
      {
        image: {
          entryImage: { url: 'https://cdn.test/a.jpg', source: 'CATALOG' },
        },
      },
    ],
  ])('asks nothing for a stack with %s', async (_change, over) => {
    const server = judges(new EdgeServer(), () => ({ 'recipe-apple': {} }));
    await judgedOnce(server);

    await act(async () => seedDevice(jarOf(over)));
    // The stock changing next is the second question, so the first asked none.
    await act(async () => seedDevice(jarOf({ ...over, quantity: 5 })));
    await answered(server, 2);

    expect(server.requestsFor(SavedRecipeMatchesDocument)).toHaveLength(2);
  });

  it.each([
    {
      whose: 'the person’s own diet',
      seed: anAccount({
        id: 'user-1',
        restrictions: [{ id: 'diet-vegan', diet: Diet.Vegan }],
      }),
    },
    {
      whose: 'a diet shared in the pantry’s home',
      seed: aHome({
        ...KITCHEN_HOME,
        members: [
          {
            userId: 'user-2',
            name: 'Ana',
            restrictions: [{ id: 'diet-ana', diet: Diet.Vegan }],
          },
        ],
      }),
    },
  ])(
    'judges again when $whose changes, showing nothing judged before it',
    async ({ seed }) => {
      let vegan = false;
      const server = judges(new EdgeServer(), () => ({
        'recipe-apple': { breaksDiet: vegan },
        'recipe-banana': {},
      }));
      const user = openWithPantry([APPLE, BANANA], server);
      await user.press(tab('canMake'));
      await answered(server);
      expect(listed()).toEqual(['Apple pie', 'Banana bread']);

      vegan = true;
      server.holds(SavedRecipeMatchesDocument);
      await act(async () => seedDevice(seed));
      await server.receives(SavedRecipeMatchesDocument, 2);
      expect(listed()).toEqual([]);
      expect(screen.getByText(t('recipes.matchingSaved'))).toBeVisible();

      await server.release(SavedRecipeMatchesDocument);
      await answered(server, 2);
      expect(listed()).toEqual(['Banana bread']);
    },
  );

  it('never shows one pantry’s answer for another', async () => {
    const server = judges(new EdgeServer(), ({ pantryId }) => ({
      'recipe-apple': pantryId === 'pantry-1' ? {} : { short: ['Eggs'] },
    })).holds(SavedRecipeMatchesDocument, {
      when: variables => variables.pantryId === 'pantry-1',
    });
    const user = openWithPantry([APPLE], server);
    await user.press(tab('canMake'));
    await server.receives(SavedRecipeMatchesDocument);

    await act(async () => useStore.setState({ selectedPantryId: 'pantry-2' }));
    await answered(server);
    await server.release(SavedRecipeMatchesDocument);

    expect(listed()).toEqual([]);
    expect(
      screen.getByText(
        t('recipes.noSavedMatchDescription', { pantry: 'Cabin' }),
      ),
    ).toBeVisible();
  });

  it('judges again once another recipe is saved', async () => {
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': {},
      'recipe-banana': {},
    }));
    const user = openWithPantry([APPLE], server);
    await user.press(tab('canMake'));
    await answered(server);
    expect(listed()).toEqual(['Apple pie']);

    await act(async () => seedDevice(theSaves(APPLE, BANANA)));
    await answered(server, 2);

    expect(listed()).toEqual(['Apple pie', 'Banana bread']);
  });

  it('shows nothing of the person’s library once they sign out, a late answer included', async () => {
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': {},
    })).holds(SavedRecipeMatchesDocument);
    const user = openWithPantry([APPLE], server);
    await user.press(tab('canMake'));
    await server.receives(SavedRecipeMatchesDocument);

    await act(() => useStore.getState().endSession('signed_out'));
    await server.release(SavedRecipeMatchesDocument);

    expect(listed()).toEqual([]);
    expect(
      screen.queryByText(
        t('recipes.matchedAtOwnServings', { pantry: 'Kitchen' }),
      ),
    ).toBeNull();
  });

  it('lists only what is still saved when an answer lands after a removal', async () => {
    const server = judges(new EdgeServer(), () => ({
      'recipe-apple': {},
      'recipe-banana': {},
    })).holds(SavedRecipeMatchesDocument);
    const user = openWithPantry([APPLE, BANANA], server);
    await user.press(tab('canMake'));
    await server.receives(SavedRecipeMatchesDocument);
    await user.press(tab('all'));
    remove('Apple pie');
    await user.press(tab('canMake'));

    await server.release(SavedRecipeMatchesDocument);
    await answered(server);

    expect(listed()).toEqual(['Banana bread']);
  });

  it('says it needs a connection offline, and leaves All to browse', async () => {
    goOffline();
    const server = judges(new EdgeServer(), () => ({ 'recipe-apple': {} }));
    const user = openWithPantry([APPLE], server);

    await user.press(tab('canMake'));

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeOnTheScreen();
    expect(
      screen.getByText(
        t('recipes.matchingNeedsConnection', { pantry: 'Kitchen' }),
      ),
    ).toBeVisible();
    expect(tab('canMake')).toBeSelected();
    expect(server.requestsFor(SavedRecipeMatchesDocument)).toEqual([]);
    await user.press(screen.getByTestId(recipesTestIDs.savedMatchShowAll));
    expect(listed()).toEqual(['Apple pie']);
  });
});
