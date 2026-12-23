import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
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
import {
  matchStatus,
  type MatchStatus,
} from '#features/recipes/ui/matchStatus';

export interface DisplayItem {
  id: string;
  title: string;
  subtitle: string;
  /** Where it stands for the pantry; absent for one not matched against it. */
  match?: MatchStatus;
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

/** A catalog recipe from search, its popularity as the badge. */
const catalogDisplayItem = (
  hit: CatalogRecipe,
  translate: Translate<'recipes'>,
): CardContent => {
  const likes = likesText(hit.likes);
  return {
    ...recipeCardBasics(hit, translate),
    badge: likes ? { text: likes, variant: 'primary' } : undefined,
    target: { catalog: catalogHintOf(hit) },
  };
};

function randomDisplayItem(
  hit: CatalogRecipe,
  translate: Translate<'recipes'>,
): CardContent {
  return {
    ...recipeCardBasics(hit, translate),
    badge: { text: translate('labels.suggested') },
    target: { catalog: catalogHintOf(hit) },
  };
}

/** A catalog recipe matched against what the pantry holds. */
function pantryDisplayItem(
  { recipe: hit, usedIngredientCount, missedIngredientCount }: CatalogMatch,
  translate: Translate<'recipes'>,
): CardContent {
  const basics = recipeCardBasics(hit, translate);
  return {
    ...basics,
    subtitle: [likesText(hit.likes), basics.subtitle]
      .filter(Boolean)
      .join(' • '),
    match: matchStatus(
      {
        usesHeld: usedIngredientCount > 0,
        // Counted against the names asked about, not the whole pantry.
        missingIngredientCount: null,
        otherIngredientCount: missedIngredientCount,
      },
      translate,
      translate('recipes.usesHeldCount', { used: usedIngredientCount }),
    ),
    target: { catalog: catalogHintOf(hit) },
  };
}

/** A suggestion as its card: where it stands, its rating, the stock it uses up. */
function suggestionDisplayItem(
  suggestion: RecipeSuggestion,
  translate: Translate<'recipes'>,
): CardContent {
  const {
    recipe,
    missingIngredientCount,
    usedIngredientCount,
    firstUsedItemName: usedName,
  } = suggestion;
  // One name per item: two stacks of milk are still "Uses milk".
  const named = new Set<string>();
  const expiring = suggestion.expiringItemNames
    .map(name => name.trim())
    .filter(name => {
      const key = name.toLocaleLowerCase();
      if (name === '' || named.has(key)) return false;
      named.add(key);
      return true;
    });
  const subtitleParts: string[] = [];
  const rating = ratingText(suggestion);
  if (rating) subtitleParts.push(rating);
  if (expiring.length > 0) {
    subtitleParts.push(
      translate('labels.usesExpiringSoon', {
        names: expiring.join(', '),
        count: expiring.length,
      }),
    );
  }
  subtitleParts.push(
    translate('labels.servingsCount', { count: recipe.servings }),
  );
  if (recipe.totalTimeMinutes) {
    subtitleParts.push(
      translate('labels.min', { count: recipe.totalTimeMinutes }),
    );
  }

  const imageUrl = recipe.imageUrl ?? undefined;
  return {
    title: recipe.name,
    subtitle: subtitleParts.join(' • '),
    match: matchStatus(
      { usesHeld: usedIngredientCount > 0, missingIngredientCount },
      translate,
      // The stock about to expire already names what it uses.
      usedName && expiring.length === 0
        ? translate('recipes.usesYourItem', { item: usedName })
        : null,
    ),
    imageUrl,
    target: { recipeId: recipe.id, row: { name: recipe.name, imageUrl } },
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
