import React from 'react';
import { screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import type { MealTemplate } from '#entities/mealPlan/domain/mealTemplate';
import { MealTemplateUsageDocument } from '#features/mealPlan/hooks/useMealTemplateUsage.generated';
import { TemplateCard } from '#features/mealPlan/components/TemplateCard';

const template: MealTemplate = {
  id: 't1',
  name: 'Weekly Dinner Plan',
  description: 'A balanced dinner plan',
  category: 'WEEKLY',
  durationDays: 7,
  servings: 4,
  homeId: null,
  ownerId: 'user-1',
  tags: [],
};

/** `home-1`, as the device holds it. */
const beachHouse: Seed = {
  land() {
    holdHomes([{ id: 'home-1', name: 'Beach House' }]);
  },
};

const renderCard = (
  shown = template,
  {
    seed = [],
    server = new EdgeServer(),
  }: { seed?: Seed[]; server?: EdgeServer } = {},
) =>
  renderOnDevice(<TemplateCard template={shown} onPress={jest.fn()} />, {
    seed,
    link: server.link,
  });

describe('TemplateCard', () => {
  it('shows its name, description, days and servings', () => {
    renderCard();

    expect(screen.getByText('Weekly Dinner Plan')).toBeTruthy();
    expect(screen.getByText('A balanced dinner plan')).toBeTruthy();
    expect(screen.getByText('7 days')).toBeTruthy();
    expect(screen.getByText('4 servings')).toBeTruthy();
  });

  it('shows how many plans were made from it once the server answers', async () => {
    const server = new EdgeServer().answers(MealTemplateUsageDocument, {
      mealTemplate: { id: 't1', usageCount: 3 },
    });
    renderCard(template, { server });

    await server.answered(MealTemplateUsageDocument);

    expect(screen.getByText('Used 3x')).toBeTruthy();
  });

  it('names the home a shared template belongs to', () => {
    renderCard({ ...template, homeId: 'home-1' }, { seed: [beachHouse] });

    expect(screen.getByText(/Beach House/)).toBeTruthy();
  });
});
