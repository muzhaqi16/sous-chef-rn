import type { Translate } from '#i18n/types';
import { formatDecimal, formatRating } from '#utils/formatters/number';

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
