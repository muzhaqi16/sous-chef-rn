import { logger } from '#utils/environment';

/**
 * Loads the store, which tells telemetry the person's consent as it loads, for
 * a start that renders no App. Off any entry path: nothing loads until called.
 */
export const loadStoreForTelemetry = (): void => {
  import('./index').catch((error: unknown) =>
    logger.warn('Loading the store for telemetry failed', error),
  );
};
