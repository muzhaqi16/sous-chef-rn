import { act } from '@testing-library/react-native';
import notifee from 'react-native-notify-kit';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { RegisterDeviceDocument } from '#operations/auth/device.generated';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { osNotificationPermission } from '#/test-utils/osNotificationPermission';
import { useTurnOnPush } from '../useTurnOnPush';

const t = translateIn('notifications');

type Write = Parameters<typeof useTurnOnPush>[0];
const write = jest.fn<ReturnType<Write>, Parameters<Write>>();

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(alertService, 'alert').mockImplementation(() => {});
  osNotificationPermission();
  write.mockResolvedValue(true);
});

afterEach(() => jest.restoreAllMocks());

/** Turns push on for a signed-in person; the device registers with `server`. */
async function turnOn(
  alongside?: Parameters<ReturnType<typeof useTurnOnPush>['turnOnPush']>[0],
) {
  const server = new EdgeServer();
  const { result } = renderHookOnDevice(() => useTurnOnPush(write), {
    seed: [anAccount({ id: 'user-1' })],
    link: server.link,
    realLinks: true,
  });
  let on = false;
  await act(async () => {
    on = await result.current.turnOnPush(alongside);
  });
  return { on, server };
}

describe('useTurnOnPush', () => {
  it('asks the OS, writes push with what goes beside it, then registers the device to deliver the token', async () => {
    const { on, server } = await turnOn({
      isExpirationNotificationsEnabled: true,
    });
    await server.receives(RegisterDeviceDocument);

    expect(on).toBe(true);
    expect(notifee.requestPermission).toHaveBeenCalledTimes(1);
    expect(write.mock.calls).toEqual([
      [{ isExpirationNotificationsEnabled: true, isPushEnabled: true }],
    ]);
    expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(1);
  });

  it('offers the system settings when the prompt is refused, writing nothing', async () => {
    osNotificationPermission({ promptAllows: false });

    const { on, server } = await turnOn({
      isExpirationNotificationsEnabled: true,
    });

    expect(on).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(server.requestsFor(RegisterDeviceDocument)).toEqual([]);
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

    const { on, server } = await turnOn();

    expect(on).toBe(false);
    expect(server.requestsFor(RegisterDeviceDocument)).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('notifications.updateFailed'),
    );
  });
});
