import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import { IngredientSelectorSheet } from '../IngredientSelectorSheet';

const t = translateIn('recipes');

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

/** Types a term: the bar reports it after its 250 ms pause, and the list
 * filters by it 150 ms later (`useDeferredSearch`). */
const searchFor = async (term: string) => {
  fireEvent.changeText(
    screen.getByPlaceholderText(t('recipes.searchIngredientsPlaceholder')),
    term,
  );
  await act(() => jest.advanceTimersByTimeAsync(250));
  await act(() => jest.advanceTimersByTimeAsync(150));
};
const snapTo = (index: number) =>
  fireEvent(screen.getByText(t('recipes.selectIngredients')), 'change', index);

beforeEach(() => {
  held = source();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('IngredientSelectorSheet', () => {
  it('keeps its search through a snap change', async () => {
    jest.useFakeTimers();
    renderOnDevice(sheet(true));
    await searchFor('garl');
    expect(screen.queryByText('Apples')).toBeNull();

    snapTo(2);

    expect(screen.getByText('Garlic')).toBeOnTheScreen();
    expect(screen.queryByText('Apples')).toBeNull();
  });

  it('announces each ingredient as a checkbox, ticked when picked', async () => {
    held.selectedIngredients = new Set(['Basil']);
    renderOnDevice(sheet(true));

    expect(screen.getByRole('checkbox', { name: 'Basil' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Apples' })).not.toBeChecked();
  });

  it('opens again with no search', async () => {
    jest.useFakeTimers();
    const view = renderOnDevice(sheet(true));
    await searchFor('garl');
    expect(screen.queryByText('Apples')).toBeNull();

    view.rerender(sheet(false));
    view.rerender(sheet(true));

    expect(screen.getByText('Apples')).toBeOnTheScreen();
  });
});
