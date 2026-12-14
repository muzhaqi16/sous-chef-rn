import { useApolloClient } from '@apollo/client/react';
import { useScreeningChange } from '#entities/account/accountData';
import { dropScreenedAnswers } from '#features/profile/cache/screenedAnswers';

/**
 * Drops the suggestions screened by the person's restrictions once the
 * server's copy of them changes, by this device's write or another's: asked
 * again before then, the server would screen by the old ones.
 */
export function useScreenedAnswersFollowServer(): void {
  const client = useApolloClient();
  useScreeningChange(() => {
    dropScreenedAnswers(client.cache);
  });
}
