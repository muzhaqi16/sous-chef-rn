import { SetContextLink } from '@apollo/client/link/context';
import { OperationTypeNode } from 'graphql';
import { sessionAccessToken } from '#store/sessionAccessors';
import { deferTokenRefresh, isDeviceOnline } from '#store/networkAccessors';
import { env } from '#config/env';
import { LogoutCleanup } from '../logoutCleanup';
import { getDeviceId } from '#services/auth/deviceId';
import { isTokenExpired, isTokenExpiringSoon } from '#utils/tokenExpiry';
import { proactiveTokenRefresh } from './refreshToken';
import { logger } from '#utils/environment';
import { SessionError } from '#apollo/utils/sessionError';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import {
  LoginDocument,
  RefreshTokenDocument,
  RegisterDocument,
} from '#operations/auth/auth.generated';
import { operationNameOf } from '../utils/documentOperation';
import { withinMs } from '#utils/withinMs';
import { generateId } from '#utils/generateId';

// Sent without an access token: each runs before a session exists.
const PUBLIC_OPERATIONS = [
  RefreshTokenDocument,
  LoginDocument,
  RegisterDocument,
].map(document => operationNameOf(document));

// Pre-request token validation buffer (5 minutes before expiry)
const REFRESH_BUFFER_MS = 5 * 60 * 1000;

/** ~40s worst case unbounded (3 retries x 10s abort); past this, send anyway. */
const AWAITED_REFRESH_CEILING_MS = 12_000;

/** The refresh, or null if it outruns the ceiling. Never rejects. */
const refreshWithinCeiling = (): Promise<string | null> =>
  withinMs(proactiveTokenRefresh(), AWAITED_REFRESH_CEILING_MS, null).catch(
    (error: unknown) => {
      logger.warn('[AuthLink] Awaited refresh rejected:', error);
      return null;
    },
  );

/**
 * A mutation's key: its pending write's id, else the one its first send
 * minted, which the operation keeps, so every resend of the write carries it.
 */
function writeKeyOf(
  operationType: OperationTypeNode,
  pendingWriteId: unknown,
  idempotencyKey: unknown,
): string | undefined {
  if (operationType !== OperationTypeNode.MUTATION) return undefined;
  if (typeof pendingWriteId === 'string') return pendingWriteId;
  return typeof idempotencyKey === 'string' ? idempotencyKey : generateId();
}

// Apollo types every context value `any`; an object is spread as the headers.
const isHeaderRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

// `allowDuringLogout` is set by a call that belongs to the sign-out itself: it
// dispatches before the session-ending gate closes and resolves after, so
// without the opt-in the logout cancels its own cleanup.
// `signInToken` is a sign-in's fresh access token, for a call that decides
// what the sign-in shows before the pair is stored. It never outranks a stored
// token, so it cannot point a live session's request elsewhere.
export const authLink = new SetContextLink(
  async (
    {
      headers: contextHeaders,
      allowDuringLogout,
      signInToken,
      pendingWriteId,
      idempotencyKey,
    },
    operation,
  ) => {
    const given = isHeaderRecord(contextHeaders) ? contextHeaders : undefined;
    // The API refuses a signed-in mutation without one, and an unquoted one:
    // it is an RFC 9651 String.
    const key = writeKeyOf(
      operation.operationType,
      pendingWriteId,
      idempotencyKey,
    );
    const headers = key ? { ...given, 'idempotency-key': `"${key}"` } : given;

    // Skip operations during logout to prevent unnecessary auth errors
    if (
      !allowDuringLogout &&
      LogoutCleanup.shouldSkipOperation(operation.operationName)
    ) {
      // Coded so the offline queue parks this write instead of withdrawing it:
      // the session ending is not the server refusing the write.
      throw new SessionError(
        TopLevelErrorCode.Unauthenticated,
        'Operation cancelled due to logout process',
      );
    }

    // Always include the API key for all requests
    const apiKey = env.API_KEY;

    // The server binds the session to this device on sign-in and echoes it on
    // subscription payloads as `originatorClientId`. Null before storage opens;
    // an absent header leaves the request unattributed, not refused.
    const deviceId = getDeviceId();

    // Skip auth header for public operations but keep API key
    if (
      operation.operationName &&
      PUBLIC_OPERATIONS.includes(operation.operationName)
    ) {
      return {
        idempotencyKey: key,
        headers: {
          ...headers,
          ...(apiKey && { 'x-api-key': apiKey }),
          ...(deviceId && { 'x-device-id': deviceId }),
        },
      };
    }

    // Get the access token for authentication (if available)
    let token =
      sessionAccessToken() ??
      (typeof signInToken === 'string' ? signInToken : null);

    // A sign-out call takes whatever token is still stored. Rotating here would
    // write a fresh pair back into the store and Keychain moments after
    // `resetStore` cleared them, re-arming the session being ended.
    if (allowDuringLogout) {
      return {
        idempotencyKey: key,
        headers: {
          ...headers,
          ...(apiKey && { 'x-api-key': apiKey }),
          ...(token && { authorization: `Bearer ${token}` }),
          ...(deviceId && { 'x-device-id': deviceId }),
        },
      };
    }

    // Never decide LOCALLY that a session is dead: a clock-skew guess misfires
    // and an API outage still reports `isOnline`. Only refreshToken.ts confirms
    // it, server-side, and it keeps the cache on a network failure.
    if (token && isTokenExpiringSoon(token, REFRESH_BUFFER_MS)) {
      if (!isDeviceOnline()) {
        // Offline: skip the refresh attempt (it would only retry-and-fail, adding
        // latency to every request). Defer — the request hits cache or fails at
        // the network layer, and we re-auth when back online.
        deferTokenRefresh();
      } else if (isTokenExpired(token)) {
        // Awaiting the SINGLE-FLIGHT refresh stops N concurrent operations each
        // presenting the same dead JWT and each drawing a rotation. A failure
        // resolves null: send the old token and let the reactive 401 decide.
        token = (await refreshWithinCeiling()) ?? token;
      } else {
        // Still valid, so nothing needs the refresh to finish — fire-and-forget
        // rather than stalling every concurrent request behind one shared retry
        // loop. If it fails, the reactive 401 path is the fallback.
        void proactiveTokenRefresh();
      }
    }

    if (!token) {
      logger.debug(
        '[AuthLink] No access token available for operation:',
        operation.operationName,
      );
    }

    return {
      idempotencyKey: key,
      headers: {
        ...headers,
        // Always include API key
        ...(apiKey && { 'x-api-key': apiKey }),
        // Include authorization header only when token is available
        ...(token && { authorization: `Bearer ${token}` }),
        // Omitted rather than substituted when storage has not opened yet
        ...(deviceId && { 'x-device-id': deviceId }),
      },
    };
  },
);
