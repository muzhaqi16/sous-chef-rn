import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderWithApollo, seedCache } from '#/test-utils/apolloMockProvider';
import { recipeDinner } from '#/test-utils/fixtures/mealPlanFixtures';
import { Icon } from '#components/atoms/Icon';
import { SwipeableItem } from '#components/organisms/SwipeableItem/SwipeableItem';
import type { MealPlanItemRow } from '#entities/mealPlan/mealPlanRows.generated';
import { PlannedRecipe_RecipeFragmentDoc } from '#features/mealPlan/hooks/usePlannedRecipe.generated';
import { MealPlanItemCard } from '../MealPlanItemCard';

/** A meal of `r-1`, and the planner's card for it. */
const meal = (overrides: Partial<MealPlanItemRow> = {}) =>
  recipeDinner({
    id: 'mpi-1',
    servings: null,
    recipe: { __typename: 'Recipe', version: 1, id: 'r-1' },
    ...overrides,
  });

const holdCard = (totalTimeMinutes: number | null) =>
  seedCache([
    {
      fragment: PlannedRecipe_RecipeFragmentDoc,
      fragmentName: 'PlannedRecipe_recipe',
      data: {
        __typename: 'Recipe',
        version: 1,
        id: 'r-1',
        name: 'Pizza',
        imageUrl: null,
        servings: 2,
        totalTimeMinutes,
      },
    },
  ]);

const renderCard = (
  totalTimeMinutes: number | null,
  item: MealPlanItemRow = meal(),
  mealTypeLabel?: string,
) =>
  renderWithApollo(
    <MealPlanItemCard item={item} mealTypeLabel={mealTypeLabel} />,
    { cache: holdCard(totalTimeMinutes) },
  );

describe('MealPlanItemCard', () => {
  // A recipe with no known time stores 0.
  it('shows no time for a recipe whose time is 0', () => {
    renderCard(0);

    expect(screen.getByText('Pizza')).toBeTruthy();
    expect(screen.queryByText('0 min')).toBeNull();
  });

  it('shows the time a recipe takes', () => {
    renderCard(25);

    expect(screen.getByText('25 min')).toBeTruthy();
  });

  // RNGH's button would derive it: the toggle's "Mark not complete" and the
  // check icon's glyph stood in for the meal's state.
  it('names the row with the meal, its state and its details', () => {
    renderCard(25, meal({ isCompleted: true }));

    expect(screen.getByLabelText('Pizza, Done, 25 min')).toBeTruthy();
  });

  // Today lists meals with no section heading and no actions.
  it('reads as one meal, named by its meal type, with nothing to press', () => {
    renderCard(25, meal(), 'Dinner');

    expect(screen.getByText('Dinner · 25 min')).toBeTruthy();
    expect(screen.queryByLabelText('Mark as complete')).toBeNull();
    expect(screen.queryByLabelText(/Mark/)).toBeNull();
    // No swipe gesture to sit in Today's plain scroll host, and no empty
    // circle that reads as a control.
    expect(screen.UNSAFE_queryByType(SwipeableItem)).toBeNull();
    expect(screen.UNSAFE_queryAllByType(Icon)).toEqual([]);
  });

  it('marks a done meal in a read-only row', () => {
    renderCard(25, meal({ isCompleted: true }), 'Dinner');

    expect(screen.getByLabelText('Pizza, Done, Dinner · 25 min')).toBeTruthy();
    expect(
      screen.UNSAFE_getAllByType(Icon).map(icon => icon.props.name),
    ).toEqual(['checkmark-circle']);
  });
});
