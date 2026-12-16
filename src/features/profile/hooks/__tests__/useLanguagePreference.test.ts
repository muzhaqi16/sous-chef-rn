import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { changeLanguage, getResolvedLanguage } from '#i18n';
import { requirePlatform } from '#platform/install';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { useLanguagePreference } from '../useLanguagePreference';

afterEach(async () => {
  jest.restoreAllMocks();
  await act(() => changeLanguage('en'));
});

describe('useLanguagePreference', () => {
  // The session records it on the account (`useRecordAppLanguage`).
  it('switches the app to the language picked, at once, sending nothing itself', async () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(() => useLanguagePreference(), {
      link: server.link,
    });

    await act(async () => result.current.selectLanguage('es'));

    expect(result.current.language).toBe('es');
    expect(getResolvedLanguage()).toBe('es');
    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([]);
  });

  it("sets the phone's per-app language where the app can (Android)", async () => {
    const set = jest.spyOn(requirePlatform('appLanguage'), 'set');
    const { result } = renderHookOnDevice(() => useLanguagePreference());

    await act(async () => result.current.selectLanguage('es'));

    expect(result.current.picksInApp).toBe(true);
    expect(set).toHaveBeenCalledWith('es');
  });

  it("opens the app's page in the phone's settings where only they set it (iOS)", () => {
    const appLanguage = requirePlatform('appLanguage');
    jest.replaceProperty(appLanguage, 'setsInApp', false);
    const openSettings = jest.spyOn(appLanguage, 'openSettings');
    const { result } = renderHookOnDevice(() => useLanguagePreference());

    result.current.openPhoneSettings();

    expect(result.current.picksInApp).toBe(false);
    expect(openSettings).toHaveBeenCalled();
  });
});
