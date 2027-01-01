'use no memo';
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import type { GoalProgress } from '#entities/mealPlan/domain/planFigures';
import { translateIn } from '#i18n';
import { NutritionGoalProgress } from '../NutritionGoalProgress';

const t = translateIn('mealPlan');

const SCORED: GoalProgress = {
  scored: { fullDays: 4, score: 84.6 },
  onlyMealType: null,
  nutrients: {
    calories: {
      target: 2000,
      current: 1800,
      percentage: 90,
      status: 'ON_TARGET',
    },
    protein: {
      target: 150,
      current: 120,
      percentage: 80,
      status: 'UNDER_TARGET',
    },
    carbs: {
      target: 200,
      current: 250,
      percentage: 125,
      status: 'OVER_TARGET',
    },
    fat: null,
  },
};

describe('NutritionGoalProgress', () => {
  it('shows the score, the full days it rests on, and each goal set', () => {
    render(<NutritionGoalProgress progress={SCORED} />);

    expect(
      screen.getByText(t('nutritionGoal.scoreFormat', { score: 85 })),
    ).toBeTruthy();
    expect(
      screen.getByText(t('nutritionGoal.basedOn', { count: 4 })),
    ).toBeTruthy();
    expect(screen.getByText('1800 / 2000')).toBeTruthy();
    expect(screen.getByText(t('nutritionGoal.statusOnTarget'))).toBeTruthy();
    expect(screen.getByText('120 / 150')).toBeTruthy();
    expect(screen.getByText(t('nutritionGoal.statusUnder'))).toBeTruthy();
    expect(screen.getByText('250 / 200')).toBeTruthy();
    expect(screen.getByText(t('nutritionGoal.statusOver'))).toBeTruthy();
    expect(screen.queryByText(t('nutritionGoal.labelFatG'))).toBeNull();
  });

  it('shows the share the planned meals give, with no score, when no day is full', () => {
    render(
      <NutritionGoalProgress
        progress={{
          scored: null,
          onlyMealType: 'DINNER',
          nutrients: {
            calories: {
              target: 2000,
              current: 700,
              percentage: 35,
              status: null,
            },
            protein: {
              target: 100,
              current: null,
              percentage: null,
              status: null,
            },
            carbs: null,
            fat: null,
          },
        }}
      />,
    );

    expect(screen.getByText(t('nutritionGoal.planned.DINNER'))).toBeTruthy();
    expect(screen.getByText('700 / 2000')).toBeTruthy();
    expect(screen.getByText('35%')).toBeTruthy();
    expect(screen.getByText('– / 100')).toBeTruthy();
    expect(screen.getByText(t('nutritionGoal.fullDaysOnly'))).toBeTruthy();
    expect(screen.queryByText(t('nutritionGoal.overallScore'))).toBeNull();
    expect(screen.queryByText(t('nutritionGoal.statusUnder'))).toBeNull();
  });
});
