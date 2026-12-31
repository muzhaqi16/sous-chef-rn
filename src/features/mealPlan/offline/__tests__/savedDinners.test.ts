import { theDislikedFoods } from '#/test-utils/builders/account';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  aRecipe,
  theDismissedRecipes,
  theReviews,
  theSaves,
} from '#/test-utils/builders/recipe';
import { seedDevice } from '#/test-utils/builders/seed';
import type { AvoidedByTag } from '#features/mealPlan/domain/dietaryFit';
import { savedDinnersNow } from '../savedDinners';

const TODAY = '2026-12-17';
const ME = 'user-1';

const savedDinners = (
  pantryId: string | null = 'pantry-1',
  restrictions: readonly AvoidedByTag[] = [],
) => savedDinnersNow({ userId: ME, pantryId, restrictions, today: TODAY });

describe('the saved recipes a week is chosen from', () => {
  it('reads each with its ratings, last cook, last plan and main ingredient', () => {
    seedDevice(
      aRecipe({
        id: 'curry',
        name: 'Chicken curry',
        category: 'DINNER',
        totalTimeMinutes: 40,
        ratings: [4, 5],
        catalogScore: 92,
        likes: 1800,
        lines: [
          {
            id: 'l1',
            name: 'Bacon, to serve',
            isOptional: true,
            item: { id: 'bacon', department: 'MEAT_SEAFOOD' },
          },
          { id: 'l2', name: 'Onion', item: { id: 'onion' } },
          {
            id: 'l3',
            name: 'Chicken thighs',
            item: {
              id: 'chicken-thigh',
              kindOf: { id: 'chicken', department: 'MEAT_SEAFOOD' },
            },
          },
        ],
      }),
      theReviews(
        { id: 'mine', recipeId: 'curry', author: { id: ME }, rating: 5 },
        { id: 'hers', recipeId: 'curry', author: { id: 'ana' }, rating: 1 },
      ),
      theSaves({
        recipeId: 'curry',
        personalRating: 4,
        cookedCount: 3,
        lastCookedAt: '2026-12-01T18:00:00.000Z',
      }),
      aMealPlan({
        id: 'plan-1',
        meals: [
          aPlannedMeal({
            id: 'later',
            plannedOn: '2026-12-10',
            recipe: { id: 'curry' },
          }),
          aPlannedMeal({
            id: 'earlier',
            plannedOn: '2026-11-20',
            recipe: { id: 'curry' },
          }),
        ],
      }),
    );

    expect(savedDinners()).toEqual([
      {
        recipe: {
          id: 'curry',
          name: 'Chicken curry',
          imageUrl: null,
          servings: 4,
          totalTimeMinutes: 40,
        },
        category: 'DINNER',
        catalogScore: 92,
        likes: 1800,
        averageRating: 4.5,
        totalReviews: 2,
        personalRating: 4,
        ownReviewRating: 5,
        isSaved: true,
        cookedCount: 3,
        lastCookedOn: '2026-12-01',
        lastPlannedOn: '2026-12-10',
        expiringItemNames: [],
        dislikedFoods: [],
        coverage: 0,
        mainKindId: 'chicken',
      },
    ]);
  });

  it('counts the food the pantry holds or a cook makes from it, whatever its brand and but for basics, and names what it uses up in time', () => {
    seedDevice(
      aRecipe({
        id: 'pie',
        lines: [
          'spinach',
          'feta',
          'milk',
          'pastry',
          'yogurt',
          'peas',
          'lemon-zest',
          'salt',
        ].map(id => ({
          id: `line-${id}`,
          name: id,
          item: { id },
        })),
      }),
      theSaves({ recipeId: 'pie' }),
      aPantry({
        id: 'pantry-1',
        items: [
          aPantryItem({
            id: 's1',
            item: { id: 'spinach' },
            name: 'Spinach',
            expiresOn: '2026-12-19',
          }),
          aPantryItem({
            id: 's2',
            item: { id: 'a-brand-of-feta' },
            foodId: 'feta',
            name: 'Feta',
            expiresOn: '2026-12-22',
          }),
          aPantryItem({
            id: 's3',
            item: { id: 'milk' },
            name: 'Milk',
            expiresOn: '2026-12-15',
          }),
          aPantryItem({
            id: 's4',
            item: { id: 'pastry' },
            name: 'Pastry',
            heldQuantity: 0,
          }),
          // A guess, still good to use the day after.
          aPantryItem({
            id: 's5',
            item: { id: 'yogurt' },
            name: 'Yogurt',
            expiresOn: '2026-12-16',
            expiryKind: 'PERISHABLE_ESTIMATE',
          }),
          aPantryItem({
            id: 's6',
            item: { id: 'peas' },
            name: 'Peas',
            expiresOn: '2026-12-01',
            storageState: 'FROZEN',
          }),
          // Its zest needs none of the lemon itself used up.
          aPantryItem({
            id: 's7',
            item: { id: 'lemons' },
            name: 'Lemons',
            madeFoodIds: ['lemon-zest'],
            expiresOn: '2026-12-19',
          }),
        ],
      }),
    );

    expect(savedDinners()).toMatchObject([
      {
        coverage: 5 / 7,
        expiringItemNames: ['Spinach', 'Yogurt'],
        mainKindId: null,
      },
    ]);
    expect(savedDinners(null)).toMatchObject([
      { coverage: 0, expiringItemNames: [] },
    ]);
  });

  it('names a disliked food once for its kinds, by the broadest, and never for an optional line', () => {
    const portobello = {
      id: 'portobello',
      kindOf: { id: 'mushrooms' },
    };
    seedDevice(
      aRecipe({
        id: 'burger',
        lines: [
          { id: 'l1', name: 'Portobello', item: portobello },
          { id: 'l2', name: 'Mushrooms', item: { id: 'mushrooms' } },
          {
            id: 'l3',
            name: 'Olives, to serve',
            isOptional: true,
            item: { id: 'olives' },
          },
        ],
      }),
      theSaves({ recipeId: 'burger' }),
      theDislikedFoods(
        ME,
        { id: 'portobello', name: 'Portobello' },
        { id: 'mushrooms', name: 'Mushrooms' },
        { id: 'olives', name: 'Olives' },
      ),
    );

    expect(savedDinners()).toMatchObject([
      { dislikedFoods: [{ id: 'mushrooms', name: 'Mushrooms' }] },
    ]);
  });

  it('uses up expiring food the person does not like only in a dinner they gave 4 or 5 stars', () => {
    const lines = (recipeId: string) =>
      ['mushrooms', 'cream'].map(id => ({
        id: `${recipeId}-${id}`,
        name: id,
        item: { id },
      }));
    seedDevice(
      aRecipe({ id: 'risotto', lines: lines('risotto') }),
      aRecipe({ id: 'soup', lines: lines('soup') }),
      theSaves(
        { recipeId: 'risotto', personalRating: 5 },
        { recipeId: 'soup' },
      ),
      theDislikedFoods(ME, { id: 'mushrooms', name: 'Mushrooms' }),
      aPantry({
        id: 'pantry-1',
        items: [
          aPantryItem({
            id: 's1',
            item: { id: 'portobello' },
            broaderFoodIds: ['mushrooms'],
            name: 'Portobello',
            expiresOn: '2026-12-18',
          }),
          aPantryItem({
            id: 's2',
            item: { id: 'cream' },
            name: 'Cream',
            expiresOn: '2026-12-18',
          }),
        ],
      }),
    );

    expect(
      Object.fromEntries(
        savedDinners().map(({ recipe, expiringItemNames }) => [
          recipe.id,
          expiringItemNames,
        ]),
      ),
    ).toEqual({ risotto: ['Portobello', 'Cream'], soup: ['Cream'] });
  });

  it('leaves out a save whose recipe the device has not read', () => {
    seedDevice(
      aRecipe({ id: 'held' }),
      theSaves({ recipeId: 'held' }, { recipeId: 'unread' }),
    );

    expect(savedDinners().map(({ recipe }) => recipe.id)).toEqual(['held']);
  });

  it('leaves out those never to be suggested: dismissed, or rated 1 or 2 on the save or in a review', () => {
    seedDevice(
      ...['kept', 'dismissed', 'rated', 'reviewed'].map(id => aRecipe({ id })),
      theSaves(
        { recipeId: 'kept', personalRating: 3 },
        { recipeId: 'dismissed', personalRating: 5 },
        { recipeId: 'rated', personalRating: 2 },
        { recipeId: 'reviewed' },
      ),
      theDismissedRecipes(ME, 'dismissed'),
      theReviews({
        id: 'review-1',
        recipeId: 'reviewed',
        author: { id: ME },
        rating: 1,
      }),
    );

    expect(savedDinners().map(({ recipe }) => recipe.id)).toEqual(['kept']);
  });

  it.each([
    [
      'a vegetarian',
      { diet: 'VEGETARIAN', intolerance: null },
      ['veg', 'vegan'],
    ],
    ['a vegan', { diet: 'VEGAN', intolerance: null }, ['vegan']],
    [
      'someone who cannot eat peanuts',
      { diet: null, intolerance: 'PEANUT' },
      ['untagged', 'veg', 'vegan'],
    ],
  ] satisfies readonly [string, AvoidedByTag, readonly string[]][])(
    'keeps those whose tags suit %s',
    (_, restriction, kept) => {
      seedDevice(
        aRecipe({ id: 'untagged' }),
        aRecipe({ id: 'veg', diets: ['VEGETARIAN'] }),
        aRecipe({ id: 'vegan', diets: ['VEGAN'] }),
        aRecipe({ id: 'satay', intolerances: ['PEANUT'] }),
        theSaves(
          ...['untagged', 'veg', 'vegan', 'satay'].map(recipeId => ({
            recipeId,
          })),
        ),
      );

      const ids = savedDinners(null, [restriction]).map(
        ({ recipe }) => recipe.id,
      );

      expect(ids.sort()).toEqual(kept);
    },
  );
});
