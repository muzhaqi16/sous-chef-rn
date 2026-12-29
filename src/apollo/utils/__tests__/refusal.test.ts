import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { refusalOf, refusalOfMember } from '../refusal';

const refused = (extensions: Record<string, unknown>) =>
  new CombinedGraphQLErrors({ errors: [{ message: 'refused', extensions }] });

const answered = (status: number, envelope?: Record<string, unknown>) =>
  new ServerError('Response not successful', {
    response: new Response('', { status }),
    bodyText: envelope
      ? JSON.stringify({ errors: [{ extensions: envelope }] })
      : '',
  });

describe('refusalOf', () => {
  it('is null for a failure the server never answered', () => {
    expect(refusalOf(new TypeError('Network request failed'))).toBeNull();
    expect(refusalOf(undefined)).toBeNull();
  });

  it.each([
    ['VERSION_CONFLICT', 'versionConflict'],
    ['NOT_FOUND', 'notFound'],
    ['FORBIDDEN', 'accessLost'],
    ['HOME_NOT_A_MEMBER', 'accessLost'],
    ['VALIDATION_FAILED', 'invalid'],
    ['INTERNAL_SERVER_ERROR', 'busy'],
    ['CLIENT_UPGRADE_REQUIRED', 'upgradeRequired'],
    ['PREMIUM_REQUIRED', 'other'],
  ])('reads %s as %s', (code, kind) => {
    expect(refusalOf(refused({ code }))?.kind).toBe(kind);
  });

  it('names the refused input by its last named segment', () => {
    expect(
      refusalOf(
        refused({ code: 'VALIDATION_FAILED', field: 'input.emails.1' }),
      ),
    ).toMatchObject({ kind: 'invalid', field: 'emails', standing: true });
  });

  it('reads a refused cursor as stale only when one was sent', () => {
    const error = refused({ code: 'VALIDATION_FAILED' });

    expect(refusalOf(error, 'cursor-2')?.kind).toBe('staleCursor');
    expect(refusalOf(error, null)?.kind).toBe('invalid');
  });

  it('tells the day’s allowance from a traffic limit', () => {
    expect(
      refusalOf(refused({ code: 'RATE_LIMIT_EXCEEDED', retryAfter: 3600 })),
    ).toMatchObject({ kind: 'allowanceSpent', retryAfter: 3600 });
    const traffic = { code: 'RATE_LIMIT_EXCEEDED', retryAfter: 30 };
    for (const error of [
      refused({ ...traffic, limiter: 'api_key' }),
      answered(429, traffic),
    ]) {
      expect(refusalOf(error)).toMatchObject({
        kind: 'busy',
        retryAfter: 30,
        standing: false,
      });
    }
  });

  it('reads a server fault as busy, and an answer that will not change as standing', () => {
    expect(refusalOf(answered(503))).toMatchObject({
      kind: 'busy',
      code: null,
      standing: false,
    });
    expect(refusalOf(refused({ code: 'NOT_FOUND' }))?.standing).toBe(true);
  });
});

describe('refusalOfMember', () => {
  it('reads a refusal member as an answer that stands', () => {
    expect(refusalOfMember('VERSION_CONFLICT', null)).toEqual({
      kind: 'versionConflict',
      code: 'VERSION_CONFLICT',
      field: null,
      retryAfter: null,
      standing: true,
    });
  });
});
