import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { expiryFromDays } from '#domain/expiry';
import type { IngredientChoice } from '#features/recipes/domain/ingredientChoices';
import { translateIn } from '#i18n';
import { IngredientSelectorSheet } from '../IngredientSelectorSheet';

const t = translateIn('recipes');

/** Nine foods, so the sheet offers its search. */
const pantryItems = (): IngredientChoice[] =>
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
  ].map(name => ({ id: name, name, expiry: null }));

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

  it('says under a food that it runs out soon, and nothing of a later date', () => {
    held.pantryItems = [
      { id: 'milk', name: 'Milk', expiry: expiryFromDays(1, 'LABEL') },
      { id: 'rice', name: 'Rice', expiry: expiryFromDays(90, 'LABEL') },
    ];
    renderOnDevice(sheet(true));

    const [milk, rice] = screen.getAllByRole('checkbox');
    expect(
      within(milk!).getByText(t('labels.expiresTomorrow')),
    ).toBeOnTheScreen();
    expect(rice).toHaveTextContent('Rice');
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
