import React from 'react';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { t } from '#i18n';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { RecipeIngredientEditor } from '#features/recipes/components/recipeForm/RecipeIngredientEditor';

type EditorProps = React.ComponentProps<typeof RecipeIngredientEditor>;

const onSave = jest.fn();

const renderEditor = (props: Partial<EditorProps> = {}) =>
  renderOnDevice(
    <RecipeIngredientEditor
      visible
      onDismiss={jest.fn()}
      onSave={onSave}
      {...props}
    />,
  );
const quantity = () =>
  screen.getByLabelText(t('a11y.valueSuffix', { label: t('labels.quantity') }));
const save = () =>
  userEvent.setup().press(screen.getByLabelText(t('labels.save')));

beforeEach(() => {
  onSave.mockClear();
});

describe('RecipeIngredientEditor', () => {
  it('opens on a new ingredient, asking its name, amount and whether it is optional', () => {
    renderEditor();

    expect(screen.getByText(t('recipes.addIngredient'))).toBeOnTheScreen();
    expect(
      screen.getByPlaceholderText(t('recipes.ingredientNamePlaceholder')),
    ).toBeOnTheScreen();
    expect(quantity()).toBeOnTheScreen();
    expect(screen.getByLabelText(t('recipes.optional'))).toBeOnTheScreen();
  });

  it('asks for a name on the field when saved without one', async () => {
    renderEditor();

    await save();

    expect(screen.getByText('Please enter an item name')).toBeOnTheScreen();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('seeds a fractional quantity as a cooking fraction and saves it back', async () => {
    renderEditor({
      ingredient: {
        id: 'ing-1',
        name: 'Flour',
        quantity: 1.25,
        isOptional: false,
        sortOrder: 0,
      },
    });

    expect(quantity()).toHaveDisplayValue('1 1/4');
    await save();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ quantity: 1.25 }),
    );
  });

  it('seeds a quantity no fraction fits rounded to three decimals', () => {
    renderEditor({
      ingredient: {
        id: 'ing-2',
        name: 'Milk',
        quantity: 177.4412,
        isOptional: false,
        sortOrder: 0,
      },
    });

    expect(quantity()).toHaveDisplayValue('177.441');
  });

  // A captured line the server could not match offers what it proposed.
  it('links an unmatched captured line to an item its capture proposed', async () => {
    const candidatesFor = (line: string | null | undefined) =>
      line === '2 scallions'
        ? [
            { itemId: 'item-green-onion', name: 'Green onion' },
            { itemId: 'item-onion', name: 'Onion' },
          ]
        : [];
    renderEditor({
      ingredient: {
        id: 'ing-1',
        name: 'scallions',
        quantity: 2,
        originalText: '2 scallions',
        itemId: null,
        isOptional: false,
        sortOrder: 0,
      },
      candidatesFor,
    });
    fireEvent.press(screen.getByText('Green onion'));

    expect(screen.getByRole('button', { name: 'Green onion' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Onion' })).not.toBeSelected();
    await save();

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'scallions',
        itemId: 'item-green-onion',
        originalText: '2 scallions',
      }),
    );
  });
});
