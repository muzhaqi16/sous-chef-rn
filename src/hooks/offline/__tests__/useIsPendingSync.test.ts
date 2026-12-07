/**
 * A row created or edited offline looked identical to a synced one, so nothing
 * on screen distinguished work that had reached the server from work still
 * waiting in the queue.
 *
 * The snapshot must stay a primitive: this runs in a FlashList cell, so
 * returning the pending Set itself would re-render every visible row whenever
 * any queue entry changed.
 */
import { act, renderHook } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { useIsPendingSync } from '#hooks/offline/useIsPendingSync';
import { useBrandLists } from '#features/profile/hooks/useBrandLists';
import { UpdateBrandListDocument } from '#features/profile/hooks/useBrandLists.generated';

const LIST = 'list-1';

/**
 * Watches `id` while the person switches their brand list off and the
 * transport loses the change, so the app's queue keeps it.
 */
async function watchWhileAChangeWaits(id: string | undefined) {
  const server = new EdgeServer().fails(
    UpdateBrandListDocument,
    new NetworkRequestError('Network request failed'),
  );
  // Its own root, so only the queue's change can re-render it.
  const watched = renderHook(() => useIsPendingSync(id));
  const { result } = renderHookOnDevice(() => useBrandLists(), {
    seed: [
      anAccount({ id: 'user-1', brandLists: [{ id: LIST, name: 'Avoid' }] }),
    ],
    link: server.link,
    realLinks: true,
  });
  expect(watched.result.current).toBe(false);

  await act(async () => {
    await result.current.setEnabled(LIST, false);
  });
  return watched.result.current;
}

describe('useIsPendingSync', () => {
  it('turns true for a row whose change waits in the queue', async () => {
    expect(await watchWhileAChangeWaits(LIST)).toBe(true);
  });

  it('stays false for a row the queue does not hold', async () => {
    expect(await watchWhileAChangeWaits('list-2')).toBe(false);
  });

  it('stays false without an id', async () => {
    expect(await watchWhileAChangeWaits(undefined)).toBe(false);
  });
});
