import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { Diet } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { DEFAULT_FILTERS } from '#features/recipes/utils/recipeFilterOptions';
import { RecipeFilterSheet } from '../RecipeFilterSheet';

const t = translateIn('recipes');

const onApplyFilters = jest.fn();

const sheet = (visible: boolean) => (
  <RecipeFilterSheet
    visible={visible}
    onRequestClose={jest.fn()}
    activeFilters={DEFAULT_FILTERS}
    onApplyFilters={onApplyFilters}
    onSheetChange={jest.fn()}
  />
);

const VEGAN = () => t('recipeFilters.diets.vegan');
const snapTo = (index: number) =>
  fireEvent(screen.getByText(t('recipeFilters.title')), 'change', index);

beforeEach(() => jest.clearAllMocks());

describe('RecipeFilterSheet', () => {
  it('keeps the picks through a snap change, and commits them on close', () => {
    renderOnDevice(sheet(true));
    fireEvent.press(screen.getByRole('button', { name: VEGAN() }));

    snapTo(1);

    expect(
      screen.getByRole('button', { name: VEGAN(), selected: true }),
    ).toBeOnTheScreen();
    expect(onApplyFilters).not.toHaveBeenCalled();

    snapTo(-1);

    expect(onApplyFilters).toHaveBeenCalledWith(
      expect.objectContaining({ diet: [Diet.Vegan] }),
    );
  });

  it('ticks an intolerance as a checkbox', () => {
    renderOnDevice(sheet(true));
    const dairy = () =>
      screen.getByRole('checkbox', { name: t('recipes.intolerance.DAIRY') });
    expect(dairy()).not.toBeChecked();

    fireEvent.press(dairy());

    expect(dairy()).toBeChecked();
    snapTo(-1);
    expect(onApplyFilters).toHaveBeenCalledWith(
      expect.objectContaining({ intolerances: ['DAIRY'] }),
    );
  });

  it('opens again on the committed filters', () => {
    const view = renderOnDevice(sheet(true));
    fireEvent.press(screen.getByRole('button', { name: VEGAN() }));

    view.rerender(sheet(false));
    view.rerender(sheet(true));

    expect(
      screen.getByRole('button', { name: VEGAN(), selected: false }),
    ).toBeOnTheScreen();
  });
});
