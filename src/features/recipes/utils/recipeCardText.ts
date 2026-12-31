import type { Translate } from '#i18n/types';
import { formatDecimal, formatRating } from '#utils/formatters/number';

/** The one thing a recipe's card says besides its facts and counts. */
export interface CardStatus {
  readonly text: string;
  readonly tone: 'neutral' | 'warning';
}

/** How many of a recipe's ingredients are held and how many are not. */
interface IngredientCounts {
  readonly have: number;
  readonly need: number;
}

/** A card's counts, and the words that say them. */
export interface CardCounts extends IngredientCounts {
  readonly spoken: string;
}

/** The counts a card shows; a recipe with nothing to count has none. */
export const cardCounts = (
  { have, need }: IngredientCounts,
  spoken: string,
): CardCounts | undefined =>
  have + need === 0 ? undefined : { have, need, spoken };

/** A recipe's ingredients against the whole pantry: what is held, and to buy. */
export const pantryCardCounts = (
  { have, need }: IngredientCounts,
  translate: Translate<'recipes'>,
): CardCounts | undefined =>
  cardCounts(
    { have, need },
    translate('recipes.pantryCounts', {
      used: have,
      count: have + need,
      missing: need,
    }),
  );

/** "25 min", "4 servings": the time only when it is known. */
export function timeAndServings(
  totalTimeMinutes: number | null | undefined,
  servings: number,
  translate: Translate<'recipes'>,
): string[] {
  const parts: string[] = [];
  if (totalTimeMinutes) {
    parts.push(translate('labels.min', { count: totalTimeMinutes }));
  }
  parts.push(translate('labels.servingsCount', { count: servings }));
  return parts;
}

interface CardRecipe {
  name: string;
  totalTimeMinutes?: number | null;
  servings: number;
  imageUrl?: string | null;
}

/** A card's title, "25 min • 4 servings • ⭐ 4.5" line and image. */
export function recipeCardBasics(
  recipe: CardRecipe,
  translate: Translate<'recipes'>,
  popularity: string | null = null,
): { title: string; subtitle: string; imageUrl: string | undefined } {
  return {
    title: recipe.name,
    subtitle: [
      ...timeAndServings(recipe.totalTimeMinutes, recipe.servings, translate),
      ...(popularity ? [popularity] : []),
    ].join(' • '),
    imageUrl: recipe.imageUrl ?? undefined,
  };
}

/** "❤️ 1,200": how many liked it in its catalog; null when none did or it states none. */
export const likesText = (likes: number | null | undefined): string | null =>
  likes ? `❤️ ${formatDecimal(likes)}` : null;

/** Its reviews' mean as "⭐ 4.5", else its catalog's likes; null with neither. */
export const ratingText = ({
  averageRating,
  likes,
}: {
  averageRating: number | null;
  likes: number | null;
}): string | null =>
  averageRating === null
    ? likesText(likes)
    : `⭐ ${formatRating(averageRating)}`;
