'use no memo';

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { RecipeCategoryFields } from '#features/recipes/components/recipeForm/RecipeCategoryFields';
import type { RecipeFormState } from '#features/recipes/types';
import {
  Cuisine,
  Difficulty,
  RecipeStatus,
} from '#graphql/generated/schemaTypes';

jest.mock('#components/molecules/Chip', () => ({
  Chip: ({ label, onPress }: { label?: string; onPress?: () => void }) => {
    const { Text } = require('react-native');
    return <Text onPress={onPress}>{label}</Text>;
  },
}));
jest.mock('../../../../../src/components/molecules/SegmentedControl', () => ({
  SegmentedControl: (props: { label?: string }) => {
    const { Text } = require('react-native');
    return <Text>{props.label}</Text>;
  },
}));

describe('RecipeCategoryFields', () => {
  const defaultState: RecipeFormState = {
    name: 'Test Recipe',
    description: '',
    imageUrl: '',
    videoUrl: '',
    servings: '4',
    prepTimeMinutes: '10',
    cookTimeMinutes: '20',
    caloriesPerServing: '',
    difficulty: Difficulty.Medium,
    category: null,
    cuisines: [Cuisine.Italian],
    status: RecipeStatus.Draft,
    diets: [],
    healthGoals: [],
    intolerances: [],
    ingredients: [],
    steps: [],
    notes: '',
    tips: '',
    originalAuthor: '',
    capturedFrom: null,
    tags: '',
    version: null,
    ingredientsUnread: false,
  };

  const updateField = jest.fn();

  it('renders without crashing', () => {
    render(
      <RecipeCategoryFields state={defaultState} updateField={updateField} />,
    );
    expect(screen.toJSON()).toBeTruthy();
  });

  it('renders Difficulty segmented control', () => {
    render(
      <RecipeCategoryFields state={defaultState} updateField={updateField} />,
    );
    expect(screen.getByText('Difficulty')).toBeTruthy();
  });

  it('renders the cuisine chips', () => {
    render(
      <RecipeCategoryFields state={defaultState} updateField={updateField} />,
    );
    expect(screen.getByText('Cuisine')).toBeTruthy();
    expect(screen.getByText('Italian')).toBeTruthy();
  });

  // The API takes a list of enum members, so a chip adds or removes one.
  it('adds a tapped cuisine and removes a selected one', () => {
    render(
      <RecipeCategoryFields state={defaultState} updateField={updateField} />,
    );

    fireEvent.press(screen.getByText('Mexican'));
    expect(updateField).toHaveBeenLastCalledWith('cuisines', [
      Cuisine.Italian,
      Cuisine.Mexican,
    ]);

    fireEvent.press(screen.getByText('Italian'));
    expect(updateField).toHaveBeenLastCalledWith('cuisines', []);
  });

  it('renders Status segmented control', () => {
    render(
      <RecipeCategoryFields state={defaultState} updateField={updateField} />,
    );
    expect(screen.getByText('Status')).toBeTruthy();
  });
});
