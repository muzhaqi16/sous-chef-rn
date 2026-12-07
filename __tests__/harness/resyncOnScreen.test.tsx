import React from 'react';
import { createStaticNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { TabBarActionsProvider } from '#context/TabBarActionsContext';
import { anAccount } from '#/test-utils/builders/account';
import {
  appForegrounded,
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useRecipeMissingIngredients } from '#features/recipes/hooks/useRecipeMissingIngredients';
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import { HomeTabs } from '#navigation/stacks/HomeTabs';
import { navigationRef } from '#services/NavigationService';

// The resync reads which tab is on screen from a real container, whose
// navigators read a real safe-area context (`use()` takes nothing else).
jest.unmock('@react-navigation/native');
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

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

const Navigation = createStaticNavigation(
  createNativeStackNavigator({ screens: { Home: HomeTabs } }),
);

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
  renderOnDevice(
    <TabBarActionsProvider>
      <Navigation ref={navigationRef} />
    </TabBarActionsProvider>,
    {
      seed: [anAccount({ id: 'user-1' })],
      link: server.link,
      resync: true,
    },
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
