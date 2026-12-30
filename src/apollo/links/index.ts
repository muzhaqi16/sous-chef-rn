import { ApolloLink } from '@apollo/client';
import { answeredLink } from './answeredLink';
import { authLink } from './authLink';
import { createConsoleLink } from './consoleLink';
import { createTelemetryLink } from './telemetryLink';
import { createNeedsAccountLink } from './needsAccountLink';
import { createOfflineReadLink } from './offlineReadLink';
import { createAnswerOrderingLink } from './answerOrderingLink';
import { createHeldFieldLink } from './heldFieldLink';
import { createAnswerNotesLink } from './answerNotesLink';
import { createOnlineWriteCatchUpLink } from './onlineWriteCatchUpLink';
import { createNetworkStatusLink } from './networkStatusLink';
import { createClientReleaseLink } from './clientReleaseLink';
import { errorLink } from './errorLink';
import { retryLink } from './retryLink';
import { createTransportLink } from './transportLink';
import { createQueueLink } from '../offlineQueue/queueLink';
import { FEATURE_ANSWER_NOTES } from '#features/registry.cache';

/**
 * Create link chain for Apollo client
 * Full-featured configuration with offline support
 */
export function createLink({
  transport = createTransportLink(),
}: {
  /** The link that sends to the API; a test's fake server stands in for it. */
  transport?: ApolloLink;
} = {}) {
  // Console link configuration - only verbose in development
  const consoleLink = createConsoleLink({
    enabled: __DEV__,
    logVariables: __DEV__,
    logQuery: false, // Too verbose, disable even in dev
    logResponse: false, // Too verbose, disable even in dev
    logTiming: true,
    slowQueryThreshold: 1000,
  });

  // Telemetry link for tracking GraphQL operations
  const telemetryLink = createTelemetryLink();

  // Offline read link - answers queries from the cache while the API is unavailable
  const offlineReadLink = createOfflineReadLink();

  // Network status link - drives the API-reachability circuit breaker
  const networkStatusLink = createNetworkStatusLink();

  // Reads the server's soft "a newer build exists" signal off response extensions
  const clientReleaseLink = createClientReleaseLink();

  // Queue link for offline mutation support
  const queueLink = createQueueLink();

  // Order matters: what is refused or answered on the device comes first, so it
  // never reaches retryLink/errorLink as a doomed request. Deduplication is Apollo's own
  // `queryDeduplication: true`.

  return ApolloLink.from([
    createNeedsAccountLink(), // With no account, only a sign-in leaves the phone
    offlineReadLink, // Answer queries from the cache when offline (before telemetry to skip tracking)
    // Sees every read that may reach the network, so Apollo only sees ordered answers.
    createAnswerOrderingLink(), // An answer's older copy of a row never replaces a newer one
    createHeldFieldLink(), // A failed field, or a whole failed read, keeps what the device holds
    createAnswerNotesLink(FEATURE_ANSWER_NOTES), // What only a server's answer records
    createOnlineWriteCatchUpLink(), // An online write of held rows brings them in through the feed
    networkStatusLink, // Feed the API-reachability circuit breaker (one outcome/op)
    clientReleaseLink, // Surface the server's "newer build available" extension
    telemetryLink, // Track operations for monitoring
    retryLink, // Retry transient network failures (queries only)
    errorLink, // Refresh an expired session and record what failed; answers nothing itself
    answeredLink, // Notes what was answered since the last resync
    authLink, // Authentication headers (keeps the headers set before it)
    queueLink, // Queue mutations when offline
    consoleLink, // Development logging
    transport, // HTTP/WebSocket transport
  ]);
}
