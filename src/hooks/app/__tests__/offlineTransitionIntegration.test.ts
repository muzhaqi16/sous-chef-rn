/**
 * Guard: going offline must leave the app actually treating itself as offline.
 *
 * The bug lived in the seam between the store and the breaker: `setOffline`
 * moved `apiReachable` to unknown, and the hook then asserted reachability
 * before branching on `isOnline`, so the whole offline window ran as if online.
 * The breaker's probes, the banner's dwell and the queue's refusal of an
 * online-only write are held by their own suites.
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

describe('the offline transition', () => {
  it('keeps a change made offline unsent, and sends it once the device is back', async () => {
    const server = new EdgeServer().answers(UpdateBrandListDocument, {
      updateBrandList: null,
    });
    const { result } = renderHookOnDevice(() => useBrandLists(), {
      seed: [
        anAccount({ id: 'user-1', brandLists: [{ id: LIST, name: 'Avoid' }] }),
      ],
      link: server.link,
      realLinks: true,
    });
    renderHook(() => useOnlineQueueSync());

    act(() => {
      useStore.getState().setOffline();
    });
    await act(async () => {
      await result.current.setEnabled(LIST, false);
    });
    expect(server.requestsFor(UpdateBrandListDocument)).toEqual([]);

    act(() => {
      useStore.getState().setOnline();
    });
    await server.receives(UpdateBrandListDocument);
  });
});
