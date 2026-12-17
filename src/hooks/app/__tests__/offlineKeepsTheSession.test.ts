import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { DEVICE_REFRESH_TOKEN } from '#/test-utils/builders/deviceClient';
import {
  EdgeServer,
  appForegrounded,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { settledInAct } from '#/test-utils/settledInAct';
import { useBrandLists } from '#features/profile/hooks/useBrandLists';
import { UpdateBrandListDocument } from '#features/profile/hooks/useBrandLists.generated';
import { RefreshTokenDocument } from '#operations/auth/auth.generated';
import { authService } from '#services/authService';
import { useStore } from '#store';
import {
  sessionAccessToken,
  sessionRefreshToken,
  storeSessionTokens,
} from '#store/sessionAccessors';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { useAppStateLifecycle } from '../useAppStateLifecycle';
import { usePendingRevocationDrain } from '../usePendingRevocationDrain';

const USER = 'user-1';
const LIST = { id: 'l-1', name: 'Boycott', brands: [] };
const HOUR_MS = 60 * 60 * 1000;
// A refresh failing on the network retries after 1 s, then 2 s, each up to a
// quarter longer (`refreshToken.ts`'s `RETRY_BACKOFF`).
const RETRY_WAITS_MS = [1250, 2500];

/** A session's access token that stops working `inMs` from now. */
const tokenExpiringIn = (inMs: number): string => {
  const exp = Math.floor((Date.now() + inMs) / 1000);
  const claims = Buffer.from(JSON.stringify({ exp })).toString('base64url');
  return `e30.${claims}.device`;
};

/** A server that rotates the session it is asked to refresh. */
const rotating = () =>
  new EdgeServer()
    .answers(RefreshTokenDocument, {
      refresh: {
        __typename: 'RefreshTokenPayload',
        session: {
          accessToken: 'e30.rotated',
          refreshToken: 'rotated-refresh',
        },
      },
    })
    .answers(UpdateBrandListDocument, {
      updateBrandList: {
        __typename: 'UpdateBrandListPayload',
        brandList: { id: LIST.id, name: LIST.name },
      },
    });

/** The app as it opens: its lifecycle, and the brand lists a screen shows. */
function useOpenedApp() {
  useAppStateLifecycle();
  usePendingRevocationDrain();
  return useBrandLists();
}

const signedInAs = () => useStore.getState().user?.id ?? null;

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  useStore.setState({ isOnline: true, apiReachable: null });
});

it('stays signed in, reopened offline after its access token expired, and shows what the device holds', async () => {
  const server = rotating();
  useStore.setState({ isOnline: false, apiReachable: null });
  const { result } = renderHookOnDevice(useOpenedApp, {
    seed: [anAccount({ id: USER, brandLists: [LIST] })],
    link: server.link,
    refreshes: true,
  });
  const expired = tokenExpiringIn(-HOUR_MS);
  act(() => {
    storeSessionTokens({ accessToken: expired });
  });

  await appForegrounded();

  expect(signedInAs()).toBe(USER);
  expect(sessionAccessToken()).toBe(expired);
  expect(sessionRefreshToken()).toBe(DEVICE_REFRESH_TOKEN);
  expect(result.current.lists.map(list => list.name)).toEqual([LIST.name]);
  expect(server.requestsFor(RefreshTokenDocument)).toEqual([]);
});

it('stays signed in when renewing fails on the network, and renews once the server answers', async () => {
  const server = rotating().fails(
    RefreshTokenDocument,
    new NetworkRequestError('Network request failed'),
    { times: 3 },
  );
  const { result } = renderHookOnDevice(useOpenedApp, {
    seed: [anAccount({ id: USER, brandLists: [LIST] })],
    link: server.link,
    refreshes: true,
  });
  act(() => {
    storeSessionTokens({ accessToken: tokenExpiringIn(-HOUR_MS) });
  });

  // The retries wait out their backoff on the clock.
  jest.useFakeTimers();
  await appForegrounded();
  await server.answered(RefreshTokenDocument);
  for (const [retry, waitMs] of RETRY_WAITS_MS.entries()) {
    await act(() => jest.advanceTimersByTimeAsync(waitMs));
    await server.answered(RefreshTokenDocument, retry + 2);
  }
  jest.useRealTimers();

  // Later, the server answering, the person changes something.
  const later = Date.now() + 60_000;
  jest.spyOn(Date, 'now').mockReturnValue(later);
  await settledInAct(() => result.current.setEnabled(LIST.id, false));
  await server.answered(UpdateBrandListDocument);

  expect(server.requestsFor(RefreshTokenDocument)).toHaveLength(4);
  expect(signedInAs()).toBe(USER);
  expect(sessionAccessToken()).toBe('e30.rotated');
  expect(sessionRefreshToken()).toBe('rotated-refresh');
});

it('signs out offline at once, and tells the server once it answers', async () => {
  renderHookOnDevice(useOpenedApp, {
    seed: [anAccount({ id: USER, brandLists: [LIST] })],
    link: rotating().link,
    refreshes: true,
  });
  const revoked = new Promise<RequestInit | undefined>(resolve => {
    const deviceFetch = globalThis.fetch;
    jest.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).endsWith('/revoke')) {
        resolve(init);
        return Promise.resolve(new Response(null, { status: 200 }));
      }
      return deviceFetch(input, init);
    });
  });
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });

  await settledInAct(() => authService.logout());

  expect(signedInAs()).toBeNull();
  expect(globalThis.fetch).not.toHaveBeenCalledWith(
    expect.stringMatching(/\/revoke$/),
    expect.anything(),
  );

  act(() => {
    useStore.setState({ isOnline: true, apiReachable: true });
  });
  const request = await settledInAct(() => revoked);

  expect(JSON.parse(String(request?.body))).toEqual({
    refreshToken: DEVICE_REFRESH_TOKEN,
  });
});
