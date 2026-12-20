import { screen, userEvent, within } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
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
import type { Seed } from '#/test-utils/builders/seed';
import { kitTestIDs } from '#components/testIDs';
import { RemoveRecipeFromFavoritesDocument } from '#features/recipes/graphql/recipe.generated';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { t, type TranslationKey } from '#i18n';
import { useStore } from '#store';
import { recipeDetailScreens } from '../registration';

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
    await userEvent
      .setup()
      .press(screen.getByLabelText(t('recipes.removeFromSavedA11y')));
    await server.receives(RemoveRecipeFromFavoritesDocument);

    expect(server.requestsFor(RemoveRecipeFromFavoritesDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ recipeId: 'recipe-gone' }),
      }),
    ]);
  });

  it('takes one off at once, and sends its removal', async () => {
    const server = openSaved([theSaves(APPLE)]);

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('recipes.removeFromSavedA11y')));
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
  it.each<[string, Seed[], TranslationKey]>([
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
