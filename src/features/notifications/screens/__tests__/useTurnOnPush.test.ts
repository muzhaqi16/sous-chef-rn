import { act, renderHook } from '@testing-library/react-native';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { registerDeviceInBackground } from '#services/device/deviceRegistration';
import { PermissionService } from '#services/permissions/PermissionService';
import { useTurnOnPush } from '../useTurnOnPush';

// Registration carries the device's push token, read from the OS.
jest.mock('#services/device/deviceRegistration');

type Write = Parameters<typeof useTurnOnPush>[0];
const write = jest.fn<ReturnType<Write>, Parameters<Write>>();

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(alertService, 'alert').mockImplementation(() => {});
  jest.spyOn(PermissionService, 'check').mockResolvedValue('denied');
  jest.spyOn(PermissionService, 'request').mockResolvedValue('granted');
  write.mockResolvedValue(true);
});

afterEach(() => jest.restoreAllMocks());

async function turnOn(
  alongside?: Parameters<ReturnType<typeof useTurnOnPush>['turnOnPush']>[0],
) {
  const { result } = renderHook(() => useTurnOnPush(write));
  let on = false;
  await act(async () => {
    on = await result.current.turnOnPush(alongside);
  });
  return on;
}

describe('useTurnOnPush', () => {
  it('asks the OS, writes push with what goes beside it, then delivers the token', async () => {
    const on = await turnOn({ isExpirationNotificationsEnabled: true });

    expect(on).toBe(true);
    expect(PermissionService.request).toHaveBeenCalledWith('notifications');
    expect(write.mock.calls).toEqual([
      [{ isExpirationNotificationsEnabled: true, isPushEnabled: true }],
    ]);
    expect(registerDeviceInBackground).toHaveBeenCalled();
  });

  it('offers the system settings when the prompt is refused, writing nothing', async () => {
    jest.mocked(PermissionService.request).mockResolvedValue('denied');

    const on = await turnOn({ isExpirationNotificationsEnabled: true });

    expect(on).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(registerDeviceInBackground).not.toHaveBeenCalled();
    expect(alertService.alert).toHaveBeenCalledWith(
      t('notifications.permissionRequiredTitle'),
      t('notifications.permissionRequiredMessage'),
      expect.arrayContaining([
        expect.objectContaining({ text: t('labels.openSettings') }),
      ]),
    );
  });

  it('says so when the write is refused, and registers nothing', async () => {
    write.mockResolvedValue(false);

    const on = await turnOn();

    expect(on).toBe(false);
    expect(registerDeviceInBackground).not.toHaveBeenCalled();
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('notifications.updateFailed'),
    );
  });
});
