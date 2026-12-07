jest.mock('#utils/errorSerialization', () => ({
  serializeError: jest.fn((e: unknown) => ({ message: String(e) })),
}));

jest.mock('#utils/errors/queryComplexity', () => ({
  isQueryComplexityError: jest.fn(),
  describeQueryComplexity: jest.fn(),
}));

jest.mock('#utils/errors/versionConflict', () => ({
  isVersionConflictError: jest.fn(),
  getVersionConflictMessage: jest.fn(),
}));

import { errorService, localizedErrorMessage } from '../errorService';
import { GraphQLNetworkError } from '#utils/errors/graphqlErrors';
import { Telemetry } from '#services/telemetry';
import { logger } from '#utils/environment';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import {
  isQueryComplexityError,
  describeQueryComplexity,
} from '#utils/errors/queryComplexity';
import {
  isVersionConflictError,
  getVersionConflictMessage,
} from '#utils/errors/versionConflict';
import {
  CombinedGraphQLErrors,
  ServerError,
  ServerParseError,
  CombinedProtocolErrors,
} from '@apollo/client/errors';

/** The server's refusal, as Apollo hands it over. */
const refused = (message: string, extensions: Record<string, unknown>) =>
  new CombinedGraphQLErrors({ errors: [{ message, extensions }] });

/** An HTTP answer with no GraphQL envelope. */
const httpStatus = (status: number, message: string) =>
  new ServerError(message, {
    response: new Response('', { status }),
    bodyText: '',
  });

describe('errorService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // -----------------------------------------------------------------------
  // getUserFriendlyMessage
  // -----------------------------------------------------------------------
  describe('getUserFriendlyMessage', () => {
    it('returns mapped message for a known error code', () => {
      expect(errorService.getUserFriendlyMessage('AUTH_TOKEN_EXPIRED')).toBe(
        'Your session has expired. Please sign in again',
      );
    });

    // settleMutation asks this to decide whether the code says more than the
    // field it arrived with; a code answering only with the caller's fallback
    // says nothing, so the field's copy must stay.
    it('reports which codes have copy of their own', () => {
      expect(errorService.hasUserFriendlyMessage('INSUFFICIENT_QUANTITY')).toBe(
        true,
      );
      expect(errorService.hasUserFriendlyMessage('UNKNOWN_XYZ')).toBe(false);
    });

    it('returns fallback message when error code is unknown', () => {
      expect(
        errorService.getUserFriendlyMessage('UNKNOWN_XYZ', 'Custom fallback'),
      ).toBe('Custom fallback');
    });

    it('returns default message when error code is unknown and no fallback', () => {
      expect(errorService.getUserFriendlyMessage('UNKNOWN_XYZ')).toBe(
        'An unexpected error occurred',
      );
    });

    // Both account states are mapped, and to different copy. A suspension is a
    // moderation decision and a lockout is a window that expires, so telling a
    // suspended user to wait it out sends them nowhere. Without a mapping the
    // suspended case fell through to the raw server message.
    it('distinguishes a suspended account from a temporary lockout', () => {
      expect(
        errorService.getUserFriendlyMessage(
          'AUTH_ACCOUNT_SUSPENDED',
          'raw server text',
        ),
      ).toBe('This account is no longer active. Please contact support.');
      expect(errorService.getUserFriendlyMessage('AUTH_ACCOUNT_LOCKED')).toBe(
        'Your account has been temporarily locked for security',
      );
    });
  });

  // -----------------------------------------------------------------------
  // isAuthError
  // -----------------------------------------------------------------------
  describe('isAuthError', () => {
    it('returns true for AUTH_ prefixed codes', () => {
      expect(errorService.isAuthError('AUTH_TOKEN_EXPIRED')).toBe(true);
      expect(errorService.isAuthError('AUTH_TOKEN_INVALID')).toBe(true);
    });

    it('returns true for UNAUTHENTICATED', () => {
      expect(errorService.isAuthError('UNAUTHENTICATED')).toBe(true);
    });

    // FORBIDDEN is authorization, not authentication. Treating it as an auth
    // error is what let a 403 be handled as a dead session.
    it('returns false for FORBIDDEN', () => {
      expect(errorService.isAuthError('FORBIDDEN')).toBe(false);
    });

    it('returns false for non-auth codes', () => {
      expect(errorService.isAuthError('VALIDATION_FAILED')).toBe(false);
      expect(errorService.isAuthError('NETWORK_ERROR')).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // reportError
  // -----------------------------------------------------------------------
  describe('reportError', () => {
    it('reports an Error instance to telemetry', () => {
      const err = new Error('Something broke');
      errorService.reportError(err, { operation: 'TestOp' });

      expect(Telemetry.trackError).toHaveBeenCalledWith(
        'Something broke',
        expect.objectContaining({ component: 'reported', operation: 'TestOp' }),
      );
    });

    it('reports a string error to telemetry', () => {
      errorService.reportError('string error', { operation: 'StringOp' });

      expect(Telemetry.trackError).toHaveBeenCalledWith(
        'string error',
        expect.objectContaining({ operation: 'StringOp' }),
      );
    });

    it('reports an unknown error type with "Unknown error" message', () => {
      errorService.reportError(42);

      expect(Telemetry.trackError).toHaveBeenCalledWith(
        'Unknown error',
        expect.objectContaining({ operation: 'Unknown' }),
      );
    });

    it('logs to logger.error in __DEV__ mode', () => {
      const err = new Error('dev error');
      errorService.reportError(err, { operation: 'DevOp' });

      expect(logger.error).toHaveBeenCalledWith(
        '[ErrorService] DevOp:',
        expect.any(Object),
      );
    });

    it('records an outcome the person can fix as a warning, not an error', () => {
      const error = refused('This pantry already holds that item', {
        code: 'PANTRY_ITEM_ALREADY_EXISTS',
      });
      const create = 'CreatePantryItem';

      errorService.reportError(error, { operation: create });

      expect(Telemetry.warn).toHaveBeenCalledWith(
        `Refused: PANTRY_ITEM_ALREADY_EXISTS in ${create}`,
        expect.objectContaining({ code: 'PANTRY_ITEM_ALREADY_EXISTS' }),
      );
      expect(Telemetry.trackError).not.toHaveBeenCalled();
    });

    it('labels a fault with its code', () => {
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      errorService.reportError(new Error('broke'), { operation: 'FaultOp' });

      expect(Telemetry.trackError).toHaveBeenCalledWith(
        'broke',
        expect.objectContaining({
          code: 'UNKNOWN_ERROR',
          operation: 'FaultOp',
        }),
      );
    });

    it('uses "Unknown" as default operation when no context provided', () => {
      errorService.reportError(new Error('no context'));

      expect(Telemetry.trackError).toHaveBeenCalledWith(
        'no context',
        expect.objectContaining({ operation: 'Unknown' }),
      );
    });
  });

  // -----------------------------------------------------------------------
  // classifyError
  // -----------------------------------------------------------------------
  describe('classifyError', () => {
    // Signing in without a connection: the fetch rejects with our own
    // `NetworkRequestError`. Read by the plain `instanceof Error` arm it was
    // UNKNOWN_ERROR, and the person was told "an unexpected error occurred".
    it('reads a fetch that never got an answer as a network error', () => {
      const result = errorService.classifyError(
        new NetworkRequestError('Network request failed'),
      );

      expect(result.error?.code).toBe('NETWORK_ERROR');
      expect(result.error?.message).toBe(
        errorService.getUserFriendlyMessage('NETWORK_ERROR'),
      );
    });

    it('detects a page limit refusal first', () => {
      const error = new Error('page limit');
      (isQueryComplexityError as jest.Mock).mockReturnValue(true);
      (describeQueryComplexity as jest.Mock).mockReturnValue(
        'Page limit message',
      );

      const result = errorService.classifyError(error);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('PAGINATION_LIMIT_EXCEEDED');
    });

    it('detects version conflict errors', () => {
      const error = new Error('conflict');
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(true);
      (getVersionConflictMessage as jest.Mock).mockReturnValue(
        'Version conflict occurred',
      );

      const result = errorService.classifyError(error);

      expect(result.error?.code).toBe('VERSION_CONFLICT');
    });

    it('handles CombinedGraphQLErrors with extensions code', () => {
      const error = refused('Not authorized', { code: 'FORBIDDEN' });
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.classifyError(error);

      expect(result.error?.code).toBe('FORBIDDEN');
      // Authorization, not authentication — this must not be reported as an
      // auth error or callers will treat a permission denial as a dead session.
      expect(result.error?.isAuthError).toBe(false);
    });

    it('handles CombinedGraphQLErrors with VALIDATION_FAILED and validationErrors', () => {
      const error = refused('Validation failed', {
        code: 'VALIDATION_FAILED',
        validationErrors: { name: 'Name is required' },
      });
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.classifyError(error);

      expect(result.error?.code).toBe('VALIDATION_FAILED');
      expect(result.error?.validationErrors).toEqual({
        name: 'Name is required',
      });
    });

    it('defaults to GRAPHQL_ERROR when no extensions code', () => {
      const error = refused('Something went wrong', {});
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.classifyError(error);

      expect(result.error?.code).toBe('GRAPHQL_ERROR');
    });

    it.each([
      [401, 'AUTH_TOKEN_INVALID'],
      [403, 'FORBIDDEN'],
      [404, 'NOT_FOUND'],
      [429, 'RATE_LIMIT_EXCEEDED'],
      [500, 'SERVICE_UNAVAILABLE'],
      [503, 'SERVICE_UNAVAILABLE'],
      [418, 'NETWORK_ERROR'],
    ])(
      'handles ServerError with status %i as %s',
      (statusCode, expectedCode) => {
        const error = httpStatus(statusCode, `Error ${statusCode}`);
        (isQueryComplexityError as jest.Mock).mockReturnValue(false);
        (isVersionConflictError as jest.Mock).mockReturnValue(false);

        const result = errorService.classifyError(error);

        expect(result.error?.code).toBe(expectedCode);
      },
    );

    it('uses fallback message for ServerError when message is empty', () => {
      const error = httpStatus(502, '');
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.classifyError(error);

      expect(result.error?.code).toBe('SERVICE_UNAVAILABLE');
    });

    it('handles ServerParseError as SERVICE_UNAVAILABLE', () => {
      const error = new ServerParseError(new Error('parse error'), {
        response: new Response('<html>', { status: 200 }),
        bodyText: '<html>',
      });
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.classifyError(error);

      expect(result.error?.code).toBe('SERVICE_UNAVAILABLE');
      expect(result.error?.message).toBe(
        "We're experiencing issues. Please try again shortly.",
      );
    });

    it('handles CombinedProtocolErrors as NETWORK_ERROR', () => {
      const error = new CombinedProtocolErrors([{ message: 'protocol error' }]);
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.classifyError(error);

      expect(result.error?.code).toBe('NETWORK_ERROR');
    });

    it('handles plain Error instances', () => {
      const error = new Error('Something unexpected');
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.classifyError(error);

      expect(result.error?.code).toBe('UNKNOWN_ERROR');
      // The thrown text is a diagnostic; the user reads localized copy.
      expect(result.error?.message).toBe('An unexpected error occurred');
    });

    it('handles string errors', () => {
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.classifyError('a string error');

      expect(result.error?.code).toBe('UNKNOWN_ERROR');
      expect(result.error?.message).toBe('An unexpected error occurred');
    });

    it('respects customMessage in config', () => {
      const error = new Error('original');
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.classifyError(error, {
        customMessage: 'Custom user message',
      });

      expect(result.error?.message).toBe('Custom user message');
    });

    // Classifying is how a caller decides; recording is reportError's, once.
    it('records nothing while classifying', () => {
      const error = new Error('quiet');
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      errorService.classifyError(error);

      expect(logger.error).not.toHaveBeenCalled();
      expect(logger.warn).not.toHaveBeenCalled();
      expect(Telemetry.trackError).not.toHaveBeenCalled();
      expect(Telemetry.warn).not.toHaveBeenCalled();
    });

    it('returns ERROR_HANDLER_FAILED when internal parsing throws', () => {
      // Force an internal throw by making isQueryComplexityError throw
      (isQueryComplexityError as jest.Mock).mockImplementation(() => {
        throw new Error('Internal failure');
      });

      const result = errorService.classifyError(new Error('anything'));

      expect(result.error?.code).toBe('ERROR_HANDLER_FAILED');
      expect(result.error?.message).toBe(
        'Something went wrong. Please try again.',
      );
      expect(result.error?.isAuthError).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // handleApolloError
  // -----------------------------------------------------------------------
  describe('handleApolloError', () => {
    it('returns a flat ApolloErrorResult', () => {
      (isQueryComplexityError as jest.Mock).mockReturnValue(false);
      (isVersionConflictError as jest.Mock).mockReturnValue(false);

      const result = errorService.handleApolloError(new Error('flat error'));

      expect(result.code).toBe('UNKNOWN_ERROR');
      expect(result.message).toBe('An unexpected error occurred');
      expect(result.isAuthError).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // handleMutation
  // -----------------------------------------------------------------------
});

describe('localizedErrorMessage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (isQueryComplexityError as jest.Mock).mockReturnValue(false);
    (isVersionConflictError as jest.Mock).mockReturnValue(false);
  });

  it("never returns the server's own message", () => {
    const serverText = 'An unexpected database error occurred';
    const message = localizedErrorMessage(
      refused(serverText, { code: 'NOT_FOUND' }),
    );

    // The server's text is unlocalizable English by construction — it belongs
    // in the log, never in front of a user.
    expect(message).not.toBe(serverText);
  });

  it('falls back to localized copy for an unmapped code, not the raw text', () => {
    const serverText = 'Some brand new server condition';
    const message = localizedErrorMessage(
      refused(serverText, { code: 'A_CODE_THE_CLIENT_HAS_NEVER_SEEN' }),
    );

    // A vaguer sentence in the right language beats a precise one in the wrong
    // language — and the precise one is in the report either way.
    expect(message).not.toBe(serverText);
    expect(typeof message).toBe('string');
    expect(message.length).toBeGreaterThan(0);
  });

  it('returns localized copy when the error carries no code at all', () => {
    const message = localizedErrorMessage(new Error('boom'));
    expect(message).not.toBe('boom');
    expect(message.length).toBeGreaterThan(0);
  });

  it("prefers the caller's copy over the read-oriented transport sentence", () => {
    const fallback = 'Something went wrong setting up your home.';
    const message = localizedErrorMessage(
      new GraphQLNetworkError('socket hang up'),
      fallback,
    );

    // `NETWORK_ERROR` resolves to "You're currently offline. Showing cached
    // data when available." — written for a READ. On a failed write that is
    // not merely vague but untrue: nothing is being shown and the change did
    // not land. The code says only that the request never arrived, which the
    // caller already knew; what failed is the half only the caller knows.
    expect(message).toBe(fallback);
  });

  it('still gives a transport failure a message when the caller has none', () => {
    const message = localizedErrorMessage(
      new GraphQLNetworkError('socket hang up'),
    );

    // A generic sentence in the reader's language beats no sentence.
    expect(message).not.toBe('socket hang up');
    expect(message.length).toBeGreaterThan(0);
  });
});
