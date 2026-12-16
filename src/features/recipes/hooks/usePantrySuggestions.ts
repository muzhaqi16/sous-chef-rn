import type { StandDownOptions } from '#hooks/apollo/standDownOptions';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useServerRecipeSuggestions } from './useServerRecipeSuggestions';

/**
 * The server's recipe suggestions ranked by the pantry, asked while `active`;
 * null where the build or the server switches them off.
 */
export function usePantrySuggestions(
  active: boolean,
  options: Pick<StandDownOptions, 'fetchPolicy'> = {},
) {
  const enabled = useFeatureFlag('pantrySuggestions');
  const suggestions = useServerRecipeSuggestions(enabled && active, options);
  return enabled ? suggestions : null;
}
