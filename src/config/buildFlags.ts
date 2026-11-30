import { appConfig } from './appConfig';
import { env } from './env';
import { resolveFeatureFlags, type FeatureFlag } from './featureFlags';

// A build's flags cannot change while it runs, so they resolve once, at the
// first read rather than at load: the build config is a platform service.
let buildFlags: Record<FeatureFlag, boolean> | undefined;

/**
 * Whether the build allows `flag`. The whole answer for a flag the server does
 * not own, so launch code that runs before React reads one here; React reads
 * every flag through `useFeatureFlag`, which adds the server's half.
 */
export const buildAllows = (flag: FeatureFlag): boolean =>
  (buildFlags ??= resolveFeatureFlags(
    appConfig.featureFlags,
    env.FEATURE_FLAGS,
  ))[flag];
