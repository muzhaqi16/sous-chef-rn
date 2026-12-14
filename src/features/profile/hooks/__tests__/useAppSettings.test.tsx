import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { useAppSettings } from '../useAppSettings';

describe('useAppSettings', () => {
  it("reads the server's defaults before the device holds the account", () => {
    const { result } = renderHookOnDevice(() => useAppSettings());

    expect(result.current.hasLoadedSettings).toBe(false);
    expect(result.current.settings.preferredUnitSystem).toBe('SYSTEM');
  });

  it('resets the unit system to Device default, shown at once and sent', async () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(() => useAppSettings(), {
      seed: [anAccount({ id: 'user-1', readsIn: 'IMPERIAL' })],
      link: server.link,
    });
    expect(result.current.settings.preferredUnitSystem).toBe('IMPERIAL');

    act(() => {
      void result.current.resetToDefaults();
    });
    await server.receives(UpdateUserPreferencesDocument);

    expect(result.current.settings.preferredUnitSystem).toBe('SYSTEM');
    expect(server.requestsFor(UpdateUserPreferencesDocument)).toMatchObject([
      { input: { regional: { preferredUnitSystem: 'SYSTEM' } } },
    ]);
  });
});
