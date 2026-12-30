import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import type { BadgeContent } from '#components/atoms/Badge';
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
  likesText,
  ratingText,
  recipeCardBasics,
} from '#features/recipes/utils/recipeCardText';
import { pantryCountBadge } from '#features/recipes/ui/pantryCounts';
import type { RowStatus } from '#features/recipes/ui/RecipeRowText';

export interface DisplayItem {
  id: string;
  title: string;
  subtitle: string;
  /** A disliked food it needs, else the stock about to expire that it uses. */
  status?: RowStatus;
  badge?: BadgeContent;
  imageUrl?: string;
  target: RecipeTarget;
}

/** A card's content; its id is the row's key. */
type CardContent = Omit<DisplayItem, 'id'>;

/** A recipe the API holds. Its "Saved" badge is the user's own mark. */
const recipeDisplayItem = (
  recipe: FoundRecipe,
  translate: Translate<'recipes'>,
  saved: ReadonlySet<string>,
): CardContent => {
  const basics = recipeCardBasics(recipe, translate);
  return {
    ...basics,
    badge: saved.has(recipe.id)
      ? { text: translate('recipes.savedBadge'), variant: 'success' }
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
  badge: { text: translate('labels.suggested') },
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
    badge: pantryCountBadge(
      {
        have: usedIngredientCount,
        need: missedIngredientCount,
      },
      spoken,
    ),
  };
}

/** One name per item: two stacks of milk are still "Uses milk". */
function namedOnce(names: readonly string[]): string[] {
  const byKey = new Map<string, string>();
  for (const stated of names) {
    const name = stated.trim();
    const key = name.toLocaleLowerCase();
    if (name !== '' && !byKey.has(key)) byKey.set(key, name);
  }
  return [...byKey.values()];
}

/**
 * A suggestion's one line. A disliked food comes before stock about to expire,
 * since it decides whether the person wants the recipe at all.
 */
function suggestionStatus(
  { dislikedFoodNames, expiringItemNames }: RecipeSuggestion,
  translate: Translate<'recipes'>,
): RowStatus | undefined {
  const disliked = namedOnce(dislikedFoodNames);
  if (disliked.length > 0) {
    return {
      text: translate('labels.needsDisliked', { names: disliked.join(', ') }),
      tone: 'neutral',
    };
  }
  const expiring = namedOnce(expiringItemNames);
  if (expiring.length === 0) return undefined;
  return {
    text: translate('labels.usesExpiringSoon', {
      names: expiring.join(', '),
      count: expiring.length,
    }),
    tone: 'warning',
  };
}

/** A suggestion as its card: what is held and to buy, and its one line. */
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
    badge: pantryCountBadge(
      { have, need },
      translate('recipes.pantryCounts', {
        used: have,
        count: have + need,
        missing: need,
      }),
    ),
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

/** `toDisplayItems` over this feature's copy, for a screen of another feature. */
export function useToDisplayItems() {
  const { t } = useTranslation('recipes');
  return (rows: readonly RecipeResult[], saved: ReadonlySet<string>) =>
    toDisplayItems(rows, t, saved);
}
