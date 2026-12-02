import { skipToken, useQuery } from '@apollo/client/react';
import { buildAllows } from '#config/buildFlags';
import type { FeatureFlag } from '#config/featureFlags';
import { isServerOwned, serverFlagsOf } from '#config/serverFeatureFlags';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useUser } from '#store/useAppStore';

/**
 * Whether a capability is on: the build allows it and, for a flag the server
 * owns, the server says so for this user. Until the server's first answer on
 * this device a server-owned flag is off; after it, the cached answer holds.
 */
export const useFeatureFlag = (flag: FeatureFlag): boolean => {
  const user = useUser();
  const { data, previousData, error } = useQuery(
    MyFeatureFlagsDocument,
    user ? { fetchPolicy: 'cache-first' } : skipToken,
  );
  useApolloErrorLogger(MyFeatureFlagsDocument, error);
  // A failed re-read empties `data`; the answer before it still stands.
  const answer = data ?? previousData;
  if (!buildAllows(flag)) return false;
  if (!isServerOwned(flag)) return true;
  const me = answer?.me;
  if (!me) return false;
  return serverFlagsOf(me.featureFlags)[flag] ?? false;
};
