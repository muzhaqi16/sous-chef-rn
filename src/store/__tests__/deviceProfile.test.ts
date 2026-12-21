import { useStore } from '#store';
import { viewerId, signedInUserId } from '#store/accessors';
import { storage, zustandStorage } from '#store/deviceStorage';
import {
  forgetDeviceProfile,
  markDeviceProfileLeaving,
  phoneOwnsRows,
  storedDeviceProfile,
} from '#store/deviceProfile';
import { DEVICE_PROFILE_KEY, STORAGE_KEY } from '#store/persistedKeys';
import type { User } from '#store/slices/authSlice';

const profile: User = {
  id: 'device-1',
  email: null,
  isEmailVerified: null,
  isOnboarded: false,
};

const account: User = {
  id: 'user-1',
  email: 'cook@example.com',
  isEmailVerified: true,
  isOnboarded: true,
};

/** The process ends and opens again over what the phone stored. */
async function relaunch(): Promise<void> {
  useStore.setState({ ...useStore.getInitialState() }, true);
  await useStore.persist.rehydrate();
}

beforeEach(() => {
  storage.clearAll();
  useStore.setState({ ...useStore.getInitialState() }, true);
});

describe('using the app without an account', () => {
  it('is who owns the rows, and is no one signed in', () => {
    useStore.getState().setDeviceProfile(profile);

    expect(viewerId()).toBe('device-1');
    expect(signedInUserId()).toBeNull();
    expect(phoneOwnsRows()).toBe(true);
  });

  it('comes back at the next launch with what changed since it started', async () => {
    useStore.getState().setDeviceProfile(profile);
    useStore.getState().setOnboarded(true);
    useStore.getState().updateUser({ firstName: 'Sam' });

    await relaunch();

    expect(useStore.getState().deviceProfile).toEqual({
      ...profile,
      isOnboarded: true,
      firstName: 'Sam',
    });
  });

  it.each([
    [
      'a build that discards the root store',
      () =>
        zustandStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            version: useStore.persist.getOptions().version! - 1,
            state: {},
          }),
        ),
    ],
    [
      'a root store that can’t be read',
      () => zustandStorage.setItem(STORAGE_KEY, '{'),
    ],
    [
      'its own record cut short',
      () => {
        const whole = storage.getString(DEVICE_PROFILE_KEY)!;
        storage.set(DEVICE_PROFILE_KEY, whole.slice(0, whole.length / 2));
        return Promise.resolve();
      },
    ],
  ])('survives %s', async (_, spoil) => {
    useStore.getState().setDeviceProfile(profile);
    await spoil();

    await relaunch();

    expect(viewerId()).toBe('device-1');
  });

  it('keeps the phone’s rows its own under someone new when its record says nothing, one person from then on', async () => {
    storage.set(DEVICE_PROFILE_KEY, '{');

    await relaunch();
    const first = viewerId();
    await relaunch();

    expect(useStore.getState().isHydrated).toBe(true);
    expect(phoneOwnsRows()).toBe(true);
    expect(first).toEqual(expect.any(String));
    expect(viewerId()).toBe(first);
  });

  it('is not there when the phone’s storage opened on its recovery copy', async () => {
    useStore.getState().setDeviceProfile(profile);
    const kept = storage.getString(DEVICE_PROFILE_KEY)!;
    storage.clearAll();
    await relaunch();

    expect(viewerId()).toBeNull();
    expect(phoneOwnsRows()).toBe(false);

    storage.set(DEVICE_PROFILE_KEY, kept);
    await relaunch();
    expect(viewerId()).toBe('device-1');
  });

  it('is never set beside an account', () => {
    useStore.getState().setDeviceProfile(profile);

    useStore.getState().setAuth(account, 'access', 'refresh');
    expect(useStore.getState()).toMatchObject({
      user: { id: 'user-1' },
      deviceProfile: null,
    });

    useStore.getState().setDeviceProfile(profile);
    expect(useStore.getState().deviceProfile).toBeNull();
  });

  it('keeps its selections and settings when a failed sign-in ends', async () => {
    useStore.getState().setDeviceProfile(profile);
    useStore.setState({ selectedHomeId: 'home-1', accessToken: 'stale' });

    await useStore.getState().resetStore({ auth: true, ui: true });

    expect(useStore.getState()).toMatchObject({
      deviceProfile: profile,
      selectedHomeId: 'home-1',
      accessToken: null,
    });
  });

  it('is not resumed once it was leaving, and no longer owns its rows', async () => {
    useStore.getState().setDeviceProfile(profile);
    markDeviceProfileLeaving('deleted');

    await relaunch();

    expect(viewerId()).toBeNull();
    expect(storedDeviceProfile()).toMatchObject({ leaving: 'deleted' });
    expect(phoneOwnsRows()).toBe(false);

    forgetDeviceProfile();
    expect(storedDeviceProfile()).toBeNull();
  });
});
