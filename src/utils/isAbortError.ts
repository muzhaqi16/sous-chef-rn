import { isRecord } from './isRecord';

/**
 * A request the caller tore down, not a failure — typically a query cancelled
 * when the user navigates away, since `httpLink` forwards Apollo's cancellation
 * into the underlying fetch. `errorService.reportError` drops it. Told by its
 * name: a host's `DOMException` need not be an `Error`.
 */
export function isAbortError(error: unknown): boolean {
  return isRecord(error) && error.name === 'AbortError';
}
