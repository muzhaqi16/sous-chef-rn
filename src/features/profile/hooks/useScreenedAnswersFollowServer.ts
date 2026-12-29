import { useApolloClient } from '@apollo/client/react';
import { useScreeningChange } from '#entities/account/accountData';
import { useSharedNeedsChange } from '#entities/home/homeData';
import { dropScreenedAnswers } from '#features/profile/cache/screenedAnswers';

/**
 * Drops what the server screened by the person's restrictions, or by those
 * shared in one of their homes, once its copy of them changes, by this
 * device's write or another's: asked again before then, it would screen by the
 * old ones.
 */
export function useScreenedAnswersFollowServer(): void {
  const client = useApolloClient();
  const drop = () => dropScreenedAnswers(client.cache);
  useScreeningChange(drop);
  useSharedNeedsChange(drop);
}
