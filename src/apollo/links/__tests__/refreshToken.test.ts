// Mock jwt-decode
jest.unmock('../refreshToken');

jest.mock('jwt-decode', () => ({
  jwtDecode: jest.fn(),
}));

// Mock store
jest.mock('#store', () => ({
  useStore: {
    getState: jest.fn(() => ({
      accessToken: 'mock-access-token',
      refreshToken: 'mock-refresh-token',
      tokenRefreshFailed: jest.fn(),
      setTokens: jest.fn(),
      setNeedsTokenRefresh: jest.fn(),
    })),
  },
}));

// Environment is auto-mocked via jest.setup.js (logger is jest.fn() no-ops,
// isDevelopment defaults to true) — no per-suite override needed.

// Mock isNetworkError
jest.mock('#utils/isNetworkError', () => ({
  isNetworkError: jest.fn(() => false),
}));

// A retry waits a backoff first; the wait itself is not under test.
jest.mock('#utils/backoff', () => ({
  ...jest.requireActual('#utils/backoff'),
  sleep: () => Promise.resolve(),
}));

// Mock wsLink
jest.mock('../wsLink', () => ({
  reconnectWebSocket: jest.fn(),
  registerTokenRefresh: jest.fn(),
  registerRotationGate: jest.fn(),
}));

import { CombinedGraphQLErrors } from '@apollo/client/errors';
import {
  getRefreshState,
  clearRefreshState,
  attemptTokenRefresh,
  proactiveTokenRefresh,
} from '../refreshToken';
import { useStore } from '#store';
import {
  ApolloClient,
  ApolloLink,
  InMemoryCache,
  Observable,
} from '@apollo/client';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { OperationTypeNode, parse } from 'graphql';
import { isNetworkError } from '#utils/isNetworkError';
import { reconnectWebSocket, registerRotationGate } from '../wsLink';
import { registerApolloClient } from '#apollo/clientRegistry';
import { isAuthRefusalCode } from '#apollo/utils/authErrorCodes';
import { classifyError } from '#apollo/offlineQueue/queueErrorPolicy';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { resetSessionEndingGate, whileSessionEnds } from '#store/sessionEnding';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';

const client = new ApolloClient({
  cache: new InMemoryCache(),
  link: ApolloLink.empty(),
  defaultOptions: APOLLO_DEFAULT_OPTIONS,
});
const mutate = jest.spyOn(client, 'mutate');
const mockedUseStore = useStore as jest.Mocked<typeof useStore>;
const mockedIsNetworkError = isNetworkError as jest.MockedFunction<
  typeof isNetworkError
>;
const mockedReconnectWebSocket = reconnectWebSocket as jest.MockedFunction<
  typeof reconnectWebSocket
>;
// The socket's side of the gate, registered as refreshToken.ts loads.
const rotationGate = jest.mocked(registerRotationGate).mock.calls[0]![0];
describe('refreshToken', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Reset the module-level refresh state
    clearRefreshState();
    // The client is injected at runtime (registerApolloClient) rather than
    // imported, so the refresh mutation reads it from the registered reference.
    registerApolloClient(client);
  });

  describe('getRefreshState', () => {
    it('returns initial state when no refresh is in progress', () => {
      const state = getRefreshState();

      expect(state).toEqual({
        isRefreshing: false,
        refreshPromise: null,
        handshake: null,
        retryCount: 0,
        lastRefreshTime: 0,
      });
    });

    it('returns a copy of the state (not a reference)', () => {
      const state1 = getRefreshState();
      const state2 = getRefreshState();

      expect(state1).toEqual(state2);
      expect(state1).not.toBe(state2); // Different object references
    });
  });

  describe('clearRefreshState', () => {
    it('resets the refresh state to initial values', () => {
      // Get state, verify initial
      clearRefreshState();
      const state = getRefreshState();

      expect(state.isRefreshing).toBe(false);
      expect(state.refreshPromise).toBeNull();
      expect(state.retryCount).toBe(0);
      expect(state.lastRefreshTime).toBe(0);
    });

    it('is safe to call multiple times', () => {
      clearRefreshState();
      clearRefreshState();
      clearRefreshState();

      const state = getRefreshState();
      expect(state.isRefreshing).toBe(false);
    });
  });

  describe('attemptTokenRefresh', () => {
    const mockOperation = {
      query: parse('query RefreshProbe { probe }'),
      variables: {},
      operationName: 'RefreshProbe',
      operationType: OperationTypeNode.QUERY,
      extensions: {},
      setContext: jest.fn(),
      getContext: jest.fn(() => ({ headers: {} })),
      client,
    } satisfies ApolloLink.Operation;

    const createMockForward = () =>
      jest.fn(
        () =>
          new Observable<ApolloLink.Result>(observer => {
            observer.next({ data: { probe: 'result' } });
            observer.complete();
          }),
      );

    beforeEach(() => {
      clearRefreshState();
      mockOperation.setContext.mockClear();
      mockOperation.getContext.mockClear();
    });

    it('starts a new refresh when no refresh is in progress', done => {
      const mockSetTokens = jest.fn();
      const mockTokenRefreshFailed = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: mockTokenRefreshFailed,
        setTokens: mockSetTokens,
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'RefreshTokenPayload',
            session: {
              accessToken: 'new-access-token',
              refreshToken: 'new-refresh-token',
            },
          },
        },
      });
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        next: () => {
          expect(mockSetTokens).toHaveBeenCalledWith({
            accessToken: 'new-access-token',
            refreshToken: 'new-refresh-token',
            replaces: 'mock-refresh-token',
          });
          expect(mockOperation.setContext).toHaveBeenCalled();
          done();
        },
        error: done,
      });
    });

    it('re-forwards with skipErrorLink instead of refreshing again when throttled', done => {
      // A successful refresh stamps lastRefreshTime (preserved across cycles).
      // A second 401 within MIN_REFRESH_INTERVAL must not start another refresh —
      // it re-forwards the op once with skipErrorLink instead.
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        accessToken: 'fresh-token',
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'RefreshTokenPayload',
            session: {
              accessToken: 'new-token',
              refreshToken: 'new-refresh',
            },
          },
        },
      });

      // First refresh succeeds and stamps lastRefreshTime.
      const obs1 = attemptTokenRefresh(mockOperation, createMockForward());
      obs1.subscribe({
        next: () => {
          const secondForward = createMockForward();
          const obs2 = attemptTokenRefresh(mockOperation, secondForward);
          obs2.subscribe({
            next: () => {
              // Throttled path: op re-forwarded once, errorLink suppressed,
              // and crucially the refresh mutation was NOT fired a second time.
              expect(secondForward).toHaveBeenCalledWith(mockOperation);
              expect(mockOperation.setContext).toHaveBeenCalledWith({
                skipErrorLink: true,
              });
              expect(mutate).toHaveBeenCalledTimes(1);
              done();
            },
            error: done,
          });
        },
        error: done,
      });
    });

    it('errors when no refresh token available and sets needsTokenRefresh flag', done => {
      const mockSetNeedsTokenRefresh = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: null,
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(),
        setNeedsTokenRefresh: mockSetNeedsTokenRefresh,
      });
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        error: (err: Error) => {
          expect(err).toBeDefined();
          expect(mockSetNeedsTokenRefresh).toHaveBeenCalledWith(true);
          done();
        },
      });
    });

    it('errors when refresh returns invalid response', done => {
      const mockTokenRefreshFailed = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: mockTokenRefreshFailed,
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'RefreshTokenPayload',
            session: {
              accessToken: null,
              refreshToken: null,
            },
          },
        },
      });
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        error: (err: Error) => {
          expect(err.message).toContain('Missing tokens');
          done();
        },
      });
    });

    it('reconnects websocket after successful refresh', done => {
      const mockSetTokens = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: jest.fn(),
        setTokens: mockSetTokens,
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'RefreshTokenPayload',
            session: {
              accessToken: 'new-access-token',
              refreshToken: 'new-refresh-token',
            },
          },
        },
      });
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        next: () => {
          expect(mockedReconnectWebSocket).toHaveBeenCalled();
          done();
        },
        error: done,
      });
    });

    it('handles token expired error by triggering logout with auth_rejected', done => {
      const mockTokenRefreshFailed = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: mockTokenRefreshFailed,
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockRejectedValue(
        new CombinedGraphQLErrors({
          errors: [
            {
              extensions: { code: 'UNAUTHENTICATED' },
              message: 'Token expired',
            },
          ],
        }),
      );
      (mockedIsNetworkError as jest.Mock).mockReturnValue(false);
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        error: () => {
          expect(mockTokenRefreshFailed).toHaveBeenCalledWith('auth_rejected');
          done();
        },
      });
    });

    it('rejects with a CODED error so the offline queue parks the write', done => {
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockRejectedValue(
        new CombinedGraphQLErrors({
          errors: [
            {
              extensions: { code: 'UNAUTHENTICATED' },
              message: 'Token expired',
            },
          ],
        }),
      );
      (mockedIsNetworkError as jest.Mock).mockReturnValue(false);

      const observable = attemptTokenRefresh(
        mockOperation,
        createMockForward(),
      );
      observable.subscribe({
        error: (err: { code?: string }) => {
          // A bare `Error` here classifies `unknown` in the offline queue, which
          // WITHDRAWS the queued write instead of parking it for the next
          // sign-in. Observed on an emulator: an offline create was discarded.
          expect(isAuthRefusalCode(err.code ?? '')).toBe(true);
          done();
        },
      });
    });

    it('handles AUTH_TOKEN_EXPIRED on the refresh mutation itself by triggering logout with auth_rejected', done => {
      const mockTokenRefreshFailed = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'expired-refresh-token',
        tokenRefreshFailed: mockTokenRefreshFailed,
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockRejectedValue(
        new CombinedGraphQLErrors({
          errors: [
            {
              extensions: { code: 'AUTH_TOKEN_EXPIRED' },
              message: 'Session ended',
            },
          ],
        }),
      );
      (mockedIsNetworkError as jest.Mock).mockReturnValue(false);
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        error: () => {
          expect(mockTokenRefreshFailed).toHaveBeenCalledWith('auth_rejected');
          done();
        },
      });
    });

    it('triggers logout when refresh resolves an AuthenticationError union member', done => {
      // `refresh` returns a RefreshResult union, so a rejected refresh token
      // arrives 200 as DATA — errorPolicy can't reject it. It must still end
      // the session rather than fall through to the deferred-retry path.
      const mockTokenRefreshFailed = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'revoked-refresh-token',
        tokenRefreshFailed: mockTokenRefreshFailed,
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'AuthenticationError',
            code: 'AUTH_REFRESH_TOKEN_INVALID',
            message: 'Refresh token has been revoked',
          },
        },
      });
      (mockedIsNetworkError as jest.Mock).mockReturnValue(false);
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        error: () => {
          expect(mockTokenRefreshFailed).toHaveBeenCalledWith('auth_rejected');
          done();
        },
      });
    });

    // A refresh token spent by a rotation that beat us to it. The session the
    // winner renewed is alive, so the only wrong move is to end it — and the
    // second-worst is to re-present the token that was just refused, which
    // hot-loops until the server's reuse grace window elapses and then revokes
    // the whole lineage.
    describe('superseded by a concurrent rotation', () => {
      let mockTokenRefreshFailed: jest.Mock;

      /**
       * Refuse the first exchange as superseded, then succeed.
       *
       * `storesSuccessor` is the difference between the two shapes: true means
       * the request that won the race wrote its successor through setTokens as
       * it resolved, so the store answers with a different token by the time we
       * retry. False is the lost-response case, where the winner was us and no
       * successor exists anywhere.
       */
      const supersedeFirstExchange = (storesSuccessor: boolean) => {
        let stored = 'spent-refresh-token';
        let call = 0;

        (mockedUseStore.getState as jest.Mock).mockImplementation(() => ({
          refreshToken: stored,
          tokenRefreshFailed: mockTokenRefreshFailed,
          setTokens: jest.fn(),
          setNeedsTokenRefresh: jest.fn(),
        }));

        mutate.mockImplementation(() => {
          call += 1;
          if (call === 1) {
            if (storesSuccessor) stored = 'successor-refresh-token';
            return Promise.resolve({
              data: {
                refresh: {
                  __typename: 'AuthenticationError',
                  code: 'AUTH_REFRESH_TOKEN_SUPERSEDED',
                  message:
                    'Refresh token was superseded by a more recent rotation.',
                },
              },
            });
          }
          return Promise.resolve({
            data: {
              refresh: {
                __typename: 'RefreshTokenPayload',
                session: {
                  accessToken: 'access-from-successor',
                  refreshToken: 'refresh-after-successor',
                },
              },
            },
          });
        });
      };

      beforeEach(() => {
        mockTokenRefreshFailed = jest.fn();
        (mockedIsNetworkError as jest.Mock).mockReturnValue(false);
      });

      it('retries with the successor the winner stored, and never ends the session', done => {
        supersedeFirstExchange(true);

        attemptTokenRefresh(mockOperation, createMockForward()).subscribe({
          next: () => {
            const [, retry] = mutate.mock.calls;
            expect(mutate).toHaveBeenCalledTimes(2);
            // The retry presents the successor, NOT the token just refused.
            expect(retry?.[0].variables).toEqual({
              input: { token: 'successor-refresh-token' },
            });
            expect(mockTokenRefreshFailed).not.toHaveBeenCalled();
            done();
          },
        });
      });

      it('defers without re-sending the spent token when no successor was stored', done => {
        // Our own response was the one that got lost, so nothing wrote a
        // successor. Re-sending the spent token would cross the server's
        // ten-second reuse window, and a replay past it revokes the whole
        // lineage — the one move that turns this recoverable refusal into a
        // dead session.
        supersedeFirstExchange(false);

        attemptTokenRefresh(mockOperation, createMockForward()).subscribe({
          error: () => {
            expect(mutate.mock.calls).toHaveLength(1);
            expect(mockTokenRefreshFailed).toHaveBeenCalledWith('unknown');
            expect(mockTokenRefreshFailed).not.toHaveBeenCalledWith(
              'auth_rejected',
            );
            done();
          },
        });
      });
    });

    it('defers instead of logging out when the refusal is a temporary AUTH_ACCOUNT_LOCKED', done => {
      // The API documents the lockout as self-clearing, so the session must
      // survive it — signing the user out would be unrecoverable for a window
      // that expires on its own.
      const mockTokenRefreshFailed = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: mockTokenRefreshFailed,
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'AuthenticationError',
            code: 'AUTH_ACCOUNT_LOCKED',
            message: 'Too many attempts',
          },
        },
      });
      (mockedIsNetworkError as jest.Mock).mockReturnValue(false);
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        error: () => {
          expect(mockTokenRefreshFailed).toHaveBeenCalledWith('unknown');
          expect(mockTokenRefreshFailed).not.toHaveBeenCalledWith(
            'auth_rejected',
          );
          done();
        },
      });
    });

    it('classifies a union refusal by code even when its message reads as a network failure', done => {
      // The message is server-authored free text. If it reached the network
      // heuristics, wording like "unreachable" would spin the refresh in a
      // retry loop against a token the server has permanently rejected.
      const mockTokenRefreshFailed = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'revoked-refresh-token',
        tokenRefreshFailed: mockTokenRefreshFailed,
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'AuthenticationError',
            code: 'AUTH_REFRESH_TOKEN_INVALID',
            message: 'Session store unreachable — token could not be verified',
          },
        },
      });
      // isNetworkError is the real trap: let it match, and assert the
      // code-based branch still wins because it runs first.
      (mockedIsNetworkError as jest.Mock).mockReturnValue(true);
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        error: () => {
          expect(mockTokenRefreshFailed).toHaveBeenCalledWith('auth_rejected');
          expect(mutate).toHaveBeenCalledTimes(1);
          done();
        },
      });
    });

    it('passes errorPolicy: "none" to client.mutate so errors reject and can be classified (not swallowed by the global "all")', done => {
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'RefreshTokenPayload',
            session: {
              accessToken: 'new-access-token',
              refreshToken: 'new-refresh-token',
            },
          },
        },
      });
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        next: () => {
          const [first] = mutate.mock.calls;
          expect(first?.[0].errorPolicy).toBe('none');
          done();
        },
        error: done,
      });
    });

    it('handles network error without calling tokenRefreshFailed', done => {
      const mockTokenRefreshFailed = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: mockTokenRefreshFailed,
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      const networkErr = new Error('Network request failed');
      mutate.mockRejectedValue(networkErr);
      (mockedIsNetworkError as jest.Mock).mockReturnValue(true);
      const mockForward = createMockForward();

      const observable = attemptTokenRefresh(mockOperation, mockForward);
      observable.subscribe({
        error: () => {
          // Network error — should NOT call tokenRefreshFailed at all
          expect(mockTokenRefreshFailed).not.toHaveBeenCalled();
          done();
        },
      });
    });

    describe('operations waiting on a refresh that fails', () => {
      /** One leader starts the refresh; the rest join it while it is in flight. */
      const collectErrors = (count: number): Promise<unknown[]> =>
        new Promise(resolve => {
          const errors: unknown[] = [];
          for (let i = 0; i < count; i++) {
            attemptTokenRefresh(mockOperation, createMockForward()).subscribe({
              error: (err: unknown) => {
                errors.push(err);
                if (errors.length === count) resolve(errors);
              },
            });
          }
        });

      beforeEach(() => {
        (mockedUseStore.getState as jest.Mock).mockReturnValue({
          refreshToken: 'mock-refresh-token',
          tokenRefreshFailed: jest.fn(),
          setTokens: jest.fn(),
          setNeedsTokenRefresh: jest.fn(),
        });
      });

      it('classifies every waiter as the refresh itself when it fails on the network', async () => {
        const networkFailure = new Error('Network request failed');
        mutate.mockRejectedValue(networkFailure);
        // Only the transport failure reads as network: an uncoded error handed
        // to a waiter must not pass for one.
        (mockedIsNetworkError as jest.Mock).mockImplementation(
          (error: unknown) => error === networkFailure,
        );

        const verdicts = (await collectErrors(3)).map(classifyError);

        // A waiter classified `unknown` is withdrawn by the queue: its write is destroyed.
        expect(verdicts.map(v => [v.type, v.retryable])).toEqual([
          ['network', true],
          ['network', true],
          ['network', true],
        ]);
      });

      it('defers every waiter when the refresh fails on neither the credential nor the network', async () => {
        mutate.mockRejectedValue(new Error('setTokens threw'));
        (mockedIsNetworkError as jest.Mock).mockReturnValue(false);

        const verdicts = (await collectErrors(3)).map(classifyError);

        expect(verdicts.map(v => [v.type, v.retryable])).toEqual([
          ['server', true],
          ['server', true],
          ['server', true],
        ]);
      });

      it('defers every waiter when the server refuses the refresh for a reason that keeps the session', async () => {
        mutate.mockResolvedValue({
          data: {
            refresh: {
              __typename: 'ForbiddenError',
              code: ErrorCode.Forbidden,
              message: 'Refresh not allowed from this client',
            },
          },
        });
        (mockedIsNetworkError as jest.Mock).mockReturnValue(false);

        const verdicts = (await collectErrors(3)).map(classifyError);

        expect(verdicts.map(v => [v.type, v.retryable])).toEqual([
          ['server', true],
          ['server', true],
          ['server', true],
        ]);
      });

      it('classifies every waiter as auth when the server refuses the refresh', async () => {
        mutate.mockRejectedValue(
          new CombinedGraphQLErrors({
            errors: [
              {
                extensions: { code: 'UNAUTHENTICATED' },
                message: 'Token expired',
              },
            ],
          }),
        );
        (mockedIsNetworkError as jest.Mock).mockReturnValue(false);

        const verdicts = (await collectErrors(3)).map(classifyError);

        expect(verdicts.map(v => [v.type, v.retryable])).toEqual([
          ['auth', true],
          ['auth', true],
          ['auth', true],
        ]);
      });
    });
  });

  describe('proactiveTokenRefresh', () => {
    beforeEach(() => {
      clearRefreshState();
    });

    it('returns new access token on success', async () => {
      const mockSetTokens = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: jest.fn(),
        setTokens: mockSetTokens,
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'RefreshTokenPayload',
            session: {
              accessToken: 'proactive-new-token',
              refreshToken: 'proactive-new-refresh',
            },
          },
        },
      });

      const result = await proactiveTokenRefresh();
      expect(result).toBe('proactive-new-token');
      expect(mockSetTokens).toHaveBeenCalledWith({
        accessToken: 'proactive-new-token',
        refreshToken: 'proactive-new-refresh',
        replaces: 'mock-refresh-token',
      });
    });

    it('returns null on failure without rethrowing', async () => {
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: null,
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });

      const result = await proactiveTokenRefresh();
      expect(result).toBeNull();
    });

    it('returns null on network error without rethrowing', async () => {
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockRejectedValue(new Error('Network error'));
      (mockedIsNetworkError as jest.Mock).mockReturnValue(true);

      const result = await proactiveTokenRefresh();
      expect(result).toBeNull();
    });

    it('resets refresh state after completion', async () => {
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'RefreshTokenPayload',
            session: {
              accessToken: 'new-token',
              refreshToken: 'new-refresh',
            },
          },
        },
      });

      await proactiveTokenRefresh();
      const state = getRefreshState();
      expect(state.isRefreshing).toBe(false);
      expect(state.refreshPromise).toBeNull();
    });
  });

  /**
   * A socket handshake presenting the refresh token holds the gate an HTTP
   * refresh does, until its ack or close; each waits for the other.
   */
  describe('a handshake holding the gate', () => {
    const storeHolding = (refreshToken: string, accessToken = 'access') => {
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        accessToken,
        refreshToken,
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      });
    };
    const rotatedOverHttp = {
      data: {
        refresh: {
          __typename: 'RefreshTokenPayload',
          session: { accessToken: 'http-access', refreshToken: 'http-refresh' },
        },
      },
    };

    beforeEach(() => {
      storeHolding('stored-refresh');
    });

    it('is refused while an HTTP refresh is in flight', () => {
      mutate.mockReturnValue(new Promise(() => {}));
      void proactiveTokenRefresh();

      expect(rotationGate.holdForHandshake('stored-refresh')).toBeNull();
    });

    it('is refused while another handshake holds it', () => {
      rotationGate.holdForHandshake('stored-refresh');

      expect(rotationGate.holdForHandshake('stored-refresh')).toBeNull();
    });

    it('keeps a scheduled refresh waiting, then hands it the pair the ack stored', async () => {
      const release = rotationGate.holdForHandshake('stored-refresh');
      const refreshed = proactiveTokenRefresh();
      await Promise.resolve();

      expect(mutate).not.toHaveBeenCalled();

      storeHolding('acked-refresh', 'acked-access');
      release!();

      await expect(refreshed).resolves.toBe('acked-access');
      expect(mutate).not.toHaveBeenCalled();
    });

    it('refreshes once the handshake rotated nothing', async () => {
      mutate.mockResolvedValue(rotatedOverHttp);
      const release = rotationGate.holdForHandshake('stored-refresh');
      const refreshed = proactiveTokenRefresh();
      release!();

      await expect(refreshed).resolves.toBe('http-access');
      expect(mutate).toHaveBeenCalledTimes(1);
    });

    it('lets a waiting refresh go when the session ends', async () => {
      mutate.mockResolvedValue(rotatedOverHttp);
      rotationGate.holdForHandshake('stored-refresh');
      const waiting = proactiveTokenRefresh();

      const refreshed = await whileSessionEnds(async () => {
        clearRefreshState();
        return waiting;
      });

      expect(refreshed).toBeNull();
      expect(mutate).not.toHaveBeenCalled();
    });
  });

  /**
   * The refresh token is single-use, so N concurrent rotations produce one
   * winner and N-1 losers holding a token their own client spent milliseconds
   * earlier. Every entry point therefore shares one exchange.
   */
  describe('single-flight', () => {
    const seedStore = () => {
      const setTokens = jest.fn();
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        refreshToken: 'mock-refresh-token',
        tokenRefreshFailed: jest.fn(),
        setTokens,
        setNeedsTokenRefresh: jest.fn(),
      });
      return setTokens;
    };

    beforeEach(() => {
      clearRefreshState();
      seedStore();
      mutate.mockResolvedValue({
        data: {
          refresh: {
            __typename: 'RefreshTokenPayload',
            session: {
              accessToken: 'rotated-token',
              refreshToken: 'rotated-refresh',
            },
          },
        },
      });
    });

    it('six concurrent callers spend exactly one rotation', async () => {
      const results = await Promise.all(
        Array.from({ length: 6 }, () => proactiveTokenRefresh()),
      );

      expect(mutate).toHaveBeenCalledTimes(1);
      expect(results).toEqual(Array(6).fill('rotated-token'));
    });

    it('a joiner is never turned away by the throttle', async () => {
      // The throttle guards a NEW exchange. Applying it to a caller that would
      // have joined the in-flight one would hand back a null token while a
      // perfectly good rotation was already running.
      const first = proactiveTokenRefresh();
      const joiner = proactiveTokenRefresh();

      expect(await joiner).toBe('rotated-token');
      expect(await first).toBe('rotated-token');
      expect(mutate).toHaveBeenCalledTimes(1);
    });

    it('refuses a new exchange inside MIN_REFRESH_INTERVAL', async () => {
      // authLink AWAITS this once the token is expired, so an unguarded entry
      // point would let a refresh that keeps failing start a fresh doomed
      // exchange per request rather than one per interval.
      await proactiveTokenRefresh();
      expect(mutate).toHaveBeenCalledTimes(1);

      const throttled = await proactiveTokenRefresh();

      expect(throttled).toBeNull();
      expect(mutate).toHaveBeenCalledTimes(1);
    });

    it('allows a new exchange once the interval has passed', async () => {
      await proactiveTokenRefresh();
      const MIN_REFRESH_INTERVAL_MS = 5000;
      const realNow = Date.now;
      const now = jest
        .spyOn(Date, 'now')
        .mockImplementation(() => realNow() + MIN_REFRESH_INTERVAL_MS + 1);

      expect(await proactiveTokenRefresh()).toBe('rotated-token');
      expect(mutate).toHaveBeenCalledTimes(2);

      now.mockRestore();
    });

    it('lets the socket recovery through the throttle', async () => {
      // The 4403 fast path needs a token before the socket's backoff elapses.
      // Throttled, it receives the same `null` a FAILED attempt returns, so the
      // recovery silently no-ops for the window with nothing to tell the two
      // apart.
      await proactiveTokenRefresh();
      expect(mutate).toHaveBeenCalledTimes(1);

      const recovered = await proactiveTokenRefresh({ reason: 'recovery' });

      expect(recovered).toBe('rotated-token');
      expect(mutate).toHaveBeenCalledTimes(2);
    });

    it('still throttles an ordinary caller after a recovery', async () => {
      await proactiveTokenRefresh({ reason: 'recovery' });

      expect(await proactiveTokenRefresh()).toBeNull();
    });
  });

  describe('a rotation that outlives its session', () => {
    const rotated = {
      data: {
        refresh: {
          __typename: 'RefreshTokenPayload',
          session: {
            accessToken: 'rotated-token',
            refreshToken: 'rotated-refresh',
          },
        },
      },
    };

    const seedStore = () => {
      const state = {
        refreshToken: 'mock-refresh-token' as string | null,
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(),
        setNeedsTokenRefresh: jest.fn(),
      };
      (mockedUseStore.getState as jest.Mock).mockImplementation(() => state);
      return state;
    };

    beforeEach(() => {
      clearRefreshState();
    });

    afterEach(() => {
      resetSessionEndingGate();
    });

    it('has the writer judge the pair against the token it presented', async () => {
      const state = seedStore();
      mutate.mockResolvedValue(rotated);

      await proactiveTokenRefresh();

      expect(state.setTokens).toHaveBeenCalledWith({
        accessToken: 'rotated-token',
        refreshToken: 'rotated-refresh',
        replaces: 'mock-refresh-token',
      });
    });

    it('discards a pair whose session was cleared while it was in flight', async () => {
      const state = seedStore();
      state.setTokens.mockReturnValue('outlived');
      mutate.mockResolvedValue(rotated);

      await expect(proactiveTokenRefresh()).resolves.toBeNull();
      expect(mockedReconnectWebSocket).not.toHaveBeenCalled();
    });

    it('hands a rotation begun before the sign-out to its caller, unstored and without re-dialling', async () => {
      const state = seedStore();
      state.setTokens.mockReturnValue('session_ending');
      let answer: (value: typeof rotated) => void = () => undefined;
      mutate.mockImplementation(
        () =>
          new Promise(resolve => {
            answer = resolve;
          }),
      );

      const inFlight = proactiveTokenRefresh();
      const token = await whileSessionEnds(async () => {
        answer(rotated);
        return inFlight;
      });

      expect(token).toBe('rotated-token');
      expect(mockedReconnectWebSocket).not.toHaveBeenCalled();
    });

    it('opens no rotation while a session ends', async () => {
      seedStore();
      mutate.mockResolvedValue(rotated);

      const token = await whileSessionEnds(() => proactiveTokenRefresh());

      expect(token).toBeNull();
      expect(mutate).not.toHaveBeenCalled();
    });
  });

  describe('while the app is in the background', () => {
    const storeHolding = (refreshToken: string) => {
      (mockedUseStore.getState as jest.Mock).mockReturnValue({
        accessToken: 'access',
        refreshToken,
        tokenRefreshFailed: jest.fn(),
        setTokens: jest.fn(() => 'stored'),
        setNeedsTokenRefresh: jest.fn(),
      });
    };
    const rotated = {
      data: {
        refresh: {
          __typename: 'RefreshTokenPayload',
          session: { accessToken: 'new-access', refreshToken: 'new-refresh' },
        },
      },
    };
    /** Every promise a refresh waits on has run. */
    const settled = () => new Promise(resolve => setImmediate(resolve));

    beforeEach(() => {
      mockedIsNetworkError.mockReturnValue(false);
      storeHolding('stored-refresh');
      mutate.mockResolvedValue(rotated);
      memoryLifecycle().moveTo('background');
    });

    afterEach(() => {
      memoryLifecycle().moveTo('active');
    });

    it('presents the refresh token once the person is back, once for every caller', async () => {
      const refreshes = [proactiveTokenRefresh(), proactiveTokenRefresh()];
      await settled();
      memoryLifecycle().moveTo('inactive');
      await settled();

      expect(mutate).not.toHaveBeenCalled();

      memoryLifecycle().moveTo('active');
      refreshes.push(proactiveTokenRefresh());

      await expect(Promise.all(refreshes)).resolves.toEqual([
        'new-access',
        'new-access',
        'new-access',
      ]);
      expect(mutate).toHaveBeenCalledTimes(1);
    });

    it('holds back the next attempt of a refresh that lost the network', async () => {
      memoryLifecycle().moveTo('active');
      mockedIsNetworkError.mockReturnValue(true);
      mutate.mockImplementationOnce(() => {
        memoryLifecycle().moveTo('background');
        return Promise.reject(new Error('Network down'));
      });

      const refreshed = proactiveTokenRefresh();
      await settled();

      expect(mutate).toHaveBeenCalledTimes(1);

      memoryLifecycle().moveTo('active');

      await expect(refreshed).resolves.toBe('new-access');
      expect(mutate).toHaveBeenCalledTimes(2);
    });

    it('gives a handshake no refresh token to present', () => {
      expect(rotationGate.holdForHandshake('stored-refresh')).toBeNull();

      memoryLifecycle().moveTo('active');

      expect(rotationGate.holdForHandshake('stored-refresh')).not.toBeNull();
    });
  });

  describe('the contract every return path owes its caller', () => {
    it("resolves rather than rejects when a JOINER's refresh throws", async () => {
      // The starter converts its own failure to null in its catch. A joiner was
      // handed the in-flight promise raw, so it rejected — and authLink's
      // `?? token` fallback, which absorbs a resolved null, cannot absorb that.
      mutate.mockRejectedValue(new Error('Network down'));

      const starter = proactiveTokenRefresh();
      const joiner = proactiveTokenRefresh();

      await expect(joiner).resolves.toBeNull();
      await expect(starter).resolves.toBeNull();
    });

    it('gives joiner and starter the same answer', async () => {
      mutate.mockRejectedValue(new Error('Network down'));

      const [starter, ...joiners] = await Promise.all(
        Array.from({ length: 6 }, () => proactiveTokenRefresh()),
      );

      expect(joiners).toEqual(Array(5).fill(starter));
    });
  });
});
