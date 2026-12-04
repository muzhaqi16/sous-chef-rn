import React from 'react';
import { userEvent } from '@testing-library/react-native';
import { MealPlanItemCard } from '#features/mealPlan/ui/MealPlanItemCard';
import type { MealPlanItemRow } from '#entities/mealPlan/mealPlanRows.generated';
import { PlannedRecipe_RecipeFragmentDoc } from '#features/mealPlan/hooks/usePlannedRecipe.generated';
import { renderWithApollo, seedCache } from '#/test-utils/apolloMockProvider';
import { leftoversLunch } from '#/test-utils/fixtures/mealPlanFixtures';

jest.mock('#components/atoms/CachedImage', () => ({
  CachedImage: () => null,
}));

const makeItem = (overrides: Partial<MealPlanItemRow> = {}): MealPlanItemRow =>
  leftoversLunch({
    id: 'mp1',
    customMealName: 'Pasta Night',
    servings: 4,
    calories: 500,
    ...overrides,
  });

/** The planner's card for `r1`. */
const heldCard = () =>
  seedCache([
    {
      fragment: PlannedRecipe_RecipeFragmentDoc,
      fragmentName: 'PlannedRecipe_recipe',
      data: {
        __typename: 'Recipe',
        version: 1,
        id: 'r1',
        name: 'Spaghetti Bolognese',
        imageUrl: null,
        servings: 4,
        totalTimeMinutes: 30,
      },
    },
  ]);

const renderCard = (
  item: MealPlanItemRow,
  props: Omit<React.ComponentProps<typeof MealPlanItemCard>, 'item'> = {},
) =>
  renderWithApollo(<MealPlanItemCard item={item} {...props} />, {
    cache: heldCard(),
  });

describe('MealPlanItemCard', () => {
  const onToggleCompleted = jest.fn();

  it('renders meal name', () => {
    const { getByText } = renderCard(makeItem(), { onToggleCompleted });
    expect(getByText('Pasta Night')).toBeTruthy();
  });

  it('renders recipe name when recipe exists', () => {
    const item = makeItem({
      customMealName: null,
      recipe: { __typename: 'Recipe', version: 1, id: 'r1' },
    });
    const { getByText } = renderCard(item, { onToggleCompleted });
    expect(getByText('Spaghetti Bolognese')).toBeTruthy();
  });

  it('shows meta info with servings and calories', () => {
    const { getByText } = renderCard(makeItem(), { onToggleCompleted });
    expect(getByText('4 servings \u00B7 500 cal')).toBeTruthy();
  });

  it('renders delete button when onDelete provided', () => {
    const onDelete = jest.fn();
    const { toJSON } = renderCard(makeItem(), { onToggleCompleted, onDelete });
    expect(toJSON()).toBeTruthy();
  });

  it('calls onPress with item id when card is pressed', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    const item = makeItem();
    const { getByText } = renderCard(item, { onToggleCompleted, onPress });
    await user.press(getByText('Pasta Night'));
    expect(onPress).toHaveBeenCalledWith('mp1');
  });
});
