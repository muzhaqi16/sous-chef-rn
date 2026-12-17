'use no memo';

import { renderHook, act } from '@testing-library/react-native';
import { AppState, Linking, type AppStateStatus } from 'react-native';
import { check, request, PERMISSIONS, RESULTS } from 'react-native-permissions';
import { usePermission } from '../usePermission';
import type { AppPermission } from '#services/permissions/PermissionService';

const CAMERA = PERMISSIONS.IOS.CAMERA;
const PHOTO_LIBRARY = PERMISSIONS.IOS.PHOTO_LIBRARY;

/**
 * The RN jest mock leaves `AppState.addEventListener` as a jest.fn returning a
 * subscription, so the registered listener can be driven directly.
 *
 * The mock's `remove()` does not unregister anything, so a listener the hook
 * has already torn down stays callable here. Reading the *most recent* 'change'
 * call is what keeps this driver honest: that is the only listener still
 * subscribed in production. Locating it by index keeps it in step with the
 * subscription it returned.
 */
function findAppStateChangeCall() {
  const mock = AppState.addEventListener as jest.Mock;
  const index = mock.mock.calls.reduce(
    (last, [event], i) => (event === 'change' ? i : last),
    -1,
  );
  if (index === -1) {
    throw new Error('usePermission did not subscribe to AppState "change"');
  }
  return {
    notify: mock.mock.calls[index][1] as (state: AppStateStatus) => void,
    subscription: mock.mock.results[index]!.value as { remove: jest.Mock },
  };
}

/** Waits for the hook's latest check to answer, and its answer to render. */
const checked = () =>
  act(async () => {
    await jest.mocked(check).mock.results.at(-1)?.value;
  });

describe('usePermission', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(check).mockResolvedValue(RESULTS.GRANTED);
    jest.mocked(request).mockResolvedValue(RESULTS.GRANTED);
  });

  it('reports neither granted nor blocked before the check resolves', () => {
    const { result } = renderHook(() => usePermission('camera'));

    expect(result.current.isChecking).toBe(true);
    expect(result.current.isGranted).toBe(false);
    expect(result.current.isBlocked).toBe(false);
  });

  it('checks permission on mount', async () => {
    renderHook(() => usePermission('camera'));

    await checked();
    expect(check).toHaveBeenCalledWith(CAMERA);
  });

  it('updates status after check resolves', async () => {
    jest.mocked(check).mockResolvedValue(RESULTS.GRANTED);

    const { result } = renderHook(() => usePermission('camera'));

    await checked();
    expect(result.current.isGranted).toBe(true);
  });

  it('isBlocked is true when status is blocked', async () => {
    jest.mocked(check).mockResolvedValue(RESULTS.BLOCKED);

    const { result } = renderHook(() => usePermission('camera'));

    await checked();
    expect(result.current.isBlocked).toBe(true);
    expect(result.current.isGranted).toBe(false);
  });

  it('asks the system for the permission and takes its answer', async () => {
    jest.mocked(check).mockResolvedValue(RESULTS.DENIED);
    jest.mocked(request).mockResolvedValue(RESULTS.GRANTED);

    const { result } = renderHook(() => usePermission('camera'));

    await checked();
    expect(result.current.isChecking).toBe(false);
    expect(result.current.isGranted).toBe(false);

    await act(async () => {
      const requestResult = await result.current.request();
      expect(requestResult).toBe('granted');
    });

    expect(request).toHaveBeenCalledWith(CAMERA);
    expect(result.current.isGranted).toBe(true);
  });

  it("opens the app's page in system settings", async () => {
    const { result } = renderHook(() => usePermission('camera'));

    await act(async () => {
      await result.current.openSettings();
    });

    expect(Linking.openURL).toHaveBeenCalledWith('app-settings:');
  });

  it('re-checks permission when permission parameter changes', async () => {
    jest
      .mocked(check)
      .mockResolvedValueOnce(RESULTS.GRANTED)
      .mockResolvedValueOnce(RESULTS.DENIED);

    const { result, rerender } = renderHook(
      ({ perm }: { perm: AppPermission }) => usePermission(perm),
      { initialProps: { perm: 'camera' } },
    );

    await checked();
    expect(result.current.isGranted).toBe(true);

    rerender({ perm: 'photoLibrary' });

    await checked();
    expect(check).toHaveBeenCalledWith(PHOTO_LIBRARY);
  });

  it('re-checks the permission when the app returns to the foreground', async () => {
    jest.mocked(check).mockResolvedValue(RESULTS.BLOCKED);

    const { result } = renderHook(() => usePermission('camera'));

    await checked();
    expect(result.current.isBlocked).toBe(true);

    // The person grants the permission in system settings and comes back.
    jest.mocked(check).mockClear().mockResolvedValue(RESULTS.GRANTED);
    const { notify } = findAppStateChangeCall();

    await act(async () => {
      notify('active');
    });

    expect(check).toHaveBeenCalledWith(CAMERA);
    await checked();
    expect(result.current.isGranted).toBe(true);
  });

  it('does not re-check while the app is leaving the foreground', async () => {
    const { result } = renderHook(() => usePermission('camera'));

    await checked();
    expect(result.current.isChecking).toBe(false);

    jest.mocked(check).mockClear();
    const { notify } = findAppStateChangeCall();

    await act(async () => {
      notify('background');
      notify('inactive');
    });

    expect(check).not.toHaveBeenCalled();
  });

  it('re-checks the newly requested permission after a permission change', async () => {
    jest.mocked(check).mockResolvedValue(RESULTS.DENIED);

    const { result, rerender } = renderHook(
      ({ perm }: { perm: AppPermission }) => usePermission(perm),
      { initialProps: { perm: 'camera' } },
    );

    await checked();
    expect(result.current.isChecking).toBe(false);

    rerender({ perm: 'photoLibrary' });

    await checked();
    expect(check).toHaveBeenCalledWith(PHOTO_LIBRARY);

    jest.mocked(check).mockClear();
    const { notify } = findAppStateChangeCall();

    await act(async () => {
      notify('active');
    });

    expect(check).toHaveBeenCalledWith(PHOTO_LIBRARY);
    expect(check).not.toHaveBeenCalledWith(CAMERA);
  });

  it('tears down the AppState subscription on unmount', async () => {
    const { result, unmount } = renderHook(() => usePermission('camera'));

    await checked();
    expect(result.current.isChecking).toBe(false);

    const { subscription } = findAppStateChangeCall();
    unmount();

    expect(subscription.remove).toHaveBeenCalled();
  });
});
