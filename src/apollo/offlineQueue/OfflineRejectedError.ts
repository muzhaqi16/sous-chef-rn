import type { OnlineWriteNeed } from '#apollo/pendingWrites/defineOnlineWrite';

/**
 * `queueLink` refusing a write that needs the server while the API is
 * unavailable, with what it needs the server for (null for a write declared
 * nowhere). It never touched the wire, so `networkStatusLink`'s breaker and
 * `telemetryLink`'s counter must NOT count it as evidence the API is down.
 */
export class OfflineRejectedError extends Error {
  readonly needs: OnlineWriteNeed | null;

  constructor(
    operationName?: string | null,
    needs: OnlineWriteNeed | null = null,
  ) {
    super(
      `Needs a connection: the API is unavailable and ${
        operationName ?? 'this mutation'
      } cannot be queued for replay`,
    );
    this.name = 'OfflineRejectedError';
    this.needs = needs;
  }
}

/**
 * Also matches on `name`, tolerating a transform that breaks `instanceof`
 * across a module boundary.
 */
export function isOfflineRejectedError(error: unknown): boolean {
  return (
    error instanceof OfflineRejectedError ||
    (error as { name?: string } | null)?.name === 'OfflineRejectedError'
  );
}
