import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { recordMock, renderWithApollo } from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { templateRow } from '#/test-utils/fixtures/mealPlanFixtures';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { MealTemplateUsageDocument } from '#features/mealPlan/hooks/useMealTemplateUsage.generated';
import { TemplateCard } from '#features/mealPlan/components/TemplateCard';

holdListsInReplica();

let log = operationLog();
beforeEach(() => {
  log = operationLog();
});

const template = templateRow({
  id: 't1',
  name: 'Weekly Dinner Plan',
  description: 'A balanced dinner plan',
  durationDays: 7,
  defaultServings: 4,
});

/** The server's count of plans made from the template, read online. */
const usage = (usageCount: number) =>
  recordMock(MealTemplateUsageDocument, {
    data: {
      mealTemplate: { __typename: 'MealTemplate', id: 't1', usageCount },
    },
  });

const renderCard = (onPress = jest.fn(), shown = template) =>
  renderWithApollo(<TemplateCard template={shown} onPress={onPress} />, {
    links: [log.link],
    operationMocks: [usage(3).mock],
  });

describe('TemplateCard', () => {
  it('renders the name and description from its row', () => {
    renderCard();

    expect(screen.getByText('Weekly Dinner Plan')).toBeTruthy();
    expect(screen.getByText('A balanced dinner plan')).toBeTruthy();
  });

  it('renders duration and servings meta', () => {
    renderCard();

    expect(screen.getByText('7 days')).toBeTruthy();
    expect(screen.getByText('4 servings')).toBeTruthy();
  });

  it('shows the usage count once the server answers', async () => {
    renderCard();
    await log.landed(MealTemplateUsageDocument);

    expect(screen.getByText('Used 3x')).toBeTruthy();
  });

  it('names the home a shared template belongs to', () => {
    holdHomes([{ id: 'home-1', name: 'Beach House' }]);

    renderCard(jest.fn(), { ...template, homeId: 'home-1' });

    expect(screen.getByText(/Beach House/)).toBeTruthy();
  });

  it('calls onPress with the template when pressed', async () => {
    const onPress = jest.fn();
    renderCard(onPress);

    await userEvent.setup().press(screen.getByText('Weekly Dinner Plan'));

    expect(onPress).toHaveBeenCalledWith(template);
  });
});
