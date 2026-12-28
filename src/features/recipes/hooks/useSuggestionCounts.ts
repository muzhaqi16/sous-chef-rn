import { useEffect, useEffectEvent, useRef } from 'react';
import type { RecipeTarget } from '#features/recipes/domain/recipeTarget';
import {
  recordOpenedSuggestion,
  type SuggestedOn,
} from '#features/recipes/store/openedSuggestions';
import { useIsScreenFocused } from '#hooks/utils/useIsScreenFocused';
import { Telemetry } from '#services/telemetry';

/**
 * Counts a screen's recipe suggestions: shown once a visit, however often they
 * come and go within it, and each one opened, by the returned call.
 */
export function useSuggestionCounts(
  { surface, filtered }: SuggestedOn,
  isShown: boolean,
) {
  const isFocused = useIsScreenFocused();
  const countedThisVisit = useRef(false);
  const countShown = useEffectEvent(() => {
    Telemetry.trackEvent('recipe_suggestions_shown', { surface, filtered });
  });
  useEffect(() => {
    if (!isFocused) {
      countedThisVisit.current = false;
      return;
    }
    if (!isShown || countedThisVisit.current) return;
    countedThisVisit.current = true;
    countShown();
  }, [isFocused, isShown]);

  return (target: RecipeTarget) => {
    Telemetry.trackEvent('recipe_suggestion_opened', { surface, filtered });
    void recordOpenedSuggestion(target, { surface, filtered });
  };
}
