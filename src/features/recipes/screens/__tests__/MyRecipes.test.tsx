import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry } from '#/test-utils/builders/pantry';
import {
  aRecipe,
  noOtherRecipes,
  unreadRecipes,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { kitTestIDs } from '#components/testIDs';
import { OwnRecipeMatchesDocument } from '#features/recipes/offline/recipeMatches.generated';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { recipeDetailScreens } from '../registration';

const t = translateIn('recipes');

const openMine = (seed: Seed[], server = new EdgeServer()) =>
  renderScreenOnDevice(
    recipeDetailScreens.MyRecipes,
    { name: 'MyRecipes' },
    {
      seed: [anAccount({ id: 'author-1' }), ...seed],
      link: server.link,
    },
  );

const goOffline = () =>
  useStore.setState({ isOnline: false, apiReachable: null });

const searchFor = (term: string) =>
  fireEvent.changeText(
    screen.getByPlaceholderText(t('recipes.myRecipesSearchPlaceholder')),
    term,
  );

/** What pulling a recipe's card offers. */
const pulled = (name: string) => {
  const card = screen.getByLabelText(new RegExp(`^${name}`));
  return {
    actions: card.props.accessibilityActions.map(
      (action: { name: string }) => action.name,
    ),
    press: (actionName: string) =>
      fireEvent(card, 'accessibilityAction', { nativeEvent: { actionName } }),
  };
};

const BOS_SOUP = aRecipe({
  id: 'r-3',
  name: 'Soup',
  author: { id: 'someone-else', name: 'Bo' },
});

afterEach(() => {
  useStore.setState({
    isOnline: true,
    apiReachable: null,
    selectedHomeId: null,
    selectedPantryId: null,
  });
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

    expect(pulled('Pasta').actions).toEqual(['edit', 'delete']);
    pulled('Pasta').press('delete');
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

  it('says on each card what the pantry holds of it, and again once the recipe changed', async () => {
    const toBuy = (...names: string[]) =>
      names.map(name => ({ id: `line-${name}`, name, item: null }));
    let short = toBuy('Milk', 'Yeast');
    const server = new EdgeServer().answersFrom(
      OwnRecipeMatchesDocument,
      () => ({
        me: {
          id: 'author-1',
          recipesConnection: {
            edges: [
              {
                node: {
                  id: 'r-1',
                  pantryMatch: {
                    servingsToCook: 4,
                    shortIngredients: short,
                    // Held in an amount nobody can tell, and matched to no food: to buy.
                    uncertainIngredients: [
                      {
                        id: 'line-Honey',
                        name: 'Honey',
                        item: { id: 'item-honey', version: 1 },
                      },
                      { id: 'line-Skewers', name: 'Skewers', item: null },
                    ],
                    expiredIngredients: [],
                    untrackedBasics: [],
                    hasDietaryConflict: false,
                  },
                },
              },
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      }),
    );
    const bread = (version: number) =>
      aRecipe({
        id: 'r-1',
        name: 'Bread',
        version,
        lines: ['Flour', 'Milk', 'Yeast', 'Honey', 'Skewers'].map(name => ({
          id: `line-${name}`,
          name,
        })),
      });
    useStore.setState({ isOnline: true, apiReachable: true });
    useStore.setState({ selectedHomeId: 'home-1' });
    openMine(
      [
        aHome({ id: 'home-1', pantries: ['pantry-1'] }),
        aPantry({ id: 'pantry-1', homeId: 'home-1', selected: true }),
        bread(1),
      ],
      server,
    );
    const counts = (used: number, count: number, missing: number) =>
      new RegExp(
        `^Bread.*${t('recipes.pantryCounts', { used, count, missing })}$`,
      );

    await server.answered(OwnRecipeMatchesDocument);
    expect(screen.getByLabelText(counts(2, 5, 3))).toBeOnTheScreen();

    short = toBuy('Milk');
    await act(async () => seedDevice(bread(2)));
    await server.answered(OwnRecipeMatchesDocument, 2);
    expect(screen.getByLabelText(counts(3, 5, 2))).toBeOnTheScreen();
  });
});
