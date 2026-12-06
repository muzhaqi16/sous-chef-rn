import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderWithApollo, seedCache } from '#/test-utils/apolloMockProvider';
import { aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe, aRemovedRecipe } from '#/test-utils/builders/recipe';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { openDevice, seedDevice } from '#/test-utils/builders/seed';
import { Icon } from '#components/atoms/Icon';
import { SwipeableItem } from '#components/organisms/SwipeableItem/SwipeableItem';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { UseRecipeTextSearch_PickedRecipeFragmentDoc } from '#features/recipes/hooks/useRecipeTextSearch.generated';
import { t } from '#i18n';
import { useStore } from '#store';
import { MealPlanItemCard } from '../MealPlanItemCard';

/** A meal of `r-1`. */
const meal = (fields: Partial<PlannedMeal> = {}) =>
  aPlannedMeal({
    id: 'mpi-1',
    recipe: { id: 'r-1' },
    customMealName: null,
    ...fields,
  });

/** `r-1` held as Pizza, taking `totalTimeMinutes`. */
const pizza = (totalTimeMinutes: number | null) =>
  aRecipe({ id: 'r-1', name: 'Pizza', servings: 2, totalTimeMinutes });

afterEach(() => {
  useStore.setState({ apiReachable: true });
});

describe('MealPlanItemCard', () => {
  // A recipe with no known time stores 0.
  it('shows no time for a recipe whose time is 0', () => {
    renderOnDevice(<MealPlanItemCard item={meal()} />, { seed: [pizza(0)] });

    expect(screen.getByText('Pizza')).toBeTruthy();
    expect(screen.queryByText('0 min')).toBeNull();
  });

  it('shows the time a recipe takes', () => {
    renderOnDevice(<MealPlanItemCard item={meal()} />, { seed: [pizza(25)] });

    expect(screen.getByText('25 min')).toBeTruthy();
  });

  // RNGH's button would derive it: the toggle's "Mark not complete" and the
  // check icon's glyph stood in for the meal's state.
  it('names a done meal’s row with itself, its state and its details', () => {
    const done = meal({
      recipe: null,
      customMealName: 'Pasta Night',
      servings: 4,
      calories: 500,
      isCompleted: true,
    });

    renderOnDevice(
      <MealPlanItemCard item={done} onToggleCompleted={() => {}} />,
    );

    expect(screen.getByText('Pasta Night')).toBeTruthy();
    expect(screen.getByText('4 servings · 500 cal')).toBeTruthy();
    expect(
      screen.getByLabelText('Pasta Night, Done, 4 servings · 500 cal'),
    ).toBeTruthy();
  });

  // Today lists meals with no section heading and no actions.
  it('reads as one meal, named by its meal type, with nothing to press', () => {
    renderOnDevice(<MealPlanItemCard item={meal()} mealTypeLabel="Dinner" />, {
      seed: [pizza(25)],
    });

    expect(screen.getByText('Dinner · 25 min')).toBeTruthy();
    expect(screen.queryByLabelText(/Mark/)).toBeNull();
    // No swipe gesture to sit in Today's plain scroll host, and no empty
    // circle that reads as a control.
    expect(screen.UNSAFE_queryByType(SwipeableItem)).toBeNull();
    expect(screen.UNSAFE_queryAllByType(Icon)).toEqual([]);
  });

  it('marks a done meal in a read-only row', () => {
    renderOnDevice(
      <MealPlanItemCard
        item={meal({ isCompleted: true })}
        mealTypeLabel="Dinner"
      />,
      { seed: [pizza(25)] },
    );

    expect(screen.getByLabelText('Pizza, Done, Dinner · 25 min')).toBeTruthy();
    expect(
      screen.UNSAFE_getAllByType(Icon).map(icon => icon.props.name),
    ).toEqual(['checkmark-circle']);
  });

  it('says the recipe shows once online, offline before the feed read it', () => {
    useStore.setState({ apiReachable: false });

    renderOnDevice(<MealPlanItemCard item={meal()} />);

    expect(screen.getByText(t('mealPlanItem.recipeNotHeld'))).toBeTruthy();
  });
});

// The copy a pick from search leaves is written to Apollo's cache, which only
// `renderWithApollo` seeds, until the planned recipe is read through the data layer.
describe('MealPlanItemCard over the copy a pick from search left', () => {
  const pickedCopy = () =>
    seedCache([
      {
        fragment: UseRecipeTextSearch_PickedRecipeFragmentDoc,
        fragmentName: 'useRecipeTextSearch_pickedRecipe',
        data: {
          __typename: 'Recipe',
          version: 1,
          id: 'r-1',
          name: 'Pizza from search',
          imageUrl: null,
          servings: 2,
          totalTimeMinutes: 20,
        },
      },
    ]);

  it('names a recipe picked from search before the feed reads it, offline too', () => {
    useStore.setState({ apiReachable: false });
    openDevice();

    renderWithApollo(<MealPlanItemCard item={meal()} />, {
      cache: pickedCopy(),
    });

    expect(screen.getByText('Pizza from search')).toBeTruthy();
    expect(screen.getByText('20 min')).toBeTruthy();
  });

  it('shows the row once the feed reads it, over the copy a pick left', () => {
    seedDevice(pizza(30));

    renderWithApollo(<MealPlanItemCard item={meal()} />, {
      cache: pickedCopy(),
    });

    expect(screen.getByText('Pizza')).toBeTruthy();
    expect(screen.getByText('30 min')).toBeTruthy();
  });

  it('names no recipe the device removed', () => {
    // A delete of the device's own, or the server's removal: the copy a pick
    // left names it no more.
    seedDevice(aRemovedRecipe('r-1'));

    renderWithApollo(<MealPlanItemCard item={meal()} />, {
      cache: pickedCopy(),
    });

    expect(screen.queryByText('Pizza from search')).toBeNull();
    expect(screen.getByText(t('mealPlanItem.recipeUnavailable'))).toBeTruthy();
  });
});
