import { useApolloClient } from '@apollo/client/react';
import { heldIn } from '#apollo/feed/rowFeed';
import {
  ACCOUNT_TABLE,
  DIETARY_RESTRICTION_TABLE,
} from '#entities/user/accountRows.generated';
import { dropScreenedAnswers } from '#features/profile/cache/screenedAnswers';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { serverRowOf } from '#replica/serverState';
import { useTableRead } from '#replica/useLiveRows';
import { useServerChange } from '#replica/useServerChange';
import { useUserId } from '#store/useAppStore';

/** What the server screens suggestions by, as it holds it; null before the account is held. */
function screeningOf(store: RowStore, userId: string | null): string | null {
  const account = userId ? serverRowOf(store, ACCOUNT_TABLE, userId) : null;
  if (!account) return null;
  // A restriction carries no version, so its whole copy is compared.
  const restrictions = heldIn(store, [DIETARY_RESTRICTION_TABLE])
    .map(({ id }) => id)
    .sort()
    .flatMap(id => serverRowOf(store, DIETARY_RESTRICTION_TABLE, id) ?? []);
  return JSON.stringify([
    account.dietaryProfile?.religiousDiet ?? null,
    restrictions,
  ]);
}

/**
 * Drops the suggestions screened by the person's restrictions once the
 * server's copy of them changes, by this device's write or another's: asked
 * again before then, the server would screen by the old ones.
 */
export function useScreenedAnswersFollowServer(): void {
  const client = useApolloClient();
  const userId = useUserId() ?? null;
  const screening = useTableRead(
    heldReplica(),
    [ACCOUNT_TABLE.name, DIETARY_RESTRICTION_TABLE.name],
    `screening:${userId ?? ''}`,
    open => screeningOf(open, userId),
    null,
  );
  useServerChange(screening, () => {
    dropScreenedAnswers(client.cache);
  });
}
