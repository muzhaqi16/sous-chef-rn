'use no memo';

import React from 'react';
import { render, userEvent, screen } from '@testing-library/react-native';
import { NutritionSummaryCard } from '../../../src/features/mealPlan/components/NutritionSummaryCard';

type NutritionSummary = React.ComponentProps<
  typeof NutritionSummaryCard
>['nutritionSummary'];

const makeSummary = (
  overrides: Partial<NutritionSummary> = {},
): NutritionSummary => ({
  dailyAverage: { calories: 2000, protein: 80, carbs: 250, fat: 70 },
  totalMeals: 21,
  mealsWithNutrition: 18,
  coveragePercentage: 85.7,
  ...overrides,
});

const renderCard = (nutritionSummary: NutritionSummary) =>
  render(
    <NutritionSummaryCard
      nutritionSummary={nutritionSummary}
      unread="Couldn't load this"
      goals={null}
      goalProgress={null}
      onSetGoals={() => {}}
    />,
  );

describe('NutritionSummaryCard', () => {
  it('renders title', () => {
    renderCard(makeSummary());
    expect(screen.getByText('Nutrition summary')).toBeTruthy();
  });

  // The figures are the server's: unread, it says why, never zeros.
  it('says why it has no figures when none were read', () => {
    renderCard(null);
    expect(screen.getByText('Nutrition summary')).toBeTruthy();
    expect(screen.getByText("Couldn't load this")).toBeTruthy();
  });

  it('shows collapsed calories by default', () => {
    renderCard(makeSummary());
    expect(screen.getByText('2000 kcal/day')).toBeTruthy();
  });

  it('expands to show details when pressed', async () => {
    const user = userEvent.setup();
    renderCard(makeSummary());
    await user.press(screen.getByText('Nutrition summary'));
    expect(screen.getByText('Plan daily averages')).toBeTruthy();
    expect(screen.getByText('Plan totals')).toBeTruthy();
  });

  it('shows macro stats when expanded', async () => {
    const user = userEvent.setup();
    renderCard(makeSummary());
    await user.press(screen.getByText('Nutrition summary'));
    expect(screen.getByText('Calories')).toBeTruthy();
    expect(screen.getByText('Protein')).toBeTruthy();
    expect(screen.getByText('Carbs')).toBeTruthy();
    expect(screen.getByText('Fat')).toBeTruthy();
  });
});
