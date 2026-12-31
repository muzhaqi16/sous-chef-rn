import type { Translate } from '#i18n/types';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import type { RecipeTarget } from '#features/recipes/domain/recipeTarget';
import { catalogHintOf } from '#features/recipes/hooks/useOpenCatalogRecipe';
import {
  resultKey,
  type CatalogMatch,
  type CatalogRecipe,
  type FoundRecipe,
  type RecipeResult,
  type RecipeSuggestion,
} from '#features/recipes/domain/discovery';
import {
  cardCounts,
  likesText,
  pantryCardCounts,
  ratingText,
  recipeCardBasics,
  type CardCounts,
  type CardStatus,
} from './recipeCardText';

/** One word on a card: the person's own mark, or that it is only an idea. */
export interface CardMark {
  readonly kind: 'saved' | 'suggested';
  readonly text: string;
}

export interface DisplayItem {
  id: string;
  title: string;
  subtitle: string;
  /** The disliked foods it needs. */
  status?: CardStatus;
  /** Its ingredients held and not, where they were matched. */
  counts?: CardCounts;
  mark?: CardMark;
  imageUrl?: string;
  target: RecipeTarget;
}

/** A card's content; its id is the row's key. */
type CardContent = Omit<DisplayItem, 'id'>;

/** A recipe the API holds. "Saved" is the user's own mark. */
const recipeDisplayItem = (
  recipe: FoundRecipe,
  translate: Translate<'recipes'>,
  saved: ReadonlySet<string>,
): CardContent => {
  const basics = recipeCardBasics(recipe, translate);
  return {
    ...basics,
    mark: saved.has(recipe.id)
      ? { kind: 'saved', text: translate('recipes.savedBadge') }
      : undefined,
    target: {
      recipeId: recipe.id,
      row: { name: basics.title, imageUrl: basics.imageUrl },
    },
  };
};

/** A catalog recipe, its popularity after its facts. */
const catalogDisplayItem = (
  hit: CatalogRecipe,
  translate: Translate<'recipes'>,
): CardContent => ({
  ...recipeCardBasics(hit, translate, likesText(hit.likes)),
  target: { catalog: catalogHintOf(hit) },
});

const randomDisplayItem = (
  hit: CatalogRecipe,
  translate: Translate<'recipes'>,
): CardContent => ({
  ...catalogDisplayItem(hit, translate),
  mark: { kind: 'suggested', text: translate('labels.suggested') },
});

/** A catalog recipe matched against the held ingredients it was asked for. */
function pantryDisplayItem(
  { recipe: hit, usedIngredientCount, missedIngredientCount }: CatalogMatch,
  translate: Translate<'recipes'>,
): CardContent {
  // Counted against the names asked about, not the whole pantry, so what it
  // needs besides them is never said to be left to buy.
  const spoken = accessibilityLabelOf(
    usedIngredientCount > 0 &&
      translate('recipes.usesHeldCount', { used: usedIngredientCount }),
    missedIngredientCount > 0 &&
      translate('recipes.needsMoreIngredients', {
        count: missedIngredientCount,
      }),
  );
  return {
    ...catalogDisplayItem(hit, translate),
    counts: cardCounts(
      { have: usedIngredientCount, need: missedIngredientCount },
      spoken,
    ),
  };
}

/** One name per food, however many of the recipe's lines need it. */
function namedOnce(names: readonly string[]): string[] {
  const byKey = new Map<string, string>();
  for (const stated of names) {
    const name = stated.trim();
    const key = name.toLocaleLowerCase();
    if (name !== '' && !byKey.has(key)) byKey.set(key, name);
  }
  return [...byKey.values()];
}

/** The foods a suggestion needs that the person doesn't like. */
function suggestionStatus(
  { dislikedFoodNames }: RecipeSuggestion,
  translate: Translate<'recipes'>,
): CardStatus | undefined {
  const disliked = namedOnce(dislikedFoodNames);
  if (disliked.length === 0) return undefined;
  return {
    text: translate('labels.needsDisliked', { names: disliked.join(', ') }),
    tone: 'neutral',
  };
}

/** A suggestion as its card: what is held and to buy, and any disliked food. */
function suggestionDisplayItem(
  suggestion: RecipeSuggestion,
  translate: Translate<'recipes'>,
): CardContent {
  const {
    recipe,
    missingIngredientCount: need,
    usedIngredientCount: have,
  } = suggestion;
  const basics = recipeCardBasics(recipe, translate, ratingText(suggestion));
  return {
    ...basics,
    status: suggestionStatus(suggestion, translate),
    counts: pantryCardCounts({ have, need }, translate),
    target: {
      recipeId: recipe.id,
      row: { name: recipe.name, imageUrl: basics.imageUrl },
    },
  };
}

function cardContent(
  row: RecipeResult,
  translate: Translate<'recipes'>,
  saved: ReadonlySet<string>,
): CardContent {
  switch (row.source) {
    case 'recipe':
      return recipeDisplayItem(row.recipe, translate, saved);
    case 'catalog':
      return catalogDisplayItem(row.hit, translate);
    case 'random':
      return randomDisplayItem(row.hit, translate);
    case 'pantry':
      return pantryDisplayItem(row.match, translate);
    case 'suggestion':
      return suggestionDisplayItem(row.suggestion, translate);
  }
}

/**
 * The rows as the list shows them, in the language of the caller's `t`.
 * `saved` holds the recipes the person saved.
 */
export const toDisplayItems = (
  rows: readonly RecipeResult[],
  translate: Translate<'recipes'>,
  saved: ReadonlySet<string>,
): DisplayItem[] =>
  rows.map(row => ({
    id: resultKey(row),
    ...cardContent(row, translate, saved),
  }));
