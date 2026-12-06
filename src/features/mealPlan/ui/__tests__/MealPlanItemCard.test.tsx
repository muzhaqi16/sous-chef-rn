import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderWithApollo, seedCache } from '#/test-utils/apolloMockProvider';
import { UseRecipeTextSearch_PickedRecipeFragmentDoc } from '#features/recipes/hooks/useRecipeTextSearch.generated';
import { recipeDinner } from '#/test-utils/fixtures/mealPlanFixtures';
import { Icon } from '#components/atoms/Icon';
import { SwipeableItem } from '#components/organisms/SwipeableItem/SwipeableItem';
import type { MealPlanItemRow } from '#entities/mealPlan/mealPlanRows.generated';
import { MealPlanItemCard } from '../MealPlanItemCard';
import { t } from '#i18n';
import { useStore } from '#store';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  dropReplicaForSeeds,
  holdScopes,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { landRecipes, recipeRow } from '#/test-utils/fixtures/recipeFixtures';

/** A meal of `r-1`, and the planner's card for it. */
const meal = (overrides: Partial<MealPlanItemRow> = {}) =>
  recipeDinner({
    id: 'mpi-1',
    servings: null,
    recipe: { __typename: 'Recipe', version: 1, id: 'r-1' },
    ...overrides,
  });

const renderMeal = (item: MealPlanItemRow = meal(), mealTypeLabel?: string) =>
  renderWithApollo(
    <MealPlanItemCard item={item} mealTypeLabel={mealTypeLabel} />,
  );

/** The copy of `r-1` a pick from search leaves in the cache. */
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

/** `r-1` held as its row, then its meal's card. */
const renderCard = (
  totalTimeMinutes: number | null,
  item: MealPlanItemRow = meal(),
  mealTypeLabel?: string,
) => {
  landRecipes([
    recipeRow({ id: 'r-1', name: 'Pizza', servings: 2, totalTimeMinutes }),
  ]);
  return renderMeal(item, mealTypeLabel);
};

beforeEach(() => openReplicaForSeeds());
afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ apiReachable: true });
});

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

describe('MealPlanItemCard over a recipe the device has no row of', () => {
  it('names a recipe picked from search before the feed reads it, offline too', () => {
    useStore.setState({ apiReachable: false });

    renderWithApollo(<MealPlanItemCard item={meal()} />, {
      cache: pickedCopy(),
    });

    expect(screen.getByText('Pizza from search')).toBeTruthy();
    expect(screen.getByText('20 min')).toBeTruthy();
  });

  it('shows the row once the feed reads it, over the copy a pick left', () => {
    landRecipes([
      recipeRow({ id: 'r-1', name: 'Pizza', totalTimeMinutes: 30 }),
    ]);

    renderWithApollo(<MealPlanItemCard item={meal()} />, {
      cache: pickedCopy(),
    });

    expect(screen.getByText('Pizza')).toBeTruthy();
    expect(screen.getByText('30 min')).toBeTruthy();
  });

  it('names no recipe the device removed', () => {
    // Its scope is held and its row gone: a delete of the device's own, or the
    // server's removal. The copy a pick left names it no more.
    holdScopes(SyncScopeKind.Recipe, ['r-1']);

    renderWithApollo(<MealPlanItemCard item={meal()} />, {
      cache: pickedCopy(),
    });

    expect(screen.queryByText('Pizza')).toBeNull();
    expect(screen.getByText(t('mealPlanItem.recipeUnavailable'))).toBeTruthy();
  });

  it('says the recipe shows once online, offline before the feed read it', () => {
    useStore.setState({ apiReachable: false });

    renderMeal();

    expect(screen.getByText(t('mealPlanItem.recipeNotHeld'))).toBeTruthy();
  });
});
