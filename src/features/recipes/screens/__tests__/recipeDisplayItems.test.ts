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
    dislikedFoodNames = [],
    averageRating = null,
    likes = null,
    totalTimeMinutes = null,
  }: Partial<
    Pick<RecipeSuggestion, 'dislikedFoodNames' | 'averageRating' | 'likes'> &
      Pick<RecipeSummary, 'totalTimeMinutes'>
  > = {},
): RecipeResult => ({
  source: 'suggestion',
  suggestion: {
    recipe: { ...frittata, totalTimeMinutes },
    missingIngredientCount,
    usedIngredientCount: used.length,
    expiringItemNames,
    dislikedFoodNames,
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

/** What a card's badge draws, as its icons and values, a muted total after "of". */
const counts = (row: RecipeResult) =>
  card(row)?.badge?.lines?.map(({ icon, text, of }) =>
    of === undefined ? `${icon} ${text}` : `${icon} ${text} of ${of}`,
  );

describe('a suggestion card', () => {
  it.each([
    {
      name: 'little held',
      row: suggestion(2, ['lemon']),
      drawn: ['checkmark-circle 1 of 3', 'cart-outline 2'],
      spoken: '1 of 3 ingredients in your pantry, 2 to buy',
    },
    {
      name: 'everything held',
      row: suggestion(0, ['eggs', 'cheddar']),
      drawn: ['checkmark-circle 2/2'],
      spoken: '2 of 2 ingredients in your pantry, 0 to buy',
    },
    {
      name: 'nothing held',
      row: suggestion(6, []),
      drawn: ['checkmark-circle 0 of 6', 'cart-outline 6'],
      spoken: '0 of 6 ingredients in your pantry, 6 to buy',
    },
  ])(
    'counts what is held out of all, and what is to buy, with $name',
    ({ row, drawn, spoken }) => {
      expect(counts(row)).toEqual(drawn);
      expect(card(row)?.badge?.text).toBe(spoken);
      expect(card(row)?.status).toBeUndefined();
    },
  );

  it('counts nothing for a recipe of basics alone', () => {
    expect(card(suggestion(0, []))?.badge).toBeUndefined();
  });

  it.each([
    {
      name: 'names the stock about to expire that it uses',
      row: suggestion(4, ['spinach'], ['Spinach']),
      status: { text: 'Uses Spinach before it expires', tone: 'warning' },
      facts: '2 servings',
    },
    {
      name: 'names an item once however many of its stacks are expiring',
      row: suggestion(4, ['milk'], ['milk', 'Milk ', 'eggs']),
      status: { text: 'Uses milk, eggs before they expire', tone: 'warning' },
      facts: '2 servings',
    },
    {
      name: "names a food the person doesn't like, as their taste",
      row: suggestion(4, ['rice'], [], { dislikedFoodNames: ['Mushrooms'] }),
      status: { text: "You don't like: Mushrooms", tone: 'neutral' },
      facts: '2 servings',
    },
    {
      name: "names every food the person doesn't like",
      row: suggestion(4, ['rice'], [], {
        dislikedFoodNames: ['Mushrooms', 'Olives'],
      }),
      status: { text: "You don't like: Mushrooms, Olives", tone: 'neutral' },
      facts: '2 servings',
    },
    {
      name: 'names the disliked food rather than the stock about to expire',
      row: suggestion(4, ['cream'], ['Cream'], {
        dislikedFoodNames: ['Mushrooms'],
      }),
      status: { text: "You don't like: Mushrooms", tone: 'neutral' },
      facts: '2 servings',
    },
    {
      name: 'ends with the mean of its reviews',
      row: suggestion(3, ['eggs'], [], { averageRating: 4.46, likes: 900 }),
      facts: '2 servings • ⭐ 4.5',
    },
    {
      name: 'ends with its catalog likes when it has no reviews',
      row: suggestion(3, ['eggs'], [], { likes: 24647 }),
      facts: '2 servings • ❤️ 24,647',
    },
    {
      name: 'keeps its time and servings with no rating',
      row: suggestion(6, [], [], { totalTimeMinutes: 35 }),
      facts: '35 min • 2 servings',
    },
  ])('$name', ({ row, status, facts }) => {
    const item = card(row);

    expect(item?.status).toEqual(status);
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
    const row: RecipeResult = {
      source: 'pantry',
      match: { recipe: stew, usedIngredientCount: 2, missedIngredientCount: 1 },
    };

    expect(counts(row)).toEqual(['checkmark-circle 2 of 3', 'cart-outline 1']);
    expect(card(row)?.badge?.text).toBe(
      'Uses 2 you have, Needs 1 more ingredient',
    );
    expect(card(row)?.subtitle).toBe('4 servings');
  });
});
