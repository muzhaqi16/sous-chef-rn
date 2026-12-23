import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { RecipeSearchInput } from '../RecipeSearchInput';

const t = translateIn('recipes');

const searchField = () =>
  screen.getByPlaceholderText(t('recipes.searchPlaceholder'));

describe('RecipeSearchInput', () => {
  it('stops at the longest query the API takes', async () => {
    render(
      <RecipeSearchInput
        onSearch={jest.fn()}
        initialQuery=""
        onClear={jest.fn()}
      />,
    );

    await userEvent.setup().type(searchField(), 'a'.repeat(201));

    expect(searchField()).toHaveDisplayValue('a'.repeat(200));
  });

  // The keyboard's Search key runs it; nothing beside the field repeats that.
  it('searches from the keyboard with no submit button beside the field', async () => {
    const onSearch = jest.fn();
    render(
      <RecipeSearchInput
        onSearch={onSearch}
        initialQuery="eggs"
        onClear={jest.fn()}
      />,
    );

    expect(screen.getAllByRole('button')).toEqual([
      screen.getByRole('button', { name: t('labels.clearInput') }),
    ]);

    await userEvent.setup().type(searchField(), '', { submitEditing: true });

    expect(onSearch).toHaveBeenCalledWith('eggs');
  });
});
