import React from 'react';
import { act } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { anAccount } from '#/test-utils/builders/account';
import {
  appForegrounded,
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useRecipeMissingIngredients } from '#features/recipes/hooks/useRecipeMissingIngredients';
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import { HomeTabs } from '#navigation/stacks/HomeTabs';
import { navigationRef } from '#services/NavigationService';

// Each home tab stands in for its stack: what the tab asks, by its own id.
jest.mock('#navigation/stacks/TodayStack', () => ({
  TodayStack: () => mockTab('today'),
}));
jest.mock('#navigation/stacks/PantryStack', () => ({
  PantryStack: () => mockTab('pantry'),
}));
jest.mock('#navigation/stacks/ShoppingListStack', () => ({
  ShoppingListStack: () => mockTab('lists'),
}));
jest.mock('#navigation/stacks/RecipeStack', () => ({
  RecipeStack: () => mockTab('recipes'),
}));
jest.mock('#navigation/stacks/MealPlanStack', () => ({
  MealPlanStack: () => mockTab('plans'),
}));

/** Stands in for a screen: what a recipe lacks, as the server matched it. */
function Missing({ recipeId }: { recipeId: string }) {
  const missing = useRecipeMissingIngredients(recipeId);
  return <Text>{missing ? [...missing].join(', ') : 'Not known'}</Text>;
}

function mockTab(id: string) {
  return <Missing recipeId={id} />;
}

const showTab = (screen: 'Today' | 'Pantry') => {
  act(() => {
    navigationRef.navigate('Home', { screen });
  });
};

it('leaves a home tab the app hides unread until it is shown', async () => {
  const server = new EdgeServer().answersFrom(
    RecipeMissingIngredientsDocument,
    ({ id }) => ({
      recipe: { id, missingIngredientsConnection: { edges: [] } },
    }),
  );
  const asked = () =>
    server.requestsFor(RecipeMissingIngredientsDocument).map(({ id }) => id);
  // The resync reads which tab is on screen from the app's tabs.
  renderScreenOnDevice(
    HomeTabs,
    { name: 'Home' },
    { seed: [anAccount({ id: 'user-1' })], link: server.link, resync: true },
  );
  // A tab's screen renders, and asks, once its navigator has committed.
  await server.requested(RecipeMissingIngredientsDocument);
  await server.answered(RecipeMissingIngredientsDocument);
  showTab('Pantry');
  await server.requested(RecipeMissingIngredientsDocument, 2);
  await server.answered(RecipeMissingIngredientsDocument, 2);

  await appForegrounded();
  await server.answered(RecipeMissingIngredientsDocument, 3);
  expect(asked()).toEqual(['today', 'pantry', 'pantry']);

  showTab('Today');
  await server.answered(RecipeMissingIngredientsDocument, 4);
  expect(asked()).toEqual(['today', 'pantry', 'pantry', 'today']);
});
