import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import type { IngredientFormState } from '#features/recipes/types';
import { RecipeIngredientList } from '../RecipeIngredientList';

const t = translateIn('recipes');

const ingredient = (
  overrides: Partial<IngredientFormState>,
): IngredientFormState => ({
  id: 'tmp-1',
  name: 'Flour',
  quantity: 1,
  isOptional: false,
  sortOrder: 0,
  ...overrides,
});

const onEditIngredient = jest.fn();
const onRemoveIngredient = jest.fn();

const renderList = (ingredients: IngredientFormState[]) =>
  render(
    <RecipeIngredientList
      ingredients={ingredients}
      onEditIngredient={onEditIngredient}
      onRemoveIngredient={onRemoveIngredient}
      onAddIngredient={jest.fn()}
    />,
  );

beforeEach(() => jest.clearAllMocks());

describe('RecipeIngredientList', () => {
  it('renders a fractional quantity as a cooking fraction', () => {
    renderList([ingredient({ quantity: 1.25 })]);
    expect(screen.getByText('1 1/4')).toBeTruthy();
  });

  it('rounds a quantity no fraction fits to three decimals', () => {
    renderList([ingredient({ quantity: 177.4412 })]);
    expect(screen.getByText('177.441')).toBeTruthy();
  });

  it('shows the unit after the amount', () => {
    renderList([ingredient({ quantity: 2, unitLabel: 'cups' })]);
    expect(screen.getByText('2 cups')).toBeTruthy();
  });

  it('shows only the handling of an ingredient stating no amount', () => {
    renderList([
      ingredient({ quantity: null, unitLabel: 'g', preparation: 'to taste' }),
    ]);
    expect(screen.getByText('to taste')).toBeTruthy();
  });

  it.each([
    ['after the amount', 2, '2 (optional)'],
    ['alone when no amount is stated', null, '(optional)'],
  ])('marks an optional ingredient %s', (_where, quantity, detail) => {
    renderList([ingredient({ quantity, isOptional: true })]);
    // The default normalizer trims, which would hide a stray space.
    expect(screen.getByText(detail, { normalizer: text => text })).toBeTruthy();
  });

  // Remove inside the edit press would be swallowed by it, for a screen
  // reader and a tap alike.
  describe('the remove button', () => {
    const remove = () =>
      screen.getByRole('button', {
        name: t('a11y.removeNamed', { name: 'Flour' }),
      });
    const edit = () => screen.getByRole('button', { name: /^Flour/ });

    it('is reached apart from the edit press', () => {
      renderList([ingredient({})]);
      expect(edit()).not.toContainElement(remove());
    });

    it("removes the line without editing it, and the line's press edits", async () => {
      const user = userEvent.setup();
      renderList([ingredient({})]);

      await user.press(remove());
      expect(onRemoveIngredient).toHaveBeenCalledWith('tmp-1');
      expect(onEditIngredient).not.toHaveBeenCalled();

      await user.press(edit());
      expect(onEditIngredient).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'tmp-1' }),
      );
    });
  });
});
