import type { Translate } from '#i18n/types';
import type { BadgeContent } from '#components/atoms/Badge';
import {
  catalogHintOf,
  type RecipeTarget,
} from '#features/recipes/hooks/useOpenCatalogRecipe';
import {
  rowKey,
  type FoundHit,
  type FoundRecipe,
  type IngredientMatch,
  type RandomHit,
  type RecipeRow,
  type RecipeSuggestion,
} from '#features/recipes/utils/recipeRows';
import {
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
  hit: FoundHit,
  translate: Translate,
): CardContent => ({
  ...recipeCardBasics(hit, translate),
  badge:
    hit.likes && hit.likes > 0
      ? { text: `❤️ ${hit.likes}`, variant: 'primary' }
      : undefined,
  target: { catalog: catalogHintOf(hit) },
});

function randomDisplayItem(hit: RandomHit, translate: Translate): CardContent {
  return {
    ...recipeCardBasics(hit, translate),
    badge: { text: translate('labels.suggested') },
    target: { catalog: catalogHintOf(hit) },
  };
}

/** What the pantry can make, its badge how much of it the pantry holds. */
function pantryDisplayItem(
  match: IngredientMatch,
  translate: Translate,
): CardContent {
  const { recipe: hit, usedIngredientCount, missedIngredientCount } = match;
  const totalIngredients = usedIngredientCount + missedIngredientCount;
  const subtitleParts: string[] = [];
  if (hit.likes) {
    subtitleParts.push(`❤️ ${hit.likes}`);
  }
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
 * A suggestion as its card: where it stands for the pantry, then the stock it
 * uses up first. Only a recipe ready to cook shows how much is held.
 */
function suggestionDisplayItem(
  suggestion: RecipeSuggestion,
  expiringNames: readonly string[],
  translate: Translate,
): CardContent {
  const { recipe, coverage, missingIngredientCount, usedIngredients } =
    suggestion;
  const tier = suggestionTier({
    coverage,
    missingIngredientCount,
    usedIngredientCount: usedIngredients.length,
  });
  // One name per item: two stacks of milk are still "Uses milk".
  const named = new Set<string>();
  const expiring = expiringNames
    .map(name => name.trim())
    .filter(name => {
      const key = name.toLocaleLowerCase();
      if (name === '' || named.has(key)) return false;
      named.add(key);
      return true;
    });
  const subtitleParts: string[] = [];
  const [firstUsed] = usedIngredients;
  const usedName = firstUsed?.item?.name;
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
      translate('recipes.usesExpiringSoon', {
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
  row: RecipeRow,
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
      return suggestionDisplayItem(row.suggestion, row.expiring, translate);
  }
}

/**
 * The rows as the list shows them, in the language of the caller's `t`.
 * `saved` holds the recipes the person saved.
 */
export const toDisplayItems = (
  rows: readonly RecipeRow[],
  translate: Translate,
  saved: ReadonlySet<string>,
): DisplayItem[] =>
  rows.map(row => ({ id: rowKey(row), ...cardContent(row, translate, saved) }));
