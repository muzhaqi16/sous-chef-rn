import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aRecipe,
  noOtherRecipes,
  unreadRecipes,
} from '#/test-utils/builders/recipe';
import { renderScreenOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { kitTestIDs } from '#components/testIDs';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { recipeDetailScreens } from '../registration';

const t = translateIn('recipes');

const openMine = (seed: Seed[]) =>
  renderScreenOnDevice(
    recipeDetailScreens.MyRecipes,
    { name: 'MyRecipes' },
    { seed: [anAccount({ id: 'author-1' }), ...seed] },
  );

const goOffline = () =>
  useStore.setState({ isOnline: false, apiReachable: null });

const searchFor = (term: string) =>
  fireEvent.changeText(
    screen.getByPlaceholderText(t('recipes.myRecipesSearchPlaceholder')),
    term,
  );

/** Presses the bin of the first recipe listed. */
const deleteFirst = async () => {
  const [bin] = screen.getAllByLabelText(t('recipes.deleteRecipeA11y'));
  if (!bin) throw new Error('no recipe to delete');
  await userEvent.setup().press(bin);
};

const BOS_SOUP = aRecipe({
  id: 'r-3',
  name: 'Soup',
  author: { id: 'someone-else', name: 'Bo' },
});

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('MyRecipes', () => {
  it("lists the person's recipes the device holds, offline too, and no one else's, less one they delete", async () => {
    goOffline();
    openMine([
      aRecipe({ id: 'r-1', name: 'Pasta' }),
      aRecipe({ id: 'r-2', name: 'Salad' }),
      BOS_SOUP,
    ]);

    expect(screen.getByText('Pasta')).toBeOnTheScreen();
    expect(screen.getByText('Salad')).toBeOnTheScreen();
    expect(screen.queryByText('Soup')).toBeNull();

    await deleteFirst();
    // Asked first, naming it: nothing goes until the answer.
    const [, asked, buttons] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    expect(asked).toBe(
      t('labels.areYouSureYouWantToDeleteThisCannotBeUndone', {
        name: 'Pasta',
      }),
    );
    expect(screen.getByText('Pasta')).toBeOnTheScreen();

    await act(async () => {
      buttons?.find(({ text }) => text === t('labels.delete'))?.onPress?.();
    });
    expect(screen.queryByText('Pasta')).toBeNull();
    expect(screen.getByText('Salad')).toBeOnTheScreen();
  });

  it('waits while the device does not hold every recipe', () => {
    openMine([]);

    expect(screen.getByTestId(kitTestIDs.stateLoading)).toBeOnTheScreen();
  });

  it('lists what it holds while a recipe the person reaches is still being read', () => {
    openMine([aRecipe({ id: 'r-1', name: 'Pasta' }), unreadRecipes('r-9')]);

    expect(screen.getByText('Pasta')).toBeOnTheScreen();
    expect(screen.queryByTestId(kitTestIDs.stateLoading)).toBeNull();
  });

  it('says offline why the rest is not coming yet', () => {
    goOffline();
    openMine([aRecipe({ id: 'r-1', name: 'Pasta' }), unreadRecipes('r-9')]);

    expect(screen.getByText('Pasta')).toBeOnTheScreen();
    expect(screen.getByText(t('errors.offlineNoMorePages'))).toBeOnTheScreen();
  });

  it('says offline, never "no recipes", while the device holds none', () => {
    goOffline();
    openMine([]);

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeOnTheScreen();
    expect(screen.queryByText(t('recipes.myRecipesEmptyTitle'))).toBeNull();
  });

  it('says there are none once the device holds every recipe it reaches', () => {
    openMine([noOtherRecipes()]);

    expect(
      screen.getByText(t('recipes.myRecipesEmptyTitle')),
    ).toBeOnTheScreen();
  });

  it('searches them on the device by name or description, and names a term none matches', () => {
    openMine([
      aRecipe({ id: 'r-1', name: 'Pasta bake' }),
      aRecipe({ id: 'r-2', name: 'Salad', description: 'With pasta' }),
      aRecipe({ id: 'r-3', name: 'Soup' }),
    ]);

    searchFor('pasta');
    expect(screen.getByText('Pasta bake')).toBeOnTheScreen();
    expect(screen.getByText('Salad')).toBeOnTheScreen();
    expect(screen.queryByText('Soup')).toBeNull();

    searchFor('Banana');
    expect(
      screen.getByText(t('empty.noResultsFor', { query: 'Banana' })),
    ).toBeOnTheScreen();
    expect(screen.queryByText(t('recipes.myRecipesEmptyTitle'))).toBeNull();
  });
});
