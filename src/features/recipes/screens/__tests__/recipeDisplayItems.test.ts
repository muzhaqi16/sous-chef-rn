import { translateIn } from '#i18n';
import type {
  CatalogRecipe,
  RecipeResult,
  RecipeSuggestion,
} from '#features/recipes/domain/discovery';
import type { RecipeSummary } from '#entities/recipe/domain/recipe';
import { toDisplayItems } from '../recipeDisplayItems';

const t = translateIn('recipes');

const frittata = {
  id: 'r1',
  name: 'Frittata',
  imageUrl: null,
  servings: 2,
  totalTimeMinutes: null,
};

const suggestion = (
  missingIngredientCount: number,
  used: string[],
  expiringItemNames: string[] = [],
  {
    averageRating = null,
    likes = null,
    totalTimeMinutes = null,
  }: Partial<
    Pick<RecipeSuggestion, 'averageRating' | 'likes'> &
      Pick<RecipeSummary, 'totalTimeMinutes'>
  > = {},
): RecipeResult => ({
  source: 'suggestion',
  suggestion: {
    recipe: { ...frittata, totalTimeMinutes },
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
      name: 'six short says what is left to buy',
      row: suggestion(6, ['eggs', 'cheddar']),
      lines: ['6 more to buy · Uses your eggs'],
    },
    {
      name: 'two short says what is left to buy',
      row: suggestion(2, ['lemon']),
      lines: ['2 more to buy · Uses your lemon'],
    },
    {
      name: 'with nothing to buy claims only what is tracked, basics left out',
      row: suggestion(0, ['eggs']),
      lines: [
        'Tracked ingredients on hand',
        'Basics like salt and oil not counted',
      ],
    },
    {
      name: 'that uses nothing held is an idea',
      row: suggestion(6, []),
      lines: ['Recipe idea · 6 to buy'],
    },
    {
      name: 'leaves naming what it uses to the stock about to expire',
      row: suggestion(4, ['spinach'], ['Spinach']),
      lines: ['4 more to buy'],
    },
  ])('$name', ({ row, lines }) => {
    const item = card(row);

    expect(item?.match?.lines).toEqual(lines);
    expect(item?.badge).toBeUndefined();
  });

  it.each([
    {
      name: 'names the stock about to expire that it uses',
      row: suggestion(4, ['spinach'], ['Spinach']),
      facts: 'Uses Spinach before it expires • 2 servings',
    },
    {
      name: 'names an item once however many of its stacks are expiring',
      row: suggestion(4, ['milk'], ['milk', 'Milk ', 'eggs']),
      facts: 'Uses milk, eggs before they expire • 2 servings',
    },
    {
      name: 'leads with the mean of its reviews',
      row: suggestion(3, ['eggs'], [], { averageRating: 4.46, likes: 900 }),
      facts: '⭐ 4.5 • 2 servings',
    },
    {
      name: 'leads with its catalog likes when it has no reviews',
      row: suggestion(3, ['eggs'], [], { likes: 900 }),
      facts: '❤️ 900 • 2 servings',
    },
    {
      name: 'keeps its time and servings with no rating',
      row: suggestion(6, [], [], { totalTimeMinutes: 35 }),
      facts: '2 servings • 35 min',
    },
  ])('$name', ({ row, facts }) => {
    const item = card(row);

    expect(item?.subtitle).toBe(facts);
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

  it('says what a matched one needs besides the held ones, not that it must be bought', () => {
    const item = card({
      source: 'pantry',
      match: { recipe: stew, usedIngredientCount: 2, missedIngredientCount: 1 },
    });

    expect(item?.match?.lines).toEqual([
      'Needs 1 more ingredient · Uses 2 you have',
    ]);
    expect(item?.subtitle).toBe('4 servings');
    expect(item?.badge).toBeUndefined();
  });
});
