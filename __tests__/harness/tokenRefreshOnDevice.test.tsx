import { act } from '@testing-library/react-native';
import { RefreshTokenDocument } from '#operations/auth/auth.generated';
import { anAccount } from '#/test-utils/builders/account';
import { DEVICE_REFRESH_TOKEN } from '#/test-utils/builders/deviceClient';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  sessionRefreshToken,
  storeSessionTokens,
} from '#store/sessionAccessors';
import { refreshTokenNow } from '#store/tokenRefreshBridge';

/** A server that rotates the session it is asked to refresh. */
function rotating() {
  return new EdgeServer().answers(RefreshTokenDocument, {
    refresh: {
      __typename: 'RefreshTokenPayload',
      session: { accessToken: 'e30.rotated', refreshToken: 'rotated-refresh' },
    },
  });
}

describe('a device whose session refreshes', () => {
  it('presents its refresh token and holds the pair the server answers', async () => {
    const server = rotating();
    renderHookOnDevice(() => null, {
      seed: [anAccount()],
      link: server.link,
      refreshes: true,
    });

    await act(() => refreshTokenNow());

    expect(server.requestsFor(RefreshTokenDocument)).toEqual([
      { input: { token: DEVICE_REFRESH_TOKEN } },
    ]);
    expect(sessionRefreshToken()).toBe('rotated-refresh');
  });

  it('sends nothing where the test did not opt in', async () => {
    const server = rotating();
    renderHookOnDevice(() => null, {
      seed: [anAccount()],
      link: server.link,
      realLinks: true,
    });
    storeSessionTokens({ refreshToken: DEVICE_REFRESH_TOKEN });

    await act(() => refreshTokenNow());

    expect(server.requestsFor(RefreshTokenDocument)).toEqual([]);
  });

  it('refreshes again in the next test, from a clear refresh state', async () => {
    const server = rotating();
    renderHookOnDevice(() => null, {
      seed: [anAccount()],
      link: server.link,
      refreshes: true,
    });

    await act(() => refreshTokenNow());

    expect(server.requestsFor(RefreshTokenDocument)).toHaveLength(1);
  });
});
