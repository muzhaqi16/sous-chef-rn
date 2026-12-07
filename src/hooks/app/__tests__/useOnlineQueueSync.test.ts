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
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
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
});
