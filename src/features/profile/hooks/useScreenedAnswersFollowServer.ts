import { useApolloClient } from '@apollo/client/react';
import { useScreeningChange } from '#entities/account/accountData';
import { useServerDislikesChange } from '#entities/dislikedFood/dislikedFoodData';
import { useSharedNeedsChange } from '#entities/home/homeData';
import {
  dropRankedSuggestions,
  dropScreenedAnswers,
} from '#features/profile/cache/screenedAnswers';

/**
 * Drops what the server screened by the person's restrictions, or by those
 * shared in one of their homes, and what it ranked by the foods they don't
 * like, once its copy of them changes, by this device's write or another's:
 * asked again before then, it would answer by the old ones.
 */
export function useScreenedAnswersFollowServer(): void {
  const client = useApolloClient();
  const drop = () => dropScreenedAnswers(client.cache);
  useScreeningChange(drop);
  useSharedNeedsChange(drop);
  useServerDislikesChange(() => dropRankedSuggestions(client.cache));
}
