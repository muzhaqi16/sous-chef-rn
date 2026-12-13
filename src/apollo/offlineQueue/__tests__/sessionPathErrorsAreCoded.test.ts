import { classifyError } from '../queueErrorPolicy';
import { SessionError } from '#apollo/utils/sessionError';
import { ErrorCode, TopLevelErrorCode } from '#graphql/generated/schemaTypes';

/**
 * The queue decides withdraw-vs-park from the error's CODE. A bare `Error`
 * thrown on a path a queued replay traverses classifies `unknown` and DESTROYS
 * the local change. Device-verified: of three writes queued across one revoked
 * session, only the one whose failure carried a code survived. The session-path
 * links construct no bare `Error` (`no-restricted-syntax` `bareSessionError`).
 */

describe('errors on the session path carry a code', () => {
  it.each([
    ErrorCode.AuthRefreshTokenSuperseded,
    ErrorCode.AuthRefreshTokenInvalid,
    TopLevelErrorCode.Unauthenticated,
  ])('%s classifies as auth, so the write parks', code => {
    const result = classifyError(
      new SessionError(code, 'session path failure'),
    );
    expect(result.type).toBe('auth');
    expect(result.retryable).toBe(true);
  });
});
