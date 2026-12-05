import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { savedRow } from '#/test-utils/fixtures/recipeFixtures';
import { SavedRecipeCard } from '../SavedRecipeCard';

jest.mock('#components/atoms/CachedImage', () => ({
  CachedImage: () => null,
}));

function renderCard(name: string | null) {
  const saved = savedRow({ id: 'sr-1', recipeId: 'recipe-1' });
  const onPress = jest.fn();
  const onRemove = jest.fn();
  render(
    <SavedRecipeCard
      saved={{
        ...saved,
        recipe:
          name === null || !saved.recipe
            ? null
            : { ...saved.recipe, name, totalTimeMinutes: 30 },
      }}
      onPress={onPress}
      onRemove={onRemove}
    />,
  );
  return { onPress, onRemove };
}

describe('SavedRecipeCard', () => {
  it('shows the recipe it saved, and opens it by its id', () => {
    const { onPress } = renderCard('Lasagne');

    expect(screen.getByText('Lasagne')).toBeTruthy();
    expect(screen.getByText(/4 servings/)).toBeTruthy();

    fireEvent.press(screen.getByText('Lasagne'));
    expect(onPress).toHaveBeenCalledWith('recipe-1');
  });

  it('keeps an unpublished recipe listed, as unavailable and removable', () => {
    const { onRemove } = renderCard(null);

    expect(screen.getByText('This item is no longer available')).toBeTruthy();
    expect(screen.queryByText(/servings/)).toBeNull();

    fireEvent.press(screen.getByLabelText('Remove from saved'));
    expect(onRemove).toHaveBeenCalledWith('recipe-1');
  });
});
