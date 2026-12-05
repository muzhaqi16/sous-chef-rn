import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderWithApollo } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { heldStacks, landPantry } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import type { PantryListNode } from '#features/pantry/components/pantryDisplay/renderItem';
import { t } from '#i18n';
import { IngredientSelectorSheet } from '../IngredientSelectorSheet';

holdListsInReplica();

/** Nine held stacks, so the sheet offers its search. */
function pantryItems(): PantryListNode[] {
  landPantry({
    id: 'pantry-1',
    items: [
      'Apples',
      'Basil',
      'Carrots',
      'Dates',
      'Eggs',
      'Flour',
      'Garlic',
      'Honey',
      'Rice',
    ].map(itemName => ({ id: itemName, itemName })),
  });
  return heldStacks('pantry-1').map(row => ({
    ...row,
    __typename: 'PantryItem',
  }));
}

const source = () => ({
  pantryItems: pantryItems(),
  selectedIngredients: new Set<string>(),
  toggleIngredient: jest.fn(),
  clearSelectedIngredients: jest.fn(),
  handleIngredientSearch: jest.fn(() => Promise.resolve()),
});

let held: ReturnType<typeof source>;

const sheet = (visible: boolean) => (
  <IngredientSelectorSheet
    visible={visible}
    screen={held}
    onSheetChange={jest.fn()}
  />
);

const search = () =>
  screen.getByPlaceholderText(t('recipes.searchIngredientsPlaceholder'));
const snapTo = (index: number) =>
  fireEvent(screen.getByText(t('recipes.selectIngredients')), 'change', index);

beforeEach(() => {
  held = source();
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('IngredientSelectorSheet', () => {
  it('keeps its search through a snap change', async () => {
    renderWithApollo(sheet(true));
    fireEvent.changeText(search(), 'garl');
    await drainTimers();
    expect(screen.queryByText('Apples')).toBeNull();

    snapTo(2);
    await drainTimers();

    expect(screen.getByText('Garlic')).toBeOnTheScreen();
    expect(screen.queryByText('Apples')).toBeNull();
  });

  it('opens again with no search', async () => {
    const view = renderWithApollo(sheet(true));
    fireEvent.changeText(search(), 'garl');
    await drainTimers();

    view.rerender(sheet(false));
    await drainTimers();
    view.rerender(sheet(true));
    await drainTimers();

    expect(screen.getByText('Apples')).toBeOnTheScreen();
  });
});
