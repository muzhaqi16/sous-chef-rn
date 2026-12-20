import { act, waitFor } from '@testing-library/react-native';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { anAccount } from '#/test-utils/builders/account';
import { deviceStore } from '#/test-utils/builders/deviceClient';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { useReplicaState } from '../useReplicaState';

const alert = jest.mocked(alertService.alert);

/** Presses reset on a device of `seed` whose store did not open. */
function reset(seed: readonly Seed[]) {
  const { result } = renderHookOnDevice(useReplicaState, {
    seed,
    storeOpens: false,
  });
  expect(result.current.unavailable).toBe(true);
  act(() => {
    result.current.reset();
  });
  return result;
}

beforeEach(() => jest.clearAllMocks());

describe('clearing a store that did not open', () => {
  it('goes at once where the server has the rows', () => {
    const result = reset([anAccount({ id: 'user-1' })]);

    expect(result.current.unavailable).toBe(false);
    expect(deviceStore().removed).toBe(1);
    expect(alert).not.toHaveBeenCalled();
  });

  it('asks first without an account, saying the data can’t be recovered', async () => {
    const result = reset([aDeviceProfile()]);

    expect(deviceStore().removed).toBe(0);
    expect(alert).toHaveBeenCalledWith(
      t('withoutAccount.deleteTitle'),
      t('withoutAccount.deleteBody'),
      expect.any(Array),
    );

    const [, , buttons = []] = alert.mock.calls[0]!;
    act(() => {
      buttons.find(({ style }) => style === 'destructive')?.onPress?.();
    });
    await waitFor(() => expect(result.current.unavailable).toBe(false));
  });
});
