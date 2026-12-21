import { act, renderHook } from '@testing-library/react-native';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { seedDevice } from '#/test-utils/builders/seed';
import { t } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import type { RefreshOutcome } from '#utils/refreshOutcome';
import { usePullToRefresh } from '../usePullToRefresh';

const cancelled = Object.assign(new Error('Aborted'), { name: 'AbortError' });

const pulled = async (ask: () => Promise<RefreshOutcome | null>) => {
  const { result } = renderHook(() => usePullToRefresh(ask));
  await act(async () => {
    result.current.onRefresh();
  });
  return result.current;
};

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('usePullToRefresh', () => {
  it('spins until what it asked for has settled', async () => {
    let settle: (outcome: RefreshOutcome) => void = () => {};
    const asked = new Promise<RefreshOutcome>(resolve => {
      settle = resolve;
    });
    const { result } = renderHook(() => usePullToRefresh(() => asked));

    act(() => {
      result.current.onRefresh();
    });
    expect(result.current.refreshing).toBe(true);

    await act(async () => {
      settle({});
    });
    expect(result.current.refreshing).toBe(false);
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it.each([
    ['gets no answer', new NetworkRequestError('down'), 'refreshNoConnection'],
    ['the server fails', new Error('500'), 'refreshFailed'],
  ] as const)('says why one that %s failed', async (_, error, copy) => {
    await pulled(async () => ({ error }));
    expect(toastService.error).toHaveBeenLastCalledWith(t(`errors.${copy}`));

    const { refreshing } = await pulled(() => Promise.reject(error));
    expect(toastService.error).toHaveBeenCalledTimes(2);
    expect(toastService.error).toHaveBeenLastCalledWith(t(`errors.${copy}`));
    expect(refreshing).toBe(false);
  });

  it('says there is no connection when the device answers in its place', async () => {
    useStore.setState({ isOnline: false, apiReachable: false });

    await pulled(async () => ({}));

    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.refreshNoConnection'),
    );
  });

  it('says nothing of one cancelled, that asked for nothing, or that needs an account', async () => {
    await pulled(async () => ({ error: cancelled }));
    useStore.setState({ isOnline: false, apiReachable: false });
    await pulled(async () => null);
    seedDevice(aDeviceProfile());
    await pulled(async () => ({}));

    expect(toastService.error).not.toHaveBeenCalled();
  });
});
