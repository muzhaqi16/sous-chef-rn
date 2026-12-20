import { skipToken, useQuery } from '@apollo/client/react';
import { appConfig } from '#config/appConfig';
import { env } from '#config/env';
import { resolveFeatureFlags, type FeatureFlag } from '#config/featureFlags';
import {
  isServerOwned,
  serverFlagsOf,
  type ServerFlagName,
} from '#config/serverFeatureFlags';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useAccountUser } from '#store/useAppStore';

// A build's flags cannot change while it runs, so they resolve once, at the
// first read rather than at load: the build config is a platform service.
let buildAllows: ((flag: FeatureFlag) => boolean) | undefined;

const allowedByBuild = (flag: FeatureFlag): boolean =>
  (buildAllows ??= resolveFeatureFlags(
    appConfig.featureFlags,
    env.FEATURE_FLAGS,
  ))(flag);

/**
 * @internal A test's build: the flags it states over the build's own; with
 * none, the build's own again.
 */
export function overrideBuildFlags(
  flags?: Partial<Record<FeatureFlag, boolean>>,
): void {
  if (!flags) {
    buildAllows = undefined;
    return;
  }
  const build = resolveFeatureFlags(appConfig.featureFlags, env.FEATURE_FLAGS);
  buildAllows = flag => flags[flag] ?? build(flag);
}

/**
 * Whether a capability is on: the build allows it and, for a flag the server
 * owns, the server says so for this user. Until the server's first answer on
 * this device a server-owned flag is off; after it, the cached answer holds.
 */
export const useFeatureFlag = (flag: FeatureFlag): boolean => {
  const user = useAccountUser();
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
  // A flag the schema adds and this build has not mapped fails to compile here.
  const states: readonly { flag: ServerFlagName; enabled: boolean }[] =
    me.featureFlags.map(({ flag: name, isEnabled }) => ({
      flag: name,
      enabled: isEnabled,
    }));
  return serverFlagsOf(states)[flag] ?? false;
};

/**
 * Keeps the server's flags read for the session, and current through resync,
 * so a screen's first read of a server-owned flag finds the answer, not off.
 */
export const useServerFeatureFlagsRead = (): void => {
  const user = useAccountUser();
  const { error } = useQuery(
    MyFeatureFlagsDocument,
    user ? { fetchPolicy: 'cache-first' } : skipToken,
  );
  useApolloErrorLogger(MyFeatureFlagsDocument, error);
};
