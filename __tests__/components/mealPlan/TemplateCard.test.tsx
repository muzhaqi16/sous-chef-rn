import React from 'react';
import { screen } from '@testing-library/react-native';
import { aHome } from '#/test-utils/builders/home';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { MealTemplate } from '#entities/mealPlan/domain/mealTemplate';
import { TemplateCard } from '#features/mealPlan/components/TemplateCard';

const template: MealTemplate = {
  id: 't1',
  name: 'Weekly Dinner Plan',
  description: 'A balanced dinner plan',
  templateCategory: 'WEEKLY',
  durationDays: 7,
  servings: 4,
  homeId: null,
  ownerId: 'user-1',
  tags: [],
};

const beachHouse = aHome({ id: 'home-1', name: 'Beach House' });

const renderCard = (shown = template, ...seed: Seed[]) =>
  renderOnDevice(<TemplateCard template={shown} onPress={jest.fn()} />, {
    seed,
  });

describe('TemplateCard', () => {
  it('shows its name, description, days and servings', () => {
    renderCard();

    expect(screen.getByText('Weekly Dinner Plan')).toBeTruthy();
    expect(screen.getByText('A balanced dinner plan')).toBeTruthy();
    expect(screen.getByText('7 days')).toBeTruthy();
    expect(screen.getByText('4 servings')).toBeTruthy();
  });

  it('names the home a shared template belongs to', () => {
    renderCard({ ...template, homeId: 'home-1' }, beachHouse);

    expect(screen.getByText(/Beach House/)).toBeTruthy();
  });
});
