import { isAbortError } from './isAbortError';

/**
 * Runs a read nothing awaits. Under `errorPolicy: 'all'` its failure RESOLVES
 * with `error`, so a `.catch` alone hears neither the server nor the network:
 * `onFailure` hears both. A read a newer one replaced rejects with an abort,
 * which is no failure.
 */
export function onFailedRead(
  read: Promise<{ error?: unknown }>,
  onFailure: (error: unknown) => void,
): void {
  const report = (error: unknown): void => {
    if (error && !isAbortError(error)) onFailure(error);
  };
  void read.then(({ error }) => {
    report(error);
  }, report);
}
