'use no memo';

import React from 'react';
import { render, userEvent, screen } from '@testing-library/react-native';
import { RecipeTagsSection } from '../RecipeTagsSection';
import type {
  Diet,
  HealthGoal,
  Intolerance,
} from '#graphql/generated/schemaTypes';

/** The open sheet titled `title`, by its heading. */
const sheetTitled = (title: string) =>
  screen.queryByRole('header', { name: title });

const mockOnDietsChange = jest.fn();
const mockOnHealthGoalsChange = jest.fn();
const mockOnIntolerancesChange = jest.fn();

const defaultProps = {
  diets: [] as Diet[],
  healthGoals: [] as HealthGoal[],
  intolerances: [] as Intolerance[],
  onDietsChange: mockOnDietsChange,
  onHealthGoalsChange: mockOnHealthGoalsChange,
  onIntolerancesChange: mockOnIntolerancesChange,
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('RecipeTagsSection', () => {
  it('renders section title', () => {
    render(<RecipeTagsSection {...defaultProps} />);
    expect(screen.getByText('Tags & Dietary Info')).toBeTruthy();
  });

  it('renders all three chip groups', () => {
    render(<RecipeTagsSection {...defaultProps} />);
    expect(screen.getByText('Diets')).toBeTruthy();
    expect(screen.getByText('Health Goals')).toBeTruthy();
    expect(screen.getByText('Intolerances')).toBeTruthy();
  });

  it('shows placeholder when no items selected', () => {
    render(<RecipeTagsSection {...defaultProps} />);
    expect(screen.getAllByText('Tap to select...')).toHaveLength(3);
  });

  it('shows chips when diets are selected', () => {
    render(<RecipeTagsSection {...defaultProps} diets={['VEGAN']} />);
    expect(screen.getByText('Vegan')).toBeTruthy();
  });

  it('opens diets sheet when diets group is pressed', async () => {
    const user = userEvent.setup();
    render(<RecipeTagsSection {...defaultProps} />);

    expect(sheetTitled('Diets')).not.toBeOnTheScreen();

    await user.press(screen.getByText('Diets'));

    expect(sheetTitled('Diets')).toBeVisible();
  });

  it('opens health goals sheet when pressed', async () => {
    const user = userEvent.setup();
    render(<RecipeTagsSection {...defaultProps} />);

    await user.press(screen.getByText('Health Goals'));
    expect(sheetTitled('Health Goals')).toBeVisible();
  });

  it('opens intolerances sheet when pressed', async () => {
    const user = userEvent.setup();
    render(<RecipeTagsSection {...defaultProps} />);

    await user.press(screen.getByText('Intolerances'));
    expect(sheetTitled('Intolerances')).toBeVisible();
  });

  it('labels an enum value from its key', () => {
    render(
      <RecipeTagsSection {...defaultProps} healthGoals={['HIGH_PROTEIN']} />,
    );
    expect(screen.getByText('High Protein')).toBeTruthy();
  });

  it('renders multiple selected chips', () => {
    render(<RecipeTagsSection {...defaultProps} diets={['VEGAN', 'KETO']} />);
    expect(screen.getByText('Vegan')).toBeTruthy();
    expect(screen.getByText('Keto')).toBeTruthy();
  });
});
