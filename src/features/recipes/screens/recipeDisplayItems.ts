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
  timeAndServings,
} from '#features/recipes/utils/recipeCardText';
import { coverageBadge } from '#features/recipes/ui/coverageBadge';
import { suggestionTier } from '#features/recipes/utils/recipeCoverage';

export interface DisplayItem {
  id: string;
  title: string;
  subtitle: string;
  badge?: BadgeContent;
  imageUrl?: string;
  target: RecipeTarget;
}

/** A card's content; its id is the row's key. */
type CardContent = Omit<DisplayItem, 'id'>;

/** A recipe the API holds. Its "Saved" badge is the user's own mark. */
const recipeDisplayItem = (
  recipe: FoundRecipe,
  translate: Translate,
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
  translate: Translate,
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
  translate: Translate,
): CardContent {
  return {
    ...recipeCardBasics(hit, translate),
    badge: { text: translate('labels.suggested') },
    target: { catalog: catalogHintOf(hit) },
  };
}

/** What the pantry can make, its badge how much of it the pantry holds. */
function pantryDisplayItem(
  match: CatalogMatch,
  translate: Translate,
): CardContent {
  const { recipe: hit, usedIngredientCount, missedIngredientCount } = match;
  const totalIngredients = usedIngredientCount + missedIngredientCount;
  const subtitleParts: string[] = [];
  const likes = likesText(hit.likes);
  if (likes) subtitleParts.push(likes);
  subtitleParts.push(
    ...timeAndServings(hit.totalTimeMinutes, hit.servings, translate),
  );

  return {
    title: hit.name,
    subtitle: subtitleParts.join(' • '),
    badge: {
      text: translate('recipes.pantryMatchLabel', {
        used: usedIngredientCount,
        count: totalIngredients,
        missing: missedIngredientCount,
      }),
      lines: [
        {
          icon: 'checkmark-circle',
          text: String(usedIngredientCount),
          variant: 'success',
        },
        {
          icon: 'cart-outline',
          text: String(missedIngredientCount),
          variant: 'warning',
        },
      ],
    },
    imageUrl: hit.imageUrl ?? undefined,
    target: { catalog: catalogHintOf(hit) },
  };
}

/**
 * A suggestion as its card: its rating, where it stands for the pantry, then
 * the stock it uses up first. Only a recipe ready to cook shows how much is held.
 */
function suggestionDisplayItem(
  suggestion: RecipeSuggestion,
  translate: Translate,
): CardContent {
  const {
    recipe,
    coverage,
    missingIngredientCount,
    usedIngredientCount,
    firstUsedItemName: usedName,
  } = suggestion;
  const tier = suggestionTier({
    coverage,
    missingIngredientCount,
    usedIngredientCount,
  });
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
  if (tier === 'ready') {
    subtitleParts.push(translate('recipes.readyToCook'));
  } else if (tier === 'almost') {
    // The stock about to expire already names what it uses.
    subtitleParts.push(
      expiring.length > 0 || !usedName
        ? translate('recipes.moreToBuy', { count: missingIngredientCount })
        : translate('recipes.usesYourMoreToBuy', {
            item: usedName,
            count: missingIngredientCount,
          }),
    );
  }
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
    badge: coverageBadge(coverage, translate, tier === 'ready'),
    imageUrl,
    target: { recipeId: recipe.id, row: { name: recipe.name, imageUrl } },
  };
}

function cardContent(
  row: RecipeResult,
  translate: Translate,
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
  translate: Translate,
  saved: ReadonlySet<string>,
): DisplayItem[] =>
  rows.map(row => ({
    id: resultKey(row),
    ...cardContent(row, translate, saved),
  }));
