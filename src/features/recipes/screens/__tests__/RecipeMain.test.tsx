import {
  act,
  fireEvent,
  screen,
  userEvent,
  waitFor,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aHome } from '#/test-utils/builders/home';
import type { LaidOut } from '#/test-utils/builders/layout';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  standIn,
  standInText,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { pressAdd, renderTabOnDevice } from '#/test-utils/builders/homeTabs';
import { aRecipe, theSaves } from '#/test-utils/builders/recipe';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { withDeadline } from '#/test-utils/cacheWaits';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { Telemetry } from '#services/telemetry';
import {
  Diet,
  ExternalSource,
  FeatureFlagName,
  Intolerance,
  RecipeCategory,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import {
  CatalogRecipesByIngredientsDocument,
  RandomCatalogRecipesDocument,
} from '#features/recipes/hooks/useCatalogDiscovery.generated';
import { SearchRecipesConnectionDocument } from '#features/recipes/hooks/useRecipeSearch.generated';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import {
  MAX_CATALOG_INGREDIENTS,
  MAX_CATALOG_INGREDIENT_LENGTH,
} from '#domain/catalogRecipes';
import {
  startTutorialSession,
  tutorialSession,
} from '#hooks/app/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import {
  DEFAULT_START_DELAY_MS,
  USER_STARTED_DELAY_MS,
} from '#hooks/ui/useTutorialSequence';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { useRecipeCaptureStore } from '#features/recipes/store/recipeCaptureStore';
import { kitTestIDs } from '#components/testIDs';
import { NeedsAccountError } from '#utils/errors/needsAccountError';
import { counted } from '#/test-utils/countedEvents';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('recipes');

const ME = 'user-1';

/** Where a spotlight finds its target. */
const TARGET: LaidOut = { x: 16, y: 120, width: 343, height: 44 };

/** The screens the tab opens, each standing in for its own feature's. */
const reached = {
  RecipeDetail: standIn,
  RecipeCreate: standIn,
  SavedRecipes: standIn,
  MyRecipes: standIn,
};

/** A catalog recipe, as discovery lists it. */
const hit = (id: string, name: string) => ({
  provider: ExternalSource.Spoonacular,
  providerRecipeId: id,
  name,
  imageUrl: `https://img.example.com/${id}.jpg`,
});
type Hit = ReturnType<typeof hit>;

const SOUP = hit('101', 'Tomato soup');
const STEW = hit('102', 'Bean stew');
const FRITTATA = hit('103', 'Spinach frittata');

const randomAnswer = (
  recipes: Hit[],
): AnswerOf<typeof RandomCatalogRecipesDocument> => ({
  randomCatalogRecipes: { recipes, isCatalogAvailable: true },
});

const pantryAnswer = (
  recipes: Hit[],
): AnswerOf<typeof CatalogRecipesByIngredientsDocument> => ({
  catalogRecipesByIngredients: {
    matches: recipes.map(recipe => ({ recipe })),
    isCatalogAvailable: true,
  },
});

interface Visit {
  /** What the pantry holds; none means an empty pantry and random recipes. */
  pantry?: string[];
  /** The discovery read's answer. */
  found?: Hit[];
  /** The discovery read is held until released. */
  held?: boolean;
  /** The person's own diet, which seeds the filters. */
  profile?: {
    diets?: Diet[];
    intolerances?: Intolerance[];
    maxCookTimeMinutes?: number | null;
  };
  /** Server flags switched on for the person. */
  flags?: FeatureFlagName[];
  /** The device reads the account only once `accountRead` is called. */
  accountLate?: boolean;
  /** Other rows the device holds: the person's saves and recipes. */
  holding?: Seed[];
  /** A search by ingredients takes the filters (`ingredientSearchFilters`). */
  ingredientFilters?: boolean;
}

/** The recipes tab as HomeTabs mounts it, its discovery read answered. */
async function openRecipes(
  {
    pantry = [],
    found = [SOUP, STEW],
    held = false,
    profile = {},
    flags = [],
    accountLate = false,
    holding = [],
    ingredientFilters = false,
  }: Visit = {},
  server = new EdgeServer(),
) {
  const discovery =
    pantry.length > 0
      ? CatalogRecipesByIngredientsDocument
      : RandomCatalogRecipesDocument;
  if (pantry.length > 0) {
    server.answers(CatalogRecipesByIngredientsDocument, pantryAnswer(found));
  } else {
    server.answers(RandomCatalogRecipesDocument, randomAnswer(found));
  }
  if (held) server.holds(discovery);
  server.answers(MyFeatureFlagsDocument, {
    me: {
      id: ME,
      featureFlags: flags.map(flag => ({ flag, enabled: true })),
    },
  });
  const dietaryProfile = {
    id: 'profile-1',
    maxCookTimeMinutes: profile.maxCookTimeMinutes ?? null,
  };
  const account = anAccount({
    dietaryProfile,
    restrictions: [
      ...(profile.diets ?? []).map(diet => ({ id: `diet-${diet}`, diet })),
      ...(profile.intolerances ?? []).map(intolerance => ({
        id: `intolerance-${intolerance}`,
        intolerance,
      })),
    ],
  });
  renderTabOnDevice(
    'Recipe',
    { name: 'RecipeMain' },
    {
      screens: reached,
      seed: [
        accountLate ? anAccount({ dietaryProfile, held: false }) : account,
        aHome({ id: 'h1', pantries: ['p1'] }),
        aPantry({
          id: 'p1',
          homeId: 'h1',
          name: 'Kitchen',
          isDefault: true,
          selected: true,
          items: pantry.map((name, index) =>
            aPantryItem({ id: `item-${index}`, name }),
          ),
        }),
        ...holding,
      ],
      link: server.link,
      layout: TARGET,
      buildFlags: { ingredientSearchFilters: ingredientFilters },
    },
  );
  const accountRead = () =>
    act(() => {
      seedDevice(account);
    });
  if (accountLate) {
    // The pantry is held, so only the account holds discovery back.
    await act(async () => undefined);
    return { server, accountRead };
  }
  await server.requested(discovery);
  if (!held) await server.answered(discovery);
  return { server, accountRead };
}

/**
 * What gorhom tells a sheet once it has opened, which the stand-in never does:
 * its `onChange` with the first snap point.
 */
function sheetOpened(title: string) {
  let node: ReturnType<typeof screen.getByText> | null =
    screen.getByText(title);
  while (node && typeof node.props.onChange !== 'function') node = node.parent;
  const onChange: unknown = node?.props.onChange;
  if (typeof onChange !== 'function')
    throw new Error(`no sheet titled ${title}`);
  act(() => {
    onChange(0);
  });
}

/** Closes a sheet as gorhom reports it, which commits the filter sheet's picks. */
const sheetClosed = (title: string) =>
  fireEvent(screen.getByText(title), 'change', -1);

/** The list of recipes, what a search found or the ideas. */
const recipeList = () => screen.getByTestId(kitTestIDs.itemList);

/**
 * A drag, then a fling that comes to rest at `y` of the list's content, 2000
 * tall in a 400 window.
 */
const scrollList = (y: number) =>
  userEvent.setup().scrollTo(recipeList(), {
    y: y / 2,
    momentumY: y,
    contentSize: { width: 390, height: 2000 },
    layoutMeasurement: { width: 390, height: 400 },
  });
const LIST_END = 1600;

const searchFor = (query: string) => {
  fireEvent.changeText(screen.getByTestId(recipesTestIDs.searchInput), query);
  fireEvent(screen.getByTestId(recipesTestIDs.searchInput), 'submitEditing');
};

/**
 * Pulls the list down to refresh it. Jest cannot pull, so this calls what a
 * pull ends in: the list's refresh control's `onRefresh`.
 */
const pull = () => pullToRefresh(recipeList());

/** Recipes the API holds, found by name, best match first. */
const searchAnswer = (
  names: string[],
  {
    hasNextPage = false,
    isCatalogAvailable = true,
  }: { hasNextPage?: boolean; isCatalogAvailable?: boolean } = {},
): AnswerOf<typeof SearchRecipesConnectionDocument> => ({
  searchRecipesConnection: {
    edges: names.map((name, index) => ({
      cursor: `c-${index}`,
      node: {
        __typename: 'Recipe',
        id: `recipe-${index}`,
        name,
        imageUrl: null,
      },
    })),
    pageInfo: {
      hasNextPage,
      endCursor: hasNextPage ? `c-${names.length - 1}` : null,
    },
    isCatalogAvailable: isCatalogAvailable,
  },
});

beforeEach(() => {
  jest.useFakeTimers();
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
    isTutorialsEnabled: true,
  });
  tutorialSession.endGuide(GUIDE_TOURS.cook);
  startTutorialSession();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the recipes tab', () => {
  it('offers recipe ideas to an empty pantry, searched by name only, with no filter counted', async () => {
    await openRecipes();

    expect(screen.getByText('Tomato soup')).toBeTruthy();
    expect(
      screen.queryByTestId(recipesTestIDs.searchModeTab('ingredients')),
    ).not.toBeOnTheScreen();
    const control = screen.getByLabelText(t('recipes.dietaryRestrictions'));
    expect(within(control).queryByText(/\d/)).not.toBeOnTheScreen();
  });

  it('offers what the pantry can make, searched by name or by ingredient', async () => {
    await openRecipes({ pantry: ['Tomato', 'Beans'] });

    expect(screen.getByText('Bean stew')).toBeTruthy();
    expect(
      screen.getByTestId(recipesTestIDs.searchModeTab('ingredients')),
    ).toBeTruthy();
  });

  it("opens a recipe with the row's own title and image", async () => {
    await openRecipes();

    fireEvent.press(screen.getByText('Tomato soup'));

    expect(
      screen.getByText(
        standInText('RecipeDetail', {
          catalog: {
            provider: ExternalSource.Spoonacular,
            externalId: '101',
            name: 'Tomato soup',
            imageUrl: 'https://img.example.com/101.jpg',
          },
        }),
      ),
    ).toBeVisible();
    expect(counted('recipe_suggestion_opened')).toEqual([
      { surface: 'recipes', filtered: false },
    ]);
  });

  it.each([
    { label: 'recipes.savedRecipes', opens: 'SavedRecipes' },
    { label: 'recipes.myRecipes', opens: 'MyRecipes' },
  ] as const)('opens $opens from its header', async ({ label, opens }) => {
    await openRecipes();

    await userEvent.setup().press(screen.getByLabelText(t(label)));

    expect(screen.getByText(standInText(opens))).toBeVisible();
  });

  it('writes a recipe from the +', async () => {
    await openRecipes();

    await pressAdd();

    expect(screen.getByText(standInText('RecipeCreate'))).toBeVisible();
  });

  it('says so when there is nothing to suggest', async () => {
    await openRecipes({ found: [] });

    expect(screen.getByText(t('recipes.discoverTitle'))).toBeTruthy();
    expect(counted('recipe_suggestions_shown')).toEqual([]);
  });
});

describe('a search by name', () => {
  it('lists what it found under a count, and clears back to the ideas', async () => {
    const { server } = await openRecipes();

    server.answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']));
    searchFor('lasagna');
    await server.answered(SearchRecipesConnectionDocument);
    expect(
      screen.getByText(t('recipes.resultSingular', { count: 1 })),
    ).toBeTruthy();
    expect(screen.getByText('Lasagna')).toBeTruthy();
    expect(screen.queryByText('Tomato soup')).not.toBeOnTheScreen();

    server.answers(
      SearchRecipesConnectionDocument,
      searchAnswer(['Lasagna', 'Lentil soup']),
    );
    searchFor('l');
    await server.answered(SearchRecipesConnectionDocument, 2);
    expect(
      screen.getByText(t('recipes.resultPlural', { count: 2 })),
    ).toBeTruthy();

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('recipes.clearSearch')));

    expect(screen.getByTestId(recipesTestIDs.searchInput).props.value).toBe('');
    expect(screen.getByText('Tomato soup')).toBeTruthy();
  });

  it('opens a recipe the API holds by its id, with its own title', async () => {
    const { server } = await openRecipes();
    server.answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']));

    searchFor('lasagna');
    await server.answered(SearchRecipesConnectionDocument);
    fireEvent.press(screen.getByText('Lasagna'));

    // Its own title shows while the recipe is read.
    expect(
      screen.getByText(
        standInText('RecipeDetail', {
          recipeId: 'recipe-0',
          row: { name: 'Lasagna', imageUrl: undefined },
        }),
      ),
    ).toBeVisible();
  });

  it('lists a hit whose image is not stored without one, like a recipe with none', async () => {
    const { server } = await openRecipes();
    server.answers(SearchRecipesConnectionDocument, {
      searchRecipesConnection: {
        edges: [
          {
            cursor: 'c-0',
            node: {
              __typename: 'CatalogRecipeHit',
              ...hit('7', 'Pho'),
              imageUrl: null,
            },
          },
          {
            cursor: 'c-1',
            node: { __typename: 'CatalogRecipeHit', ...hit('8', 'Ramen') },
          },
        ],
        pageInfo: { hasNextPage: false, endCursor: null },
        isCatalogAvailable: true,
      },
    });

    searchFor('noodle');
    await server.answered(SearchRecipesConnectionDocument);

    expect(screen.getByText('Pho')).toBeTruthy();
    const photos = screen.getAllByTestId(kitTestIDs.itemListPhoto);
    expect(photos).toHaveLength(1);
    expect(photos[0]).toHaveProp('source', {
      uri: 'https://img.example.com/8.jpg',
    });
  });

  it('shows neither the ideas nor the last search while one is out', async () => {
    const { server } = await openRecipes();
    server
      .answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']))
      .holds(SearchRecipesConnectionDocument);

    searchFor('lasagna');
    await server.requested(SearchRecipesConnectionDocument);
    expect(screen.queryByText('Tomato soup')).not.toBeOnTheScreen();
    await server.release(SearchRecipesConnectionDocument);
    expect(screen.getByText('Lasagna')).toBeTruthy();

    server.holds(SearchRecipesConnectionDocument);
    searchFor('lentil');
    await server.requested(SearchRecipesConnectionDocument, 2);

    expect(screen.queryByText('Lasagna')).not.toBeOnTheScreen();
  });

  it('reads its next page at the end of the list', async () => {
    const { server } = await openRecipes();
    server.answers(
      SearchRecipesConnectionDocument,
      searchAnswer(['Lasagna', 'Lentil soup'], { hasNextPage: true }),
    );

    searchFor('l');
    await server.answered(SearchRecipesConnectionDocument);
    await scrollList(LIST_END);
    await server.requested(SearchRecipesConnectionDocument, 2);

    expect(
      server.requestsFor(SearchRecipesConnectionDocument).at(-1),
    ).toMatchObject({
      after: 'c-1',
    });
  });
});

describe('the diet filter', () => {
  const VEGETARIAN = {
    diets: [Diet.Vegetarian],
    intolerances: [Intolerance.Dairy],
    maxCookTimeMinutes: 30,
  };

  it("counts what the person's diet sets, and says how many", async () => {
    await openRecipes({ profile: VEGETARIAN });

    const control = screen.getByLabelText(
      t('a11y.counterValue', {
        label: t('recipes.dietaryRestrictions'),
        value: t('recipes.filtersActiveSummary', { count: 3 }),
      }),
    );
    // The badge draws the count the label already says.
    expect(
      within(control).getByText('3', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(counted('recipe_suggestions_shown')).toEqual([
      { surface: 'recipes', filtered: true },
    ]);
  });

  it('lists its filters over a text search only', async () => {
    const { server } = await openRecipes({ profile: VEGETARIAN });
    server.answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']));
    expect(
      screen.queryByTestId(recipesTestIDs.activeFiltersSummary),
    ).not.toBeOnTheScreen();

    searchFor('lasagna');
    await server.answered(SearchRecipesConnectionDocument);

    expect(
      screen.getByTestId(recipesTestIDs.activeFiltersSummary),
    ).toBeTruthy();
  });
});

describe('what the pantry can make', () => {
  it('is read again on a pull, the rows staying until it answers', async () => {
    const { server } = await openRecipes({ pantry: ['Tomato', 'Beans'] });
    server
      .answers(
        CatalogRecipesByIngredientsDocument,
        pantryAnswer([hit('300', 'Tomato tart')]),
      )
      .holds(CatalogRecipesByIngredientsDocument);

    await pull();
    await server.requested(CatalogRecipesByIngredientsDocument, 2);
    expect(screen.getByText('Bean stew')).toBeTruthy();

    await server.release(CatalogRecipesByIngredientsDocument);

    expect(screen.getByText('Tomato tart')).toBeTruthy();
    expect(screen.queryByText('Bean stew')).not.toBeOnTheScreen();
  });

  it('shows a further screenful at the end of the list', async () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      hit(String(200 + index), `Recipe ${index}`),
    );
    await openRecipes({ pantry: ['Tomato'], found: many });
    await scrollList(100);
    expect(screen.getByText('Recipe 14')).toBeVisible();
    expect(screen.queryByText('Recipe 15')).not.toBeOnTheScreen();

    await scrollList(LIST_END);

    expect(screen.getByText('Recipe 19')).toBeVisible();
  });
});

describe('the search modes', () => {
  it('swap the filter for the pantry picker, which names what was picked', async () => {
    await openRecipes({ pantry: ['Tomato', 'Beans'] });
    const user = userEvent.setup();

    await user.press(
      screen.getByTestId(recipesTestIDs.searchModeTab('ingredients')),
    );
    expect(
      screen.queryByLabelText(t('recipes.dietaryRestrictions')),
    ).not.toBeOnTheScreen();
    await user.press(screen.getByTestId(recipesTestIDs.ingredientPicker));
    await user.press(screen.getByText('Tomato'));

    expect(screen.getByLabelText('Tomato')).toBeTruthy();
  });

  it.each([
    {
      searches: 'text search alone',
      ingredientFilters: false,
      note: t('recipeFilters.infoBanner'),
    },
    {
      searches: 'both searches',
      ingredientFilters: true,
      note: t('recipeFilters.infoBannerSearches'),
    },
  ])(
    "tell the pantry's suggestions that the other filters apply to $searches",
    async ({ ingredientFilters, note }) => {
      await openRecipes({ pantry: ['Tomato', 'Beans'], ingredientFilters });

      await userEvent
        .setup()
        .press(screen.getByLabelText(t('recipes.dietaryRestrictions')));
      sheetOpened(t('recipeFilters.title'));

      expect(screen.getByText(note)).toBeTruthy();
    },
  );

  // Picks survive a switch back to name search, where filters do apply.
  it('never tell a name search that filters apply only to text search', async () => {
    const { server } = await openRecipes({ pantry: ['Tomato', 'Beans'] });
    server.answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']));
    const user = userEvent.setup();
    await user.press(
      screen.getByTestId(recipesTestIDs.searchModeTab('ingredients')),
    );
    await user.press(screen.getByTestId(recipesTestIDs.ingredientPicker));
    await user.press(screen.getByText('Tomato'));
    await user.press(screen.getByTestId(recipesTestIDs.searchModeTab('name')));
    searchFor('lasagna');
    await server.answered(SearchRecipesConnectionDocument);

    await user.press(screen.getByLabelText(t('recipes.dietaryRestrictions')));
    sheetOpened(t('recipeFilters.title'));

    expect(screen.getByText(t('labels.diet'))).toBeTruthy();
    expect(
      screen.queryByText(t('recipeFilters.infoBanner')),
    ).not.toBeOnTheScreen();
  });

  // An empty ingredient search would otherwise stay on screen in name mode.
  it("drop the other mode's search on a switch", async () => {
    const { server } = await openRecipes({ pantry: ['Tomato', 'Beans'] });
    server.answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']));
    const user = userEvent.setup();
    searchFor('lasagna');
    await server.answered(SearchRecipesConnectionDocument);

    await user.press(
      screen.getByTestId(recipesTestIDs.searchModeTab('ingredients')),
    );
    await user.press(screen.getByTestId(recipesTestIDs.searchModeTab('name')));

    expect(screen.queryByText('Lasagna')).not.toBeOnTheScreen();
    expect(screen.getByText('Bean stew')).toBeTruthy();
  });
});

/** Resolves when a tour shows the step, the signal its spotlight is up. */
const stepViewed = (featureId: string) =>
  withDeadline(
    done => {
      jest
        .mocked(Telemetry.trackEvent)
        .mockImplementation((name: string, props?: Record<string, unknown>) => {
          if (name === 'tour_step_viewed' && props?.feature_id === featureId) {
            done();
          }
        });
      return () => undefined;
    },
    () => `the tour never showed ${featureId}`,
  );

const pressTarget = () =>
  fireEvent.press(screen.getByTestId(kitTestIDs.spotlightTarget));

describe('the tips', () => {
  it('point at Saved once a recipe is saved, and open it from there', async () => {
    const viewed = stepViewed('recipe_tutorial_saved');
    await openRecipes({ holding: [theSaves({ recipeId: 'saved-1' })] });
    await act(() => jest.advanceTimersByTimeAsync(DEFAULT_START_DELAY_MS));
    await viewed;

    pressTarget();

    expect(screen.getByText(standInText('SavedRecipes'))).toBeVisible();
  });

  it('point at My recipes once one is imported or written, and open it from there', async () => {
    const viewed = stepViewed('recipe_tutorial_my_recipes');
    await openRecipes({
      holding: [aRecipe({ id: 'mine-1', author: { id: ME } })],
    });
    await act(() => jest.advanceTimersByTimeAsync(DEFAULT_START_DELAY_MS));
    await viewed;

    pressTarget();

    expect(screen.getByText(standInText('MyRecipes'))).toBeVisible();
  });

  it('point at the pantry search, and open its picker from there', async () => {
    const viewed = stepViewed('recipe_tutorial_pantry');
    await openRecipes({ pantry: ['Tomato', 'Beans'] });
    await act(() => jest.advanceTimersByTimeAsync(DEFAULT_START_DELAY_MS));
    await viewed;

    pressTarget();

    expect(screen.getByTestId(recipesTestIDs.ingredientPicker)).toBeTruthy();
  });
});

describe('the cook guide', () => {
  it('points at the first suggestion, then opens the pantry search from its own step', async () => {
    act(() => {
      tutorialSession.startGuide(GUIDE_TOURS.cook);
    });
    const suggestions = stepViewed('cook_guide_suggestions');
    await openRecipes({ pantry: ['Tomato', 'Beans'] });
    await act(() => jest.advanceTimersByTimeAsync(USER_STARTED_DELAY_MS));
    await suggestions;
    expect(screen.getByText(t('recipes.cookGuideSuggestions'))).toBeTruthy();

    const pantry = stepViewed('recipe_tutorial_pantry');
    fireEvent.press(screen.getByTestId(kitTestIDs.spotlightPrimaryButton));
    await pantry;
    pressTarget();

    expect(screen.getByTestId(recipesTestIDs.ingredientPicker)).toBeTruthy();
  });

  it('says, started offline, that the suggestions wait for the connection', async () => {
    await openRecipes({ pantry: ['Tomato', 'Beans'] });
    await act(async () => {
      useStore.setState({ apiReachable: false });
    });

    const suggestions = stepViewed('cook_guide_suggestions');
    act(() => {
      tutorialSession.startGuide(GUIDE_TOURS.cook);
    });
    await act(() => jest.advanceTimersByTimeAsync(USER_STARTED_DELAY_MS));
    await suggestions;

    expect(screen.getByText(t('recipes.cookGuideOffline'))).toBeTruthy();
  });
});

describe('captures', () => {
  it('show the ones still reading above the ideas', async () => {
    useRecipeCaptureStore.setState({
      entries: [
        {
          id: 'capture-1',
          source: 'url',
          label: 'example.com',
          createdAt: new Date().toISOString(),
          state: 'reading',
          answered: true,
        },
      ],
    });
    const { server } = await openRecipes({
      flags: [FeatureFlagName.RecipeCaptureUrl],
    });

    // The rows show once the flag's answer lands, which the opener does not wait for.
    await server.answered(MyFeatureFlagsDocument);

    expect(
      screen.getByText(
        t('recipes.captureReadingPage', { label: 'example.com' }),
      ),
    ).toBeTruthy();
  });
});

describe('without an account', () => {
  /** The tab with no idea to show, its person using the app without an account. */
  const withoutAccount = async (visit: Visit = {}) => {
    const { server } = await openRecipes({ found: [], ...visit });
    await server.answered(MyFeatureFlagsDocument);
    act(() => seedDevice(aDeviceProfile({ id: ME })));
    return server;
  };

  it('says finding recipes needs one, and offers to create it', async () => {
    await withoutAccount();

    expect(screen.getByText(t('errors.searchNeedsAccount'))).toBeVisible();
    fireEvent.press(screen.getByText(t('withoutAccount.create')));

    expect(alertService.alert).toHaveBeenCalledWith(
      t('withoutAccount.leaveTitle'),
      t('withoutAccount.leaveBody'),
      expect.any(Array),
    );
  });

  it('leads with their own recipes, until they search', async () => {
    const server = await withoutAccount();
    server.fails(SearchRecipesConnectionDocument, new NeedsAccountError());
    const ways = () =>
      screen
        .getAllByText(
          new RegExp(
            `^(${t('recipes.myRecipes')}|${t('withoutAccount.create')})$`,
          ),
        )
        .map(way => way.props.children);
    expect(ways()).toEqual([
      t('recipes.myRecipes'),
      t('withoutAccount.create'),
    ]);
    expect(screen.getByText(t('recipes.moreWithAccount'))).toBeVisible();

    searchFor('lasagna');
    await server.answered(SearchRecipesConnectionDocument);
    await act(async () => undefined);
    expect(ways()).toEqual([t('withoutAccount.create')]);
    expect(screen.getByText(t('withoutAccount.neededTitle'))).toBeVisible();
  });

  it('opens their own recipes from there', async () => {
    await withoutAccount();

    fireEvent.press(screen.getByText(t('recipes.myRecipes')));

    expect(screen.getByText(standInText('MyRecipes'))).toBeVisible();
  });

  it('searches by name only, since the server matches recipes to the pantry', async () => {
    const { server } = await openRecipes({ pantry: ['Tomato', 'Beans'] });
    await server.answered(MyFeatureFlagsDocument);
    expect(
      screen.getByTestId(recipesTestIDs.searchModeTab('ingredients')),
    ).toBeVisible();

    act(() => seedDevice(aDeviceProfile({ id: ME })));

    expect(
      screen.queryByTestId(recipesTestIDs.searchModeTab('ingredients')),
    ).toBeNull();
    expect(screen.getByTestId(recipesTestIDs.searchInput)).toBeVisible();
  });

  it('says a search needs one', async () => {
    const server = await withoutAccount();
    server.fails(SearchRecipesConnectionDocument, new NeedsAccountError());

    searchFor('lasagna');
    await server.answered(SearchRecipesConnectionDocument);
    await act(async () => undefined);

    expect(toastService.info).toHaveBeenCalledWith(
      t('errors.searchNeedsAccount'),
    );
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('offers one from a capture the + lists', async () => {
    await withoutAccount({ flags: [FeatureFlagName.RecipeCaptureUrl] });

    await pressAdd();
    fireEvent.press(screen.getByTestId(recipesTestIDs.addFromLink));

    expect(alertService.alert).toHaveBeenCalledWith(
      t('withoutAccount.neededTitle'),
      t('withoutAccount.neededBody'),
      expect.any(Array),
    );
  });
});

describe('what a search says', () => {
  /** Waits out the search's own settling after its answer lands. */
  const searched = async (server: EdgeServer, query: string, nth = 1) => {
    searchFor(query);
    await server.answered(SearchRecipesConnectionDocument, nth);
    await act(async () => undefined);
  };

  it('says the catalog may hold more when it could not be searched', async () => {
    const { server } = await openRecipes();
    server.answers(
      SearchRecipesConnectionDocument,
      searchAnswer(['Lasagna'], { isCatalogAvailable: false }),
    );

    await searched(server, 'lasagna');

    expect(screen.getByText('Lasagna')).toBeTruthy();
    expect(toastService.info).toHaveBeenCalledWith(
      t('recipes.catalogUnavailable'),
    );
  });

  it.each([
    [
      'a failure',
      new Error('boom'),
      [t('errors.searchFailed'), t('recipes.searchErrorMessage')],
    ],
    [
      'a rate limit in its own words',
      aRefusal(TopLevelErrorCode.RateLimitExceeded),
      [t('recipes.rateLimitTitle'), t('recipes.rateLimitMessage')],
    ],
  ])(
    'alerts %s, and never says nothing was found',
    async (_, refusal, said) => {
      const { server } = await openRecipes();
      server.fails(SearchRecipesConnectionDocument, refusal);

      await searched(server, 'pasta');

      expect(alertService.alert).toHaveBeenCalledWith(...said);
      expect(screen.getByText(t('recipes.discoveryFailedTitle'))).toBeTruthy();
      expect(
        screen.queryByText(t('recipes.noRecipesFoundTitle')),
      ).not.toBeOnTheScreen();
    },
  );

  it('never says nothing was found when the catalog could not be searched', async () => {
    const { server } = await openRecipes({ profile: { diets: [Diet.Vegan] } });
    server.answers(
      SearchRecipesConnectionDocument,
      searchAnswer([], { isCatalogAvailable: false }),
    );

    await searched(server, 'lasagna');

    expect(screen.getByText(t('recipes.discoveryFailedTitle'))).toBeTruthy();
    expect(
      screen.queryByText(t('recipes.noResultsFiltered', { count: 1 })),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByText(t('recipes.noRecipesFoundTitle')),
    ).not.toBeOnTheScreen();
  });

  it('searches nothing for a blank query', async () => {
    const { server } = await openRecipes();

    searchFor('   ');
    await act(async () => undefined);

    expect(server.requestsFor(SearchRecipesConnectionDocument)).toEqual([]);
  });

  it('repeats the search on a pull, leaving the ideas be', async () => {
    const { server } = await openRecipes();
    server.answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']));
    await searched(server, 'lasagna');

    await pull();
    await server.requested(SearchRecipesConnectionDocument, 2);

    expect(server.requestsFor(RandomCatalogRecipesDocument)).toHaveLength(1);
  });

  describe('while the API is out', () => {
    /** The tab with Tomato soup and Bean stew shown, the API then lost. */
    const outage = async (visit?: Visit) => {
      const { server } = await openRecipes(visit);
      server
        .fails(
          SearchRecipesConnectionDocument,
          new Error('Network request failed'),
          {
            times: 1,
          },
        )
        .answers(
          SearchRecipesConnectionDocument,
          searchAnswer(['Tomato soup']),
        );
      await act(async () => {
        useStore.setState({ apiReachable: false });
      });
      return server;
    };

    it('says so, and narrows the ideas on screen to what it names', async () => {
      const server = await outage();

      await searched(server, 'soup');

      expect(toastService.info).toHaveBeenCalledWith(
        t('errors.offlineSearchUnavailable'),
      );
      expect(alertService.alert).not.toHaveBeenCalled();
      expect(screen.getByText('Tomato soup')).toBeTruthy();
      expect(screen.queryByText('Bean stew')).not.toBeOnTheScreen();
    });

    it('says so once on a pull', async () => {
      const server = await outage();
      await searched(server, 'soup');
      jest.mocked(toastService.info).mockClear();
      server.fails(
        SearchRecipesConnectionDocument,
        new Error('Network request failed'),
      );

      await pull();
      await waitFor(() => {
        expect(toastService.info).toHaveBeenCalledWith(
          t('errors.offlineSearchUnavailable'),
        );
      });

      expect(toastService.error).not.toHaveBeenCalled();
    });

    it('shows no filter over the ideas it narrows, which took none', async () => {
      const server = await outage({ profile: { maxCookTimeMinutes: 30 } });

      await searched(server, 'soup');

      expect(screen.getByText('Tomato soup')).toBeTruthy();
      expect(
        screen.queryByTestId(recipesTestIDs.activeFiltersSummary),
      ).not.toBeOnTheScreen();
    });

    it('says a wider search needs the connection when nothing shown matches', async () => {
      const server = await outage();

      await searched(server, 'lasagna');

      expect(screen.getByText(t('errors.notAvailableOffline'))).toBeTruthy();
    });

    it('runs once the API is back', async () => {
      const server = await outage();
      await searched(server, 'soup');
      expect(server.requestsFor(SearchRecipesConnectionDocument)).toHaveLength(
        1,
      );

      await act(async () => {
        useStore.setState({ apiReachable: true });
      });

      await expect(
        server.answered(SearchRecipesConnectionDocument, 2),
      ).resolves.toBeUndefined();
    });
  });
});

describe('the filters', () => {
  it("screen the ideas by the person's diets, one of each group, and intolerances", async () => {
    const { server } = await openRecipes({
      profile: {
        diets: [Diet.Vegan, Diet.Pescetarian, Diet.GlutenFree],
        intolerances: [Intolerance.Peanut],
      },
    });

    expect(server.requestsFor(RandomCatalogRecipesDocument)).toEqual([
      expect.objectContaining({
        diets: [Diet.Vegan, Diet.GlutenFree],
        intolerances: [Intolerance.Peanut],
      }),
    ]);
  });

  it("wait for the person's diet before any idea is read, and set it for a search", async () => {
    const { server, accountRead } = await openRecipes({
      profile: { diets: [Diet.Vegan] },
      accountLate: true,
    });
    expect(server.requestsFor(RandomCatalogRecipesDocument)).toEqual([]);
    expect(screen.queryByText(t('recipes.discoverTitle'))).toBeNull();

    accountRead();
    await server.answered(RandomCatalogRecipesDocument);

    expect(server.requestsFor(RandomCatalogRecipesDocument)).toEqual([
      expect.objectContaining({ diets: [Diet.Vegan] }),
    ]);

    server.answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']));
    searchFor('lasagna');
    await server.requested(SearchRecipesConnectionDocument);
    expect(
      server.requestsFor(SearchRecipesConnectionDocument)[0],
    ).toMatchObject({ filters: { diets: [Diet.Vegan] } });
  });

  it("send the person's diet and cook time with a search", async () => {
    const { server } = await openRecipes({
      profile: { diets: [Diet.Vegetarian], maxCookTimeMinutes: 30 },
    });
    server.answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']));

    searchFor('lasagna');
    await server.requested(SearchRecipesConnectionDocument);

    expect(
      server.requestsFor(SearchRecipesConnectionDocument)[0],
    ).toMatchObject({
      filters: { diets: [Diet.Vegetarian], maxReadyTimeMinutes: 30 },
    });
  });

  it('search again without one that is removed', async () => {
    const { server } = await openRecipes({
      profile: { diets: [Diet.Vegetarian] },
    });
    server.answers(SearchRecipesConnectionDocument, searchAnswer(['Lasagna']));
    searchFor('lasagna');
    await server.answered(SearchRecipesConnectionDocument);
    const user = userEvent.setup();

    await user.press(screen.getByTestId(recipesTestIDs.activeFiltersSummary));
    await user.press(
      screen.getByLabelText(
        t('recipes.removeFilterA11y', { filter: t('recipes.diet.VEGETARIAN') }),
      ),
    );
    await server.requested(SearchRecipesConnectionDocument, 2);

    expect(
      server.requestsFor(SearchRecipesConnectionDocument)[1],
    ).not.toHaveProperty('filters.diets');
  });

  it('are blamed for a search that found nothing, and cleared to search again', async () => {
    const { server } = await openRecipes({
      profile: { diets: [Diet.Vegetarian] },
    });
    server.answers(SearchRecipesConnectionDocument, searchAnswer([]));
    searchFor('lasagna');
    await server.answered(SearchRecipesConnectionDocument);
    await act(async () => undefined);

    expect(
      screen.getByText(t('recipes.noResultsFiltered', { count: 1 })),
    ).toBeTruthy();
    await userEvent
      .setup()
      .press(screen.getByText(t('recipes.clearFiltersAction')));
    await server.requested(SearchRecipesConnectionDocument, 2);

    expect(
      server.requestsFor(SearchRecipesConnectionDocument)[1],
    ).not.toHaveProperty('filters.diets');
  });

  describe('over a search by ingredients', () => {
    /** The ingredient searches sent: discovery sends no filters. */
    const searches = (server: EdgeServer) =>
      server
        .requestsFor(CatalogRecipesByIngredientsDocument)
        .filter(sent => 'filters' in sent);

    /** Every ingredient request sent so far answered, the screen settled. */
    const allAnswered = async (server: EdgeServer) => {
      await act(async () => undefined);
      await server.answered(
        CatalogRecipesByIngredientsDocument,
        server.requestsFor(CatalogRecipesByIngredientsDocument).length,
      );
      await act(async () => undefined);
    };

    type User = ReturnType<typeof userEvent.setup>;

    /** Picks in the filter sheet, opened beside the pantry picker. */
    const filtersPicked = async (user: User, labels: string[]) => {
      await user.press(
        screen.getByLabelText(t('recipes.dietaryRestrictions'), {
          exact: false,
        }),
      );
      sheetOpened(t('recipeFilters.title'));
      for (const label of labels) {
        await user.press(screen.getByRole('button', { name: label }));
      }
      sheetClosed(t('recipeFilters.title'));
    };

    /** Eggs and spinach, for a vegetarian who cooks in 30 minutes and picks dinner. */
    async function eggsAndSpinachForDinner(
      found: Hit[],
      { fails }: { fails?: Error } = {},
    ) {
      const { server } = await openRecipes({
        pantry: ['Eggs', 'Spinach', 'Rice'],
        profile: { diets: [Diet.Vegetarian], maxCookTimeMinutes: 30 },
        ingredientFilters: true,
      });
      server.answersFrom(CatalogRecipesByIngredientsDocument, variables =>
        pantryAnswer('filters' in variables ? found : [SOUP, STEW]),
      );
      if (fails) {
        server.fails(CatalogRecipesByIngredientsDocument, fails, {
          when: variables => 'filters' in variables,
        });
      }
      const user = userEvent.setup();
      await user.press(
        screen.getByTestId(recipesTestIDs.searchModeTab('ingredients')),
      );
      await filtersPicked(user, [t('labels.dinner')]);
      await allAnswered(server);
      await user.press(screen.getByTestId(recipesTestIDs.ingredientPicker));
      await user.press(screen.getByText('Eggs'));
      await user.press(screen.getByText('Spinach'));
      await user.press(
        screen.getByText(t('recipes.searchWithCount', { count: 2 })),
      );
      await act(async () => undefined);
      if (!fails) await allAnswered(server);
      return { server, user };
    }

    const EGGS_AND_SPINACH = {
      ingredientNames: ['eggs', 'spinach'],
      first: 25,
    };
    const VEGETARIAN_DINNER = {
      diets: [Diet.Vegetarian],
      recipeCategory: RecipeCategory.Dinner,
    };

    it('go with the picked ingredients, show over what was found, and search the same ingredients again when one changes', async () => {
      const { server, user } = await eggsAndSpinachForDinner([FRITTATA]);

      expect(screen.getByText('Spinach frittata')).toBeTruthy();
      expect(
        screen.getByTestId(recipesTestIDs.activeFiltersSummary),
      ).toBeTruthy();
      await filtersPicked(user, [
        t('recipeFilters.cookTimeOption', { minutes: 15 }),
      ]);
      await allAnswered(server);

      expect(searches(server)).toEqual([
        {
          ...EGGS_AND_SPINACH,
          filters: { ...VEGETARIAN_DINNER, maxReadyTimeMinutes: 30 },
        },
        {
          ...EGGS_AND_SPINACH,
          filters: { ...VEGETARIAN_DINNER, maxReadyTimeMinutes: 15 },
        },
      ]);
      expect(screen.getByLabelText('Eggs, Spinach')).toBeTruthy();
    });

    it('are blamed for a search that found nothing, and cleared to search the same ingredients again', async () => {
      const { server, user } = await eggsAndSpinachForDinner([]);

      expect(
        screen.getByText(t('recipes.noResultsFiltered', { count: 3 })),
      ).toBeTruthy();
      await user.press(screen.getByText(t('recipes.clearFiltersAction')));
      await allAnswered(server);

      expect(searches(server).at(-1)).toEqual({
        ...EGGS_AND_SPINACH,
        filters: {},
      });
      expect(screen.getByLabelText('Eggs, Spinach')).toBeTruthy();
    });

    it('find nothing while the API is out, which it says, keeping the ingredients and filters until it is back', async () => {
      const { server, user } = await eggsAndSpinachForDinner([FRITTATA]);
      server.fails(
        CatalogRecipesByIngredientsDocument,
        new Error('Network request failed'),
        { times: 1 },
      );
      await act(async () => {
        useStore.setState({ apiReachable: false });
      });

      await filtersPicked(user, [
        t('recipeFilters.cookTimeOption', { minutes: 15 }),
      ]);
      await allAnswered(server);

      expect(screen.getByText(t('errors.notAvailableOffline'))).toBeTruthy();
      for (const { name } of [SOUP, STEW, FRITTATA]) {
        expect(screen.queryByText(name)).not.toBeOnTheScreen();
      }
      expect(screen.getByLabelText('Eggs, Spinach')).toBeTruthy();
      expect(
        screen.getByTestId(recipesTestIDs.activeFiltersSummary),
      ).toBeTruthy();

      await act(async () => {
        useStore.setState({ apiReachable: true });
      });
      await allAnswered(server);
      expect(searches(server).at(-1)).toEqual({
        ...EGGS_AND_SPINACH,
        filters: { ...VEGETARIAN_DINNER, maxReadyTimeMinutes: 15 },
      });
      expect(screen.getByText('Spinach frittata')).toBeTruthy();
    });

    it('go again with the same ingredients on a pull after a search that failed', async () => {
      const { server } = await eggsAndSpinachForDinner([FRITTATA], {
        fails: new Error('boom'),
      });
      await act(async () => undefined);
      expect(screen.getByText(t('recipes.discoveryFailedTitle'))).toBeTruthy();

      server.recovers(CatalogRecipesByIngredientsDocument);
      await pull();
      await allAnswered(server);

      const [failed, retried] = searches(server);
      expect(retried).toEqual(failed);
      expect(retried).toEqual({
        ...EGGS_AND_SPINACH,
        filters: { ...VEGETARIAN_DINNER, maxReadyTimeMinutes: 30 },
      });
      expect(screen.getByText('Spinach frittata')).toBeTruthy();
    });
  });
});

describe('the ideas', () => {
  it('say so when they cannot be read', async () => {
    await openRecipes(
      {},
      new EdgeServer().fails(RandomCatalogRecipesDocument, new Error('boom')),
    );

    expect(screen.getByText(t('recipes.discoveryFailedTitle'))).toBeTruthy();
  });
});

describe('the pantry picker', () => {
  const openPicker = async (pantry: string[]) => {
    await openRecipes({ pantry });
    const user = userEvent.setup();
    await user.press(
      screen.getByTestId(recipesTestIDs.searchModeTab('ingredients')),
    );
    await user.press(screen.getByTestId(recipesTestIDs.ingredientPicker));
    return user;
  };

  it('unpicks a picked ingredient', async () => {
    const user = await openPicker(['Tomato', 'Beans']);

    await user.press(screen.getByText('Tomato'));
    await user.press(screen.getByText('Tomato'));

    expect(screen.queryByLabelText('Tomato')).not.toBeOnTheScreen();
  });

  // A name with commas is the several names the API reads in it.
  it('stops at what one search takes, and says so', async () => {
    const half = MAX_CATALOG_INGREDIENTS / 2;
    const names = [0, half].map(from =>
      Array.from(
        { length: half + 1 },
        (_, index) => `spice ${from + index}`,
      ).join(', '),
    );
    const user = await openPicker(names);

    for (const name of names) await user.press(screen.getByText(name));

    expect(toastService.info).toHaveBeenCalledWith(
      t('recipes.ingredientLimitReached', { count: MAX_CATALOG_INGREDIENTS }),
    );
  });

  it('asks for an ingredient when none picked can be searched', async () => {
    const tooLong = 'x'.repeat(MAX_CATALOG_INGREDIENT_LENGTH + 1);
    const user = await openPicker(['Tomato', tooLong]);

    await user.press(screen.getByText(tooLong));
    await user.press(
      screen.getByText(t('recipes.searchWithCount', { count: 1 })),
    );

    expect(alertService.alert).toHaveBeenCalledWith(
      t('recipes.noIngredientsSelectedTitle'),
      t('recipes.selectAtLeastOneIngredient'),
    );
  });
});
