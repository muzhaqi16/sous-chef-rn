'use no memo';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { theSaves, type SaveSeed } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { t } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { Diet, ExternalSource } from '#graphql/generated/schemaTypes';
import { OpenCatalogRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import {
  SearchRecipesConnectionDocument,
  type SearchRecipesConnectionQuery,
} from '#features/recipes/hooks/useRecipeSearch.generated';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { MealTimesDocument } from '#features/today/hooks/useMealIsOver.generated';
import { kitTestIDs } from '#components/testIDs';
import { useOpenedCatalogRecipesStore } from '#features/recipes/store/openedCatalogRecipes';
import { AddMealSheet } from '../AddMealSheet';
import { RecipePreviewSheet } from '../RecipePreviewSheet';

jest.mock('#components/atoms/Icon', () => ({
  Icon: () => null,
}));

jest.mock('#components/atoms/CachedImage', () => ({
  CachedImage: () => null,
}));
jest.mock('#components/molecules/SearchBar', () => {
  const R = require('react');
  const { TextInput } = require('react-native');
  return {
    SearchBar: R.forwardRef(
      (
        props: {
          placeholder?: string;
          onChangeText?: (text: string) => void;
          onSubmitEditing?: () => void;
          maxLength?: number;
        },
        ref: React.Ref<{
          clear: () => void;
          focus: () => void;
          blur: () => void;
          getValue: () => string;
          setValue: (value: string) => void;
        }>,
      ) => {
        const text = R.useRef('');
        R.useImperativeHandle(ref, () => ({
          clear: jest.fn(),
          focus: jest.fn(),
          blur: jest.fn(),
          getValue: () => text.current,
          setValue: jest.fn(),
        }));
        return (
          <TextInput
            placeholder={props.placeholder}
            onChangeText={(next: string) => {
              text.current = next;
              props.onChangeText?.(next);
            }}
            onSubmitEditing={props.onSubmitEditing}
            maxLength={props.maxLength}
            testID="search-bar"
          />
        );
      },
    ),
  };
});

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

const typeAndSearch = (text: string) => {
  fireEvent.changeText(searchField(), text);
  fireEvent(searchField(), 'submitEditing');
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AddMealSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('your saved recipes', () => {
    it('says there are none when the device holds none', () => {
      openSheet(undefined, undefined, []);

      expect(screen.getByText(t('addMealSheet.noSavedRecipes'))).toBeTruthy();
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

      expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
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

        fireEvent.press(screen.getByLabelText('Quick add Pasta Carbonara'));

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

      fireEvent.press(screen.getByLabelText('Quick add Pasta Carbonara'));

      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith('r1', 'DESSERT');
    });
  });

  it('stops the search at the longest query the API takes', () => {
    openSheet();
    expect(screen.getByTestId('search-bar').props.maxLength).toBe(200);
  });

  it('shows its title and every meal type', () => {
    openSheet();
    expect(screen.getByText('Add a meal')).toBeTruthy();
    expect(screen.getByText('Breakfast')).toBeTruthy();
    expect(screen.getByText('Lunch')).toBeTruthy();
    expect(screen.getByText('Dinner')).toBeTruthy();
    expect(screen.getByText('Snack')).toBeTruthy();
    expect(screen.getByText('Brunch')).toBeTruthy();
    expect(screen.getByText('Dessert')).toBeTruthy();
  });

  it('renders recipe servings and time metadata', () => {
    openSheet();
    expect(screen.getByText(/30 min • 4 servings/)).toBeTruthy();
    expect(screen.getByText(/15 min • 2 servings/)).toBeTruthy();
  });

  it('leaves an unpublished recipe out of the picker, searching included', () => {
    openSheet(undefined, undefined, [
      PASTA,
      SALAD,
      { recipeId: 'r-gone', card: null },
    ]);

    fireEvent.changeText(
      screen.getByPlaceholderText('Search recipes or add a custom meal...'),
      'Pasta',
    );

    expect(screen.getByText('Pasta Carbonara')).toBeTruthy();
    expect(screen.queryByText('Chicken Salad')).toBeNull();
  });

  it('shows custom meal option when search query has text', () => {
    openSheet();
    const searchInput = screen.getByPlaceholderText(
      'Search recipes or add a custom meal...',
    );
    fireEvent.changeText(searchInput, 'Tacos');
    expect(screen.getByText(/Add "Tacos" as custom meal/)).toBeTruthy();
  });

  it('keeps "Your Recipes" section header while searching with matches', () => {
    openSheet();
    expect(screen.getByText('Your Recipes')).toBeTruthy();
    const searchInput = screen.getByPlaceholderText(
      'Search recipes or add a custom meal...',
    );
    fireEvent.changeText(searchInput, 'Pasta');
    // The header labels the saved-recipe matches, separating them from the
    // API results rendered below.
    expect(screen.getByText('Your Recipes')).toBeTruthy();
  });

  it('drops "Your Recipes" section header when no saved recipe matches', () => {
    openSheet();
    expect(screen.getByText('Your Recipes')).toBeTruthy();
    const searchInput = screen.getByPlaceholderText(
      'Search recipes or add a custom meal...',
    );
    fireEvent.changeText(searchInput, 'zzz');
    expect(screen.queryByText('Your Recipes')).toBeNull();
  });

  it('narrows the saved-recipe rows to search matches', () => {
    openSheet();
    expect(screen.getByText('Pasta Carbonara')).toBeTruthy();
    expect(screen.getByText('Chicken Salad')).toBeTruthy();

    const searchInput = screen.getByPlaceholderText(
      'Search recipes or add a custom meal...',
    );
    fireEvent.changeText(searchInput, 'pasta');

    // Matching is case-insensitive and drops non-matching rows from the list
    // itself, rather than rendering them as empty cells.
    expect(screen.getByText('Pasta Carbonara')).toBeTruthy();
    expect(screen.queryByText('Chicken Salad')).toBeNull();
  });

  it('shows the no-results message once the catalog search settles empty', async () => {
    const server = openSheet();
    fireEvent.changeText(searchField(), 'zzz');

    expect(screen.queryByText('Pasta Carbonara')).toBeNull();
    expect(screen.queryByText('Chicken Salad')).toBeNull();
    expect(screen.queryByText('No recipes match your search')).toBeNull();

    fireEvent.press(screen.getByText('Search all recipes for "zzz"'));

    await drainTimers();
    expect(server.requestsFor(SearchRecipesConnectionDocument)).toHaveLength(1);
    expect(screen.getByText('No recipes match your search')).toBeTruthy();
  });

  describe('offline', () => {
    beforeEach(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    afterEach(() => {
      useStore.setState({ isOnline: true, apiReachable: null });
    });

    it('offers no catalog search, and says a wider one needs a connection', () => {
      openSheet();
      fireEvent.changeText(searchField(), 'zzz');

      expect(screen.queryByText('Search all recipes for "zzz"')).toBeNull();
      expect(screen.queryByText('No recipes match your search')).toBeNull();
      expect(
        screen.getByText(t('empty.noHeldMatchFor', { query: 'zzz' })),
      ).toBeTruthy();
      expect(
        screen.getByText(t('empty.widerSearchNeedsConnection')),
      ).toBeTruthy();
    });

    it('keeps the matches it holds, and says the rest needs a connection', () => {
      openSheet();
      fireEvent.changeText(searchField(), 'pasta');

      expect(screen.getByText('Pasta Carbonara')).toBeTruthy();
      expect(
        screen.getByText(t('errors.offlineSearchUnavailable')),
      ).toBeTruthy();
    });
  });

  it('asks the catalog only when Search is pressed, never while typing', async () => {
    const server = openSheet();

    for (const text of ['Lasa', 'Lasag', 'Lasagn', 'Lasagna']) {
      fireEvent.changeText(searchField(), text);
    }
    await drainTimers();
    expect(screen.getByText('Search all recipes for "Lasagna"')).toBeTruthy();
    expect(server.requestsFor(SearchRecipesConnectionDocument)).toEqual([]);

    fireEvent(searchField(), 'submitEditing');

    await drainTimers();
    expect(server.requestsFor(SearchRecipesConnectionDocument)).toEqual([
      expect.objectContaining({ query: 'Lasagna' }),
    ]);
    expect(screen.queryByText('Search all recipes for "Lasagna"')).toBeNull();
  });

  describe('a saved recipe', () => {
    it('is planned by its +, and the sheet closes', () => {
      openSheet();
      fireEvent.press(screen.getByLabelText('Quick add Pasta Carbonara'));

      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith(
        'r1',
        expect.anything(),
      );
      expect(defaultProps.onClose).toHaveBeenCalled();
    });

    it('opens its preview on a tap, and plans nothing', () => {
      openSheet();
      fireEvent.press(screen.getByText('Pasta Carbonara'));

      expect(
        screen.getByLabelText(
          t('labels.addNamed', { name: 'Pasta Carbonara' }),
        ),
      ).toBeTruthy();
      expect(defaultProps.onAddRecipe).not.toHaveBeenCalled();
      expect(defaultProps.onClose).not.toHaveBeenCalled();
    });

    it('is planned from its preview, on the meal picked', () => {
      openSheet(<AddMealSheet {...defaultProps} initialMealType="LUNCH" />);
      fireEvent.press(screen.getByText('Pasta Carbonara'));
      fireEvent.press(
        screen.getByTestId(mealPlanTestIDs.recipePreviewAddButton),
      );

      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith('r1', 'LUNCH');
      expect(defaultProps.onClose).toHaveBeenCalled();
    });

    it('leaves the search as it was when the preview goes back', () => {
      openSheet();
      fireEvent.changeText(searchField(), 'pasta');
      fireEvent.press(screen.getByText('Pasta Carbonara'));
      fireEvent.press(screen.getByTestId(kitTestIDs.headerBackButton));

      expect(screen.UNSAFE_getByType(RecipePreviewSheet).props.recipe).toBe(
        null,
      );
      expect(screen.getAllByText('Pasta Carbonara')).not.toHaveLength(0);
      expect(screen.queryByText('Chicken Salad')).toBeNull();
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
      typeAndSearch('Lasagna');
      await drainTimers();
    };

    it('is opened through the API by its provider and id, then planned', async () => {
      const server = opening();
      await searchLasagna(server);
      fireEvent.press(screen.getByLabelText('Quick add Lasagna'));

      await drainTimers();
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
      fireEvent.press(screen.getByText('Lasagna'));
      await server.answered(OpenCatalogRecipeDocument);

      expect(
        screen.getByLabelText(t('labels.addNamed', { name: 'Lasagna' })),
      ).toBeTruthy();
      expect(defaultProps.onAddRecipe).not.toHaveBeenCalled();

      fireEvent.press(
        screen.getByTestId(mealPlanTestIDs.recipePreviewAddButton),
      );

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
      fireEvent.press(screen.getByLabelText('Quick add Lasagna'));

      await drainTimers();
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
      typeAndSearch('Stew');
      await drainTimers();
      fireEvent.press(screen.getByLabelText('Quick add Beef Stew'));

      expect(defaultProps.onAddRecipe).toHaveBeenCalledWith(
        'r9',
        expect.anything(),
      );
      expect(server.requestsFor(OpenCatalogRecipeDocument)).toEqual([]);
    });

    it('is listed once when it is also saved', async () => {
      openSheet(
        undefined,
        searching([held('r1', 'Pasta Carbonara'), held('r10', 'Pasta Bake')]),
      );
      typeAndSearch('Pasta');

      await drainTimers();
      expect(screen.getByText('Pasta Bake')).toBeTruthy();
      expect(screen.getAllByText('Pasta Carbonara')).toHaveLength(1);
    });

    it('is listed once when it is saved but its name does not hold the search', async () => {
      openSheet(undefined, searching([held('r2', 'Chicken Salad')]));
      typeAndSearch('chiken');

      await drainTimers();
      expect(screen.getByText('Chicken Salad')).toBeTruthy();
      expect(screen.getAllByText('Chicken Salad')).toHaveLength(1);
    });
  });
});
