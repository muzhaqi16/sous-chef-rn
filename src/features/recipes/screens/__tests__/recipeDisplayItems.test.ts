import { t } from '#i18n';
import type {
  CatalogRecipe,
  RecipeResult,
  RecipeSuggestion,
} from '#features/recipes/domain/discovery';
import { toDisplayItems } from '../recipeDisplayItems';

const frittata = {
  id: 'r1',
  name: 'Frittata',
  imageUrl: null,
  servings: 2,
  totalTimeMinutes: null,
};

const suggestion = (
  coverage: number,
  missingIngredientCount: number,
  used: string[],
  expiringItemNames: string[] = [],
  { averageRating = null, likes = null }: Partial<RecipeSuggestion> = {},
): RecipeResult => ({
  source: 'suggestion',
  suggestion: {
    recipe: frittata,
    coverage,
    missingIngredientCount,
    usedIngredientCount: used.length,
    firstUsedItemName: used[0] ?? null,
    expiringItemNames,
    averageRating,
    likes,
  },
});

const stew: CatalogRecipe = {
  provider: 'SPOONACULAR',
  providerRecipeId: '7',
  name: 'Catalog stew',
  imageUrl: null,
  servings: 4,
  totalTimeMinutes: null,
  likes: null,
};

const card = (row: RecipeResult, saved: ReadonlySet<string> = new Set()) =>
  toDisplayItems([row], t, saved)[0];

describe('a suggestion card', () => {
  it.each([
    {
      name: 'says what a new pantry uses and how much is left to buy, with no percentage',
      row: suggestion(18, 3, ['eggs']),
      says: t('recipes.usesYourMoreToBuy', { item: 'eggs', count: 3 }),
      badge: undefined,
    },
    {
      name: 'calls a recipe half held ready to cook, with the share held',
      row: suggestion(60, 3, ['eggs', 'cheddar']),
      says: t('recipes.readyToCook'),
      badge: t('recipes.pantryCoverage', { percent: 60 }),
    },
    {
      name: 'calls a recipe two short ready to cook, with no share under half',
      row: suggestion(33, 2, ['lemon']),
      says: t('recipes.readyToCook'),
      badge: undefined,
    },
    {
      name: 'names the stock about to expire that it uses',
      row: suggestion(70, 4, ['spinach'], ['Spinach']),
      says: 'Uses Spinach before it expires',
      badge: t('recipes.pantryCoverage', { percent: 70 }),
    },
    {
      name: 'names an item once however many of its stacks are expiring',
      row: suggestion(70, 4, ['milk'], ['milk', 'Milk ', 'eggs']),
      says: 'Uses milk, eggs before they expire',
      badge: t('recipes.pantryCoverage', { percent: 70 }),
    },
    {
      name: 'leads with the mean of its reviews',
      row: suggestion(60, 3, ['eggs'], [], { averageRating: 4.46, likes: 900 }),
      says: '⭐ 4.5 • ',
      badge: t('recipes.pantryCoverage', { percent: 60 }),
    },
    {
      name: 'leads with its catalog likes when it has no reviews',
      row: suggestion(60, 3, ['eggs'], [], { likes: 900 }),
      says: '❤️ 900 • ',
      badge: t('recipes.pantryCoverage', { percent: 60 }),
    },
  ])('$name', ({ row, says, badge }) => {
    const item = card(row);

    expect(item?.subtitle).toContain(says);
    expect(item?.badge?.text).toBe(badge);
  });

  it('names no tier, and no rating, for an unrated recipe that uses nothing held', () => {
    const item = card(suggestion(0, 6, []));

    expect(item?.subtitle).not.toContain(t('recipes.readyToCook'));
    expect(item?.subtitle).not.toMatch(/⭐|❤️/);
    expect(item?.badge).toBeUndefined();
    expect(item?.target).toMatchObject({ recipeId: 'r1' });
  });
});

describe('a recipe search lists', () => {
  const found: RecipeResult = {
    source: 'recipe',
    recipe: {
      ...frittata,
      isVegetarian: false,
      isVegan: false,
      isGlutenFree: false,
      isDairyFree: false,
    },
  };

  it.each([
    { saved: ['r1'], badge: t('recipes.savedBadge') },
    { saved: ['r2'], badge: undefined },
  ])(
    'marks it saved only when the person saved it ($saved)',
    ({ saved, badge }) => {
      expect(card(found, new Set(saved))?.badge?.text).toBe(badge);
    },
  );
});

describe('a catalog idea', () => {
  it('suggests a random one, opened through the API by its provider and id', () => {
    expect(card({ source: 'random', hit: stew })).toMatchObject({
      id: 'catalog-SPOONACULAR-7',
      title: 'Catalog stew',
      badge: { text: t('labels.suggested') },
      target: {
        catalog: {
          provider: 'SPOONACULAR',
          externalId: '7',
          name: 'Catalog stew',
        },
      },
    });
  });

  it('counts what the pantry holds of one it can make', () => {
    const item = card({
      source: 'pantry',
      match: { recipe: stew, usedIngredientCount: 2, missedIngredientCount: 1 },
    });

    expect(item?.badge?.text).toBe(
      t('recipes.pantryMatchLabel', { used: 2, count: 3, missing: 1 }),
    );
  });
});
