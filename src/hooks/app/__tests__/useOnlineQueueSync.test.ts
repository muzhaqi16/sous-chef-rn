/**
 * Guard: queued writes must replay when the app starts already-online.
 *
 * `App` calls `useAppLifecycle()` BEFORE its `isHydrated` guard, so this hook
 * mounts on the first render with the store not yet hydrated. `isOnline`
 * defaults to `true` and never changes on an online launch, so a drain keyed on
 * connectivity alone ran once, before the session existed, and never again.
 */
import { act, renderHook } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { useBrandLists } from '#features/profile/hooks/useBrandLists';
import { UpdateBrandListDocument } from '#features/profile/hooks/useBrandLists.generated';
import { useOnlineQueueSync } from '../useOnlineQueueSync';

const LIST = 'list-1';
const USER = 'user-1';

/**
 * The person switched their brand list off while the device was offline, so
 * the change waits in the queue, unsent. The app then starts online with the
 * session not yet restored: `missing` has not landed.
 */
async function aChangeWaitsAtLaunch(missing: 'user' | 'accessToken') {
  const server = new EdgeServer().answers(UpdateBrandListDocument, {
    updateBrandList: null,
  });
  const { result } = renderHookOnDevice(() => useBrandLists(), {
    seed: [anAccount({ id: USER, brandLists: [{ id: LIST, name: 'Avoid' }] })],
    link: server.link,
    realLinks: true,
  });
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });
  await act(async () => {
    await result.current.setEnabled(LIST, false);
  });
  const { user, accessToken } = useStore.getState();
  const restore = () =>
    act(() => {
      useStore.setState(missing === 'user' ? { user } : { accessToken });
    });
  act(() => {
    useStore.setState(
      missing === 'user'
        ? { isOnline: true, user: null }
        : { isOnline: true, accessToken: null },
    );
  });
  return { server, restore };
}

describe('useOnlineQueueSync', () => {
  it.each(['user', 'accessToken'] as const)(
    'sends a waiting change once the %s lands, though connectivity never changed',
    async missing => {
      const { server, restore } = await aChangeWaitsAtLaunch(missing);

      renderHook(() => useOnlineQueueSync());
      expect(server.requestsFor(UpdateBrandListDocument)).toEqual([]);

      restore();
      await server.receives(UpdateBrandListDocument);
    },
  );

  // A refused token parks the change rather than dropping it; a restored or
  // rotated session never signs in, so only the new token can revive it.
  it('sends a change parked for re-auth once a new token lands', async () => {
    const server = new EdgeServer()
      .fails(
        UpdateBrandListDocument,
        new NetworkRequestError('Network request failed'),
        { times: 1 },
      )
      .fails(
        UpdateBrandListDocument,
        { message: 'Token invalid', extensions: { code: 'UNAUTHENTICATED' } },
        { times: 1 },
      )
      .answers(UpdateBrandListDocument, { updateBrandList: null });
    const { result } = renderHookOnDevice(() => useBrandLists(), {
      seed: [
        anAccount({ id: USER, brandLists: [{ id: LIST, name: 'Avoid' }] }),
      ],
      link: server.link,
      realLinks: true,
    });
    await act(async () => {
      await result.current.setEnabled(LIST, false);
    });

    renderHook(() => useOnlineQueueSync());
    await server.answered(UpdateBrandListDocument, 2);
    await queueDrained();
    act(() => {
      useStore.setState({ accessToken: 'rotated-token' });
    });

    await server.receives(UpdateBrandListDocument, 3);
  });
});
