import type { EventProperties } from '#services/telemetry/productEvents';
import { Telemetry } from '#services/telemetry';
import { takeOpenedSuggestion } from '#features/recipes/store/openedSuggestions';

type CookEvent = EventProperties<'recipe_consumption_confirmed'>;

/** The screen a planned meal was ticked on. */
export type CookStart = CookEvent['started_from'];

/**
 * Counts a recorded cook, sent or queued, and with it the suggestion the
 * recipe was opened from.
 */
export function countCook(
  recipeId: string,
  cook: Omit<CookEvent, 'recipe_id'>,
) {
  Telemetry.trackEvent('recipe_consumption_confirmed', {
    recipe_id: recipeId,
    ...cook,
  });
  void takeOpenedSuggestion(recipeId).then(suggestion => {
    if (suggestion) {
      Telemetry.trackEvent('recipe_suggestion_cooked', suggestion);
    }
  });
}
