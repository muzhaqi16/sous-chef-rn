import { useApolloClient } from '@apollo/client/react';
import { dropUnitSystemAnswers } from '#apollo/utils/unitSystemAnswers';
import { ACCOUNT_TABLE } from '#entities/user/accountRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { serverRowOf } from '#replica/serverState';
import { useTableRead } from '#replica/useLiveRows';
import { useServerChange } from '#replica/useServerChange';
import { useUserId } from '#store/useAppStore';

/**
 * Drops the answers given in the caller's unit system once the server's copy
 * of it changes, by this device's write or another's: asked again before
 * then, the server would answer in the old one.
 */
export function useUnitSystemAnswersFollowServer(): void {
  const client = useApolloClient();
  const userId = useUserId() ?? null;
  const unitSystem = useTableRead(
    heldReplica(),
    ACCOUNT_TABLE.name,
    `unit-system:${userId ?? ''}`,
    open => {
      const settings = userId
        ? serverRowOf(open, ACCOUNT_TABLE, userId)?.settings
        : null;
      return settings
        ? `${settings.preferredUnitSystem}:${settings.deviceUnitSystem}`
        : null;
    },
    null,
  );
  useServerChange(unitSystem, () => {
    dropUnitSystemAnswers(client.cache);
  });
}
