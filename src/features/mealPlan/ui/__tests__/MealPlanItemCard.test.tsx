import React, { useEffect } from 'react';
import { act, screen } from '@testing-library/react-native';
import { aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  aRecipe,
  aRemovedRecipe,
  aSearchAnswer,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { SearchRecipesConnectionDocument } from '#features/recipes/hooks/useRecipeSearch.generated';
import { useRecipeTextSearch } from '#features/recipes/hooks/useRecipeTextSearch';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { MealPlanItemCard } from '../MealPlanItemCard';

const t = translateIn('mealPlan');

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

  it.each([
    ['its serving has none', null, '4 servings · 500 cal', 'Protein 24 g'],
    ['its serving has them', 520, '4 servings', '520 kcal · Protein 24 g'],
  ])(
    'states one serving, and the calories once: %s',
    (_, calories, details, serving) => {
      const planned = meal({
        recipe: null,
        customMealName: 'Pasta Night',
        servings: 4,
        calories: 500,
      });
      renderOnDevice(
        <MealPlanItemCard
          item={planned}
          nutrition={{ calories, protein: 24, carbs: null, fat: null }}
        />,
      );

      expect(screen.getByText(details)).toBeTruthy();
      expect(screen.getByText(serving)).toBeTruthy();
    },
  );

  // Today lists meals with no section heading and no actions.
  it('reads as one meal, named by its meal type, with nothing to press', () => {
    renderOnDevice(<MealPlanItemCard item={meal()} mealTypeLabel="Dinner" />, {
      seed: [pizza(25)],
    });

    expect(screen.getByLabelText('Pizza, Dinner · 25 min')).toBeTruthy();
    expect(screen.queryByLabelText(/Mark/)).toBeNull();
    // No swipe gesture to sit in Today's plain scroll host.
    expect(
      screen.queryByHintText(t('a11y.swipeForActions')),
    ).not.toBeOnTheScreen();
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
  });

  it('says the recipe shows once online, offline before the feed read it', () => {
    useStore.setState({ apiReachable: false });

    renderOnDevice(<MealPlanItemCard item={meal()} />);

    expect(screen.getByText(t('mealPlanItem.recipeNotHeld'))).toBeTruthy();
  });
});

/** The picker's search beside the card, as the add-meal sheet runs it. */
const picker: { current: ReturnType<typeof useRecipeTextSearch> | null } = {
  current: null,
};

function PlannedFromSearch() {
  const search = useRecipeTextSearch();
  useEffect(() => {
    picker.current = search;
  });
  return <MealPlanItemCard item={meal()} />;
}

/** `r-1` found as "Pizza from search" and picked, before the feed reads it. */
async function pickedFromSearch() {
  const server = new EdgeServer().answers(
    SearchRecipesConnectionDocument,
    aSearchAnswer([
      {
        recipe: {
          id: 'r-1',
          name: 'Pizza from search',
          servings: 2,
          totalTimeMinutes: 20,
        },
      },
    ]),
  );
  const view = renderOnDevice(<PlannedFromSearch />, { link: server.link });
  act(() => picker.current?.search('pizza'));
  await server.answered(SearchRecipesConnectionDocument);
  act(() => {
    const [found] = picker.current?.results ?? [];
    if (found) picker.current?.pick(found);
  });
  return view;
}

describe('MealPlanItemCard over the copy a pick from search left', () => {
  it('names a recipe picked from search before the feed reads it, offline too', async () => {
    await pickedFromSearch();
    act(() => {
      useStore.setState({ apiReachable: false });
    });

    expect(screen.getByText('Pizza from search')).toBeTruthy();
    expect(screen.getByText('20 min')).toBeTruthy();
  });

  it('shows the row once the feed reads it, over the copy a pick left', async () => {
    await pickedFromSearch();

    act(() => seedDevice(pizza(30)));

    expect(screen.getByText('Pizza')).toBeTruthy();
    expect(screen.getByText('30 min')).toBeTruthy();
  });

  it('names no recipe the device removed', async () => {
    await pickedFromSearch();

    // A delete of the device's own, or the server's removal: the copy a pick
    // left names it no more.
    act(() => seedDevice(aRemovedRecipe('r-1')));

    expect(screen.queryByText('Pizza from search')).toBeNull();
    expect(screen.getByText(t('mealPlanItem.recipeUnavailable'))).toBeTruthy();
  });
});
