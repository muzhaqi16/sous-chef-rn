import type { SuggestionsAsked } from '#features/recipes/offline/discoveryData';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useServerRecipeSuggestions } from './useServerRecipeSuggestions';

/**
 * The server's recipe suggestions, best rated first, asked while `active`;
 * null where the build or the server switches them off.
 */
export function usePantrySuggestions(
  active: boolean,
  asked: SuggestionsAsked = {},
) {
  const enabled = useFeatureFlag('pantrySuggestions');
  const suggestions = useServerRecipeSuggestions(enabled && active, asked);
  return enabled ? suggestions : null;
}
