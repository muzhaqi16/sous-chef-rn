import { useEffect } from 'react';
import type { DocumentNode } from 'graphql';
import { InvariantError } from '@apollo/client/utilities/invariant';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { isNeedsAccountError } from '#utils/errors/needsAccountError';
import { Telemetry } from '#services/telemetry';
import { isApiUnavailable } from '#store/networkAccessors';
import { logger } from '#utils/environment';
import { isStoreResetCancellation } from '#utils/errors/libraryErrorMessages';

// Apollo raises its own faults as `InvariantError`: a cache write its type
// policies refuse, a store cleared under an in-flight query. Release builds
// replace the message with a code URL, so the class is the only stable signal.
// (@apollo/client 4.3.11; probes `refusedCacheWrite.library.test.ts`,
// `storeResetCancellation.library.test.ts`)
export function useApolloErrorLogger(
  document: DocumentNode,
  error: { message: string } | undefined,
): void {
  const operationName = operationNameOf(document);
  // A store reset (a session ending) fails every query in flight, and the phone
  // holds back what needs an account; nothing broke.
  const reportable =
    error && !isStoreResetCancellation(error) && !isNeedsAccountError(error)
      ? error
      : undefined;
  if (__DEV__ && reportable) {
    if (reportable instanceof InvariantError) {
      // Client-side, unrelated to reachability — always surface it.
      logger.warn(
        `[${operationName}] Apollo invariant — a client-side cache or link fault:`,
        reportable.message,
      );
    } else if (!isApiUnavailable()) {
      // Suppress the per-component network-error wall once the API is
      // known-unavailable — the breaker's verdict + networkStatusLink's
      // per-operation warning are the signal then.
      logger.warn(`[${operationName}] Query error:`, reportable.message);
    }
  }

  useEffect(() => {
    if (!reportable) return;
    const invariant = reportable instanceof InvariantError;
    Telemetry.error(
      `Apollo ${invariant ? 'invariant' : 'query'} error: ${operationName}`,
      {
        operation_name: operationName,
        error_message: reportable.message,
        error_type: invariant ? 'apollo_invariant' : 'graphql',
      },
    );
    Telemetry.increment('apollo_client_errors_total', 1, {
      operation: operationName,
      type: invariant ? 'invariant' : 'graphql',
    });
  }, [operationName, reportable]);
}
