import React from 'react';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { FlashList } from '@shopify/flash-list';
import {
  inputOf,
  recordMock,
  renderWithApollo,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { landSaves, savedRow } from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import type { SavedRecipeRow } from '#entities/recipe/savedRecipeRows.generated';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { t } from '#i18n';
import { RemoveRecipeFromFavoritesDocument } from '#features/recipes/graphql/recipe.generated';
import { FolderPicker } from '#features/recipes/components/FolderPicker';
import { TagPicker } from '#features/recipes/components/TagPicker';
import { kitTestIDs } from '#components/testIDs';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { SavedRecipes } from '../SavedRecipes';

jest.mock('#hooks/navigation/useAppNavigation');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

let log = operationLog();

/** A save of a recipe the device does not hold, listed from its card. */
const saveOf = (
  key: string,
  name: string,
  overrides: Partial<SavedRecipeRow> & { description?: string } = {},
): SavedRecipeRow => {
  const { description = null, ...fields } = overrides;
  const save = savedRow({
    id: `sr-${key}`,
    recipeId: `recipe-${key}`,
    folder: null,
    ...fields,
  });
  return {
    ...save,
    recipe: save.recipe && { ...save.recipe, name, description },
  };
};

const APPLE = saveOf('apple', 'Apple pie', {
  folder: 'Weeknights',
  tags: ['Quick'],
  description: 'A crumble top',
  createdAt: '2026-11-03T10:00:00.000Z',
});
const BANANA = saveOf('banana', 'Banana bread', {
  tags: ['Vegan'],
  createdAt: '2026-11-02T10:00:00.000Z',
});
const CARROT = saveOf('carrot', 'Carrot cake', {
  folder: 'Weeknights',
  tags: ['Party'],
  createdAt: '2026-11-01T10:00:00.000Z',
});

function openSaved({
  answers = [],
}: { answers?: ReturnType<typeof recordMock>[] } = {}) {
  return renderWithApollo(<SavedRecipes />, {
    links: [log.link],
    operationMocks: answers.map(answer => answer.mock),
  });
}

/** The saved list, the one list with a pull to refresh (the pickers' have none). */
const savedList = () => {
  const list = screen
    .UNSAFE_getAllByType(FlashList)
    .find(candidate => candidate.props.refreshControl);
  if (!list) throw new Error('no saved list on screen');
  return list;
};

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

/** The recipes the list shows, by name. */
const shown = () =>
  ['Apple pie', 'Banana bread', 'Carrot cake'].filter(
    name => screen.queryByLabelText(name) !== null,
  );

beforeEach(() => {
  jest.clearAllMocks();
  log = operationLog();
  resetSessionScopedStores();
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'user-1',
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
  jest.restoreAllMocks();
});

describe('the saved list', () => {
  it('shows each saved recipe, newest first, and opens one', async () => {
    landSaves([BANANA, APPLE]);
    openSaved();

    expect(shown()).toEqual(['Apple pie', 'Banana bread']);
    await userEvent.setup().press(screen.getByLabelText('Apple pie'));

    expect(mockNav.toRecipeDetail).toHaveBeenCalledWith({
      recipeId: 'recipe-apple',
    });
  });

  it('lists offline from the saves the device holds', () => {
    landSaves([APPLE, BANANA]);
    useStore.setState({ isOnline: false, apiReachable: null });

    openSaved();

    expect(shown()).toEqual(['Apple pie', 'Banana bread']);
  });

  it('says offline, never that none are saved, while the device holds none', () => {
    useStore.setState({ isOnline: false, apiReachable: null });

    openSaved();

    expect(
      screen.queryByText(t('recipes.savedRecipesEmptyTitle')),
    ).not.toBeOnTheScreen();
    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
  });

  it('takes one off at once, and sends its removal', async () => {
    landSaves([APPLE]);
    const removed = recordMock(RemoveRecipeFromFavoritesDocument, {
      held: true,
    });
    openSaved({ answers: [removed] });

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('recipes.removeFromSavedA11y')));
    await log.requested(RemoveRecipeFromFavoritesDocument);

    expect(shown()).toEqual([]);
    expect(inputOf(removed.fired[0] ?? {})).toMatchObject({
      recipeId: 'recipe-apple',
    });
  });

  it('says none are saved when none are', () => {
    landSaves([]);
    openSaved();

    expect(screen.getByText(t('recipes.savedRecipesEmptyTitle'))).toBeTruthy();
  });

  it('reads nothing signed out, and says none are saved', () => {
    useStore.setState({ user: null });
    openSaved();

    expect(screen.getByText(t('recipes.savedRecipesEmptyTitle'))).toBeTruthy();
    expect(screen.queryByText(t('dataState.errorTitle'))).not.toBeOnTheScreen();
  });

  it('asks the feed again on a pull', async () => {
    landSaves([APPLE]);
    const catchUp = jest.spyOn(feedEngine, 'catchUp');
    openSaved();

    await act(async () => {
      await savedList().props.refreshControl.props.onRefresh();
    });

    expect(catchUp).toHaveBeenCalled();
  });
});

describe('a search', () => {
  it('finds a recipe by its name or its description', async () => {
    landSaves([APPLE, BANANA, CARROT]);
    openSaved();

    await search('carrot');
    expect(shown()).toEqual(['Carrot cake']);

    await search('crumble');
    expect(shown()).toEqual(['Apple pie']);
  });

  it('names what it looked for when nothing matches', async () => {
    landSaves([APPLE, BANANA]);
    openSaved();

    await search('lasagna');

    expect(
      screen.getByText(t('empty.noResultsFor', { query: 'lasagna' })),
    ).toBeTruthy();
  });
});

describe('the folder filter', () => {
  it('shows the picked folder, names it, and clears with All', async () => {
    landSaves([APPLE, BANANA, CARROT]);
    openSaved();
    const user = userEvent.setup();
    expect(tab('all')).toBeSelected();
    expect(tab('folder')).not.toBeSelected();

    await user.press(tab('folder'));
    await user.press(
      within(screen.UNSAFE_getByType(FolderPicker)).getByText('Weeknights'),
    );

    expect(shown()).toEqual(['Apple pie', 'Carrot cake']);
    expect(within(tab('folder')).getByText('Weeknights')).toBeTruthy();
    expect(tab('folder')).toBeSelected();
    expect(tab('all')).not.toBeSelected();

    await user.press(tab('all'));
    expect(shown()).toEqual(['Apple pie', 'Banana bread', 'Carrot cake']);
  });

  it('clears the search with the rest', async () => {
    landSaves([APPLE, BANANA]);
    openSaved();
    const user = userEvent.setup();
    await search('pie');
    await user.press(tab('folder'));
    await user.press(
      within(screen.UNSAFE_getByType(FolderPicker)).getByText('Weeknights'),
    );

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
    landSaves([saveOf('plain', 'Plain rice')]);
    openSaved();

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
    landSaves([APPLE, BANANA, CARROT]);
    openSaved();
    const user = userEvent.setup();

    await user.press(tab('tags'));
    const picker = within(screen.UNSAFE_getByType(TagPicker));
    await user.press(picker.getByText('Party'));
    await user.press(picker.getByText('Vegan'));

    expect(shown()).toEqual(['Banana bread', 'Carrot cake']);
    expect(
      within(tab('tags')).getByText(t('recipes.tagCount', { count: 2 })),
    ).toBeTruthy();
  });
});
