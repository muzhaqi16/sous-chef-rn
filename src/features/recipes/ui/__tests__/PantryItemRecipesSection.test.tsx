import { fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { CatalogRecipesForItemDocument } from '#features/recipes/hooks/useRecipeSuggestionsForItem.generated';
import { translateIn } from '#i18n';
import { PantryItemRecipesSection } from '../PantryItemRecipesSection';

const t = translateIn('recipes');

/** The recipes that use tomatoes, once `server` has answered. */
async function openSection(server: EdgeServer) {
  renderOnDevice(<PantryItemRecipesSection itemName="Tomatoes" />, {
    screens: { RecipeDetail: standIn },
    link: server.link,
  });
  await server.answered(CatalogRecipesForItemDocument);
}

describe('PantryItemRecipesSection', () => {
  it('opens a suggestion with what its card shows', async () => {
    await openSection(
      new EdgeServer().answers(CatalogRecipesForItemDocument, {
        catalogRecipesByIngredients: {
          matches: [
            {
              recipe: {
                __typename: 'CatalogRecipeHit',
                provider: 'SPOONACULAR',
                providerRecipeId: '42',
                name: 'Tomato soup',
                imageUrl: 'https://img.example.com/42.jpg',
              },
            },
          ],
        },
      }),
    );

    fireEvent.press(screen.getByText('Tomato soup'));

    expect(
      screen.getByText(
        standInText('RecipeDetail', {
          catalog: {
            provider: 'SPOONACULAR',
            externalId: '42',
            name: 'Tomato soup',
            imageUrl: 'https://img.example.com/42.jpg',
          },
        }),
      ),
    ).toBeVisible();
  });

  it('says the suggestions could not be read, never that there are none', async () => {
    await openSection(
      new EdgeServer().fails(CatalogRecipesForItemDocument, new Error('500')),
    );

    expect(screen.queryByText(t('recipes.noneForItem'))).toBeNull();
    expect(screen.getByText(t('labels.tryAgain'))).toBeVisible();
  });
});
