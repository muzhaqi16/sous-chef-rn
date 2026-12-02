import { skipToken, useQuery } from '@apollo/client/react';
import { appConfig } from '#config/appConfig';
import { env } from '#config/env';
import { resolveFeatureFlags, type FeatureFlag } from '#config/featureFlags';
import { isServerOwned, serverFlagsOf } from '#config/serverFeatureFlags';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useUser } from '#store/useAppStore';

// A build's flags cannot change while it runs, so they resolve once, at the
// first read rather than at load: the build config is a platform service.
let buildFlags: Record<FeatureFlag, boolean> | undefined;

const allowedByBuild = (flag: FeatureFlag): boolean =>
  (buildFlags ??= resolveFeatureFlags(
    appConfig.featureFlags,
    env.FEATURE_FLAGS,
  ))[flag];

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
  if (!allowedByBuild(flag)) return false;
  if (!isServerOwned(flag)) return true;
  const me = answer?.me;
  if (!me) return false;
  return serverFlagsOf(me.featureFlags)[flag] ?? false;
};

/**
 * Keeps the server's flags read for the session, and current through resync,
 * so a screen's first read of a server-owned flag finds the answer, not off.
 */
export const useServerFeatureFlagsRead = (): void => {
  const user = useUser();
  const { error } = useQuery(
    MyFeatureFlagsDocument,
    user ? { fetchPolicy: 'cache-first' } : skipToken,
  );
  useApolloErrorLogger(MyFeatureFlagsDocument, error);
};
