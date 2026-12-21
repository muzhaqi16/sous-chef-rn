import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import type { OfflineBannerCause } from '#store/slices/networkSlice';
import { useBrandLists } from '#features/profile/hooks/useBrandLists';
import { useOfflineStatus } from '../useOfflineStatus';

const LISTS = ['list-1', 'list-2', 'list-3'];

const NETWORK: Record<
  OfflineBannerCause,
  { isOnline: boolean; apiReachable: boolean | null }
> = {
  'api-unreachable': { isOnline: true, apiReachable: false },
  'device-offline': { isOnline: false, apiReachable: null },
};

/**
 * The status while `cause` holds and the person switches `pending` of their
 * brand lists off meanwhile, each change kept in the app's queue.
 */
async function statusFor(cause: OfflineBannerCause | null, pending = 0) {
  const { result } = renderHookOnDevice(
    () => ({ status: useOfflineStatus(), lists: useBrandLists() }),
    {
      seed: [
        anAccount({
          id: 'user-1',
          brandLists: LISTS.map(id => ({ id, name: `Brands ${id}` })),
        }),
      ],
      link: new EdgeServer().link,
      realLinks: true,
    },
  );
  await act(async () => {
    useStore.setState({
      ...(cause ? NETWORK[cause] : { isOnline: true, apiReachable: true }),
      offlineBannerCause: cause,
    });
    for (const id of LISTS.slice(0, pending)) {
      await result.current.lists.setEnabled(id, false);
    }
  });
  return result.current.status;
}

describe('useOfflineStatus', () => {
  it('reads online with no cause', async () => {
    expect((await statusFor(null)).offline).toBe(false);
  });

  it.each([
    [
      'api-unreachable',
      "Can't reach the server",
      "Changes will sync when it's back",
    ],
    [
      'device-offline',
      "You're offline",
      "Changes will sync when you're back online",
    ],
  ] as const)(
    'gives %s a short title and a detail',
    async (cause, title, detail) => {
      expect(await statusFor(cause)).toEqual({
        offline: true,
        title,
        detail,
        message: `${title}, ${detail}`,
        pendingCount: 0,
      });
    },
  );

  it.each([
    ['api-unreachable', 1, "1 change will sync when it's back"],
    ['api-unreachable', 3, "3 changes will sync when it's back"],
    ['device-offline', 1, "1 change will sync when you're back online"],
    ['device-offline', 3, "3 changes will sync when you're back online"],
  ] as const)(
    'counts what %s holds in the detail (%i)',
    async (cause, pending, detail) => {
      const status = await statusFor(cause, pending);

      expect(status.detail).toBe(detail);
      expect(status.pendingCount).toBe(pending);
    },
  );

  it('says nothing without an account, as nothing waits for a connection', () => {
    const { result } = renderHookOnDevice(useOfflineStatus, {
      seed: [aDeviceProfile()],
    });
    act(() => {
      useStore.setState({
        ...NETWORK['device-offline'],
        offlineBannerCause: 'device-offline',
      });
    });

    expect(result.current.offline).toBe(false);
  });

  it('reads the title and the detail as one label', async () => {
    expect((await statusFor('api-unreachable', 2)).message).toBe(
      "Can't reach the server, 2 changes will sync when it's back",
    );
  });
});
