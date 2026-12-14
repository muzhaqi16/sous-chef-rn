import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { t } from '#i18n';
import { IngredientSelectorSheet } from '../IngredientSelectorSheet';

/** Nine items, so the sheet offers its search. */
const pantryItems = () =>
  [
    'Apples',
    'Basil',
    'Carrots',
    'Dates',
    'Eggs',
    'Flour',
    'Garlic',
    'Honey',
    'Rice',
  ].map(name => ({ id: name, name }));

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
    renderOnDevice(sheet(true));
    fireEvent.changeText(search(), 'garl');
    await drainTimers();
    expect(screen.queryByText('Apples')).toBeNull();

    snapTo(2);
    await drainTimers();

    expect(screen.getByText('Garlic')).toBeOnTheScreen();
    expect(screen.queryByText('Apples')).toBeNull();
  });

  it('announces each ingredient as a checkbox, ticked when picked', async () => {
    held.selectedIngredients = new Set(['Basil']);
    renderOnDevice(sheet(true));
    await drainTimers();

    expect(screen.getByRole('checkbox', { name: 'Basil' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Apples' })).not.toBeChecked();
  });

  it('opens again with no search', async () => {
    const view = renderOnDevice(sheet(true));
    fireEvent.changeText(search(), 'garl');
    await drainTimers();

    view.rerender(sheet(false));
    await drainTimers();
    view.rerender(sheet(true));
    await drainTimers();

    expect(screen.getByText('Apples')).toBeOnTheScreen();
  });
});
