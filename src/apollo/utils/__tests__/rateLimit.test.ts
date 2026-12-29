import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { serverWait, serverWaitMs, withJitter } from '../rateLimit';

const answered = (extensions: Record<string, unknown>) =>
  new CombinedGraphQLErrors({ errors: [{ message: 'refused', extensions }] });

const thrown = (
  status: number,
  extensions: Record<string, unknown>,
  headers: Record<string, string> = {},
) =>
  new ServerError('HTTP', {
    response: new Response('', { status, headers }),
    bodyText: JSON.stringify({ errors: [{ message: 'refused', extensions }] }),
  });

describe('serverWaitMs', () => {
  it('reads the wait a rate refusal names, else a minute', () => {
    expect(
      serverWaitMs(answered({ code: 'RATE_LIMIT_EXCEEDED', retryAfter: 2 })),
    ).toBe(2_000);
    expect(serverWaitMs(answered({ code: 'OPERATION_RATE_LIMITED' }))).toBe(
      60_000,
    );
  });

  it('reads the wait a shed names, in the body or the header', () => {
    expect(
      serverWaitMs(answered({ code: 'SERVICE_UNAVAILABLE', retryAfter: 5 })),
    ).toBe(5_000);
    expect(
      serverWaitMs(
        thrown(503, { code: 'SERVICE_UNAVAILABLE' }, { 'retry-after': '7' }),
      ),
    ).toBe(7_000);
  });

  it('names no wait for an unavailable answer that states none, or a bare 503', () => {
    expect(serverWaitMs(answered({ code: 'SERVICE_UNAVAILABLE' }))).toBeNull();
    expect(
      serverWaitMs(
        new ServerError('HTTP', {
          response: new Response('', { status: 503 }),
          bodyText: '<html>Service Unavailable</html>',
        }),
      ),
    ).toBeNull();
  });
});

describe('serverWait', () => {
  it.each([
    [
      "an operation's own budget",
      answered({ code: 'OPERATION_RATE_LIMITED', retryAfter: 9 }),
      true,
    ],
    [
      'the allowance of the work asked for',
      answered({ code: 'RATE_LIMIT_EXCEEDED', retryAfter: 9 }),
      true,
    ],
    [
      "the client's budget",
      answered({ code: 'RATE_LIMIT_EXCEEDED', limiter: 'ip', retryAfter: 9 }),
      false,
    ],
    [
      "the client's budget, refused before the request ran",
      thrown(429, { code: 'RATE_LIMIT_EXCEEDED', retryAfter: 9 }),
      false,
    ],
    ['a shed', answered({ code: 'SERVICE_UNAVAILABLE', retryAfter: 9 }), false],
  ])('says whether only one operation waits: %s', (_, error, oneOperation) => {
    expect(serverWait(error)).toEqual({ ms: 9_000, oneOperation });
  });
});

describe('withJitter', () => {
  it('never waits less than asked, nor more than a fifth over', () => {
    for (const random of [0, 0.5, 0.999]) {
      jest.spyOn(Math, 'random').mockReturnValue(random);
      const wait = withJitter(5_000);
      expect(wait).toBeGreaterThanOrEqual(5_000);
      expect(wait).toBeLessThanOrEqual(6_000);
    }
    jest.restoreAllMocks();
  });
});
