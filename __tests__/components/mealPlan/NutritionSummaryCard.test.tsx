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
  avgDailyCalories: 2000,
  avgDailyProtein: 80,
  avgDailyCarbs: 250,
  avgDailyFat: 70,
  totalCalories: 14000,
  totalMeals: 21,
  mealsWithNutrition: 18,
  coveragePercentage: 85.7,
  ...overrides,
});

describe('NutritionSummaryCard', () => {
  it('renders title', () => {
    render(<NutritionSummaryCard nutritionSummary={makeSummary()} />);
    expect(screen.getByText('Nutrition Summary')).toBeTruthy();
  });

  // The figures are the server's: offline they say so, never zeros.
  it('says the nutrition shows once online when it holds none', () => {
    render(<NutritionSummaryCard nutritionSummary={null} />);
    expect(screen.getByText('Nutrition Summary')).toBeTruthy();
    expect(screen.getByText('Shows once online')).toBeTruthy();
  });

  it('shows collapsed calories by default', () => {
    render(<NutritionSummaryCard nutritionSummary={makeSummary()} />);
    expect(screen.getByText('2000 kcal/day')).toBeTruthy();
  });

  it('expands to show details when pressed', async () => {
    const user = userEvent.setup();
    render(<NutritionSummaryCard nutritionSummary={makeSummary()} />);
    await user.press(screen.getByText('Nutrition Summary'));
    expect(screen.getByText('Daily Averages')).toBeTruthy();
    expect(screen.getByText('Plan Totals')).toBeTruthy();
  });

  it('shows macro stats when expanded', async () => {
    const user = userEvent.setup();
    render(<NutritionSummaryCard nutritionSummary={makeSummary()} />);
    await user.press(screen.getByText('Nutrition Summary'));
    expect(screen.getByText('Calories')).toBeTruthy();
    expect(screen.getByText('Protein')).toBeTruthy();
    expect(screen.getByText('Carbs')).toBeTruthy();
    expect(screen.getByText('Fat')).toBeTruthy();
  });
});
