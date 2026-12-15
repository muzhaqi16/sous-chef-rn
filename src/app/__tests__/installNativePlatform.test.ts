import {
  AccessibilityInfo,
  Alert,
  Linking,
  NativeModules,
  Platform,
} from 'react-native';
import type { PlatformServices } from '#platform/ports';

jest.unmock('#services/alertService');

const INSTALLED = Symbol.for('sous-chef.platform');
const registry = globalThis as { [INSTALLED]?: unknown };
const setupInstall = registry[INSTALLED];

afterEach(() => {
  registry[INSTALLED] = setupInstall;
});

/** A fresh launch: the composition root runs with nothing installed yet. */
const launch = (): typeof import('#services/alertService') => {
  delete registry[INSTALLED];
  let alerts!: typeof import('#services/alertService');
  jest.isolateModules(() => {
    require('../installNativePlatform');
    alerts = require('#services/alertService');
  });
  return alerts;
};

describe('installNativePlatform', () => {
  it('installs the platform', () => {
    launch();

    expect(registry[INSTALLED]).toEqual(
      expect.objectContaining({
        keyValueStore: expect.any(Object),
        backedUpStore: expect.any(Object),
        secureStore: expect.any(Object),
        appearance: expect.any(Object),
      }),
    );
  });

  it('shows an alert raised before the dialog host mounts as the OS alert', () => {
    const osAlert = jest.spyOn(Alert, 'alert').mockImplementation();
    const onPress = jest.fn();
    const { alertService } = launch();

    alertService.alert('Sync failed', 'Try again later', [
      { text: 'Retry', style: 'default', onPress },
    ]);

    expect(osAlert).toHaveBeenCalledWith('Sync failed', 'Try again later', [
      { text: 'Retry', style: 'default', onPress },
    ]);
    osAlert.mockRestore();
  });
});

const installed = (): PlatformServices => {
  launch();
  return registry[INSTALLED] as PlatformServices;
};
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
/** The OS reports an accessibility setting changed. */
const report = (changed: string, on: boolean) => {
  for (const [event, handler] of jest.mocked(AccessibilityInfo.addEventListener)
    .mock.calls) {
    if (event === changed) handler(on);
  }
};

describe('the screen reader', () => {
  const screenReader = () => installed().screenReader;
  const reportChange = (on: boolean) => report('screenReaderChanged', on);

  beforeEach(() => {
    jest.mocked(AccessibilityInfo.addEventListener).mockClear();
  });

  it('reports whether a reader is on, then each change', async () => {
    jest
      .mocked(AccessibilityInfo.isScreenReaderEnabled)
      .mockResolvedValueOnce(true);
    const listener = jest.fn();
    screenReader().subscribe(listener);
    await settle();
    expect(listener).toHaveBeenLastCalledWith(true);

    reportChange(false);
    expect(listener).toHaveBeenLastCalledWith(false);
  });

  it('keeps a change that lands before the first read answers', async () => {
    jest
      .mocked(AccessibilityInfo.isScreenReaderEnabled)
      .mockResolvedValueOnce(false);
    const listener = jest.fn();
    screenReader().subscribe(listener);

    reportChange(true);
    await settle();

    expect(listener).toHaveBeenLastCalledWith(true);
  });

  it("holds UI for the person's accessibility timeout when it is longer", async () => {
    jest
      .mocked(AccessibilityInfo.getRecommendedTimeoutMillis)
      .mockResolvedValueOnce(30_000);
    const listener = jest.fn();
    screenReader().recommendedTimeout(5_000, listener);
    await settle();

    expect(listener).toHaveBeenCalledWith(30_000);
  });

  it('reports nothing once cancelled', async () => {
    const listener = jest.fn();
    const cancel = screenReader().recommendedTimeout(5_000, listener);
    cancel();
    await settle();

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("the phone's contrast", () => {
  beforeEach(() => {
    jest.mocked(AccessibilityInfo.addEventListener).mockClear();
  });

  it("follows Android's high-contrast text", async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest
      .mocked(AccessibilityInfo.isHighTextContrastEnabled)
      .mockResolvedValueOnce(true);
    const listener = jest.fn();
    installed().appearance.subscribeHighContrast(listener);
    await settle();
    expect(listener).toHaveBeenLastCalledWith(true);

    report('highTextContrastChanged', false);
    expect(listener).toHaveBeenLastCalledWith(false);
  });

  it("follows iOS's Increase Contrast", async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    jest
      .mocked(AccessibilityInfo.isDarkerSystemColorsEnabled)
      .mockResolvedValueOnce(true);
    const listener = jest.fn();
    installed().appearance.subscribeHighContrast(listener);
    await settle();
    expect(listener).toHaveBeenLastCalledWith(true);

    report('darkerSystemColorsChanged', false);
    expect(listener).toHaveBeenLastCalledWith(false);
  });

  it('hears nothing once unsubscribed', async () => {
    jest
      .mocked(AccessibilityInfo.isDarkerSystemColorsEnabled)
      .mockResolvedValueOnce(true);
    const listener = jest.fn();
    const stop = installed().appearance.subscribeHighContrast(listener);
    stop();
    await settle();

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("the app's language", () => {
  const nativeModules = NativeModules as Record<string, unknown>;

  afterEach(() => {
    delete nativeModules.AppLanguageModule;
  });

  it("sets Android's per-app language through the app's module", () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const setLanguage = jest.fn();
    nativeModules.AppLanguageModule = { setLanguage };
    const { appLanguage } = installed();

    appLanguage.set('es');

    expect(appLanguage.setsInApp).toBe(true);
    expect(setLanguage).toHaveBeenCalledWith('es');
  });

  it("leaves iOS's to the app's page in Settings, and opens it", async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { appLanguage } = installed();

    appLanguage.openSettings();
    await settle();

    expect(appLanguage.setsInApp).toBe(false);
    expect(openURL).toHaveBeenCalledWith('app-settings:');
  });
});
