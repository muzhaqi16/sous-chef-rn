import { t } from '#i18n';
import { toDisplayItems } from '../recipeDisplayItems';
import type { RecipeRow } from '#features/recipes/utils/recipeRows';

const suggestion = (
  coverage: number,
  missingIngredientCount: number,
  used: string[],
): RecipeRow => ({
  source: 'suggestion',
  suggestion: {
    __typename: 'RecipeSuggestion',
    coverage,
    missingIngredientCount,
    usedIngredients: used.map(name => ({
      __typename: 'RecipeIngredient',
      id: `ing-${name}`,
      item: { __typename: 'Item', version: 1, id: `item-${name}`, name },
    })),
    expiringStacks: [],
    recipe: {
      id: 'r1',
      name: 'Frittata',
      imageUrl: null,
      servings: 2,
      totalTimeMinutes: null,
    },
  },
  expiring: [],
});

const card = (row: RecipeRow, saved: ReadonlySet<string> = new Set()) =>
  toDisplayItems([row], t, saved)[0];

describe('a suggestion card for a new pantry', () => {
  it('says what it uses and how much is left to buy, with no percentage', () => {
    const item = card(suggestion(18, 3, ['eggs']));

    expect(item?.subtitle).toContain(
      t('recipes.usesYourMoreToBuy', { item: 'eggs', count: 3 }),
    );
    expect(item?.badge).toBeUndefined();
  });

  it('calls a recipe half held ready to cook, with the share held', () => {
    const item = card(suggestion(60, 3, ['eggs', 'cheddar']));

    expect(item?.subtitle).toContain(t('recipes.readyToCook'));
    expect(item?.badge?.text).toBe(
      t('recipes.pantryCoverage', { percent: 60 }),
    );
  });

  it('calls a recipe two short ready to cook, with no share under half', () => {
    const item = card(suggestion(33, 2, ['lemon']));

    expect(item?.subtitle).toContain(t('recipes.readyToCook'));
    expect(item?.badge).toBeUndefined();
  });

  it('names no tier for a recipe that uses nothing held', () => {
    const item = card(suggestion(0, 6, []));

    expect(item?.subtitle).not.toContain(t('recipes.readyToCook'));
    expect(item?.badge).toBeUndefined();
  });
});

describe('a recipe search lists', () => {
  const found: RecipeRow = {
    source: 'recipe',
    recipe: {
      version: 1,
      id: 'r1',
      name: 'Frittata',
      imageUrl: null,
      servings: 2,
      totalTimeMinutes: null,
      diets: [],
      freeOf: [],
    },
  };

  it('marks one the person saved', () => {
    expect(card(found, new Set(['r1']))?.badge?.text).toBe(
      t('recipes.savedBadge'),
    );
  });

  it('marks none the person has not saved', () => {
    expect(card(found, new Set(['r2']))?.badge).toBeUndefined();
  });
});
