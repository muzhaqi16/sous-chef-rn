import { AccessibilityInfo, Alert } from 'react-native';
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

describe('the screen reader', () => {
  const screenReader = (): PlatformServices['screenReader'] => {
    launch();
    return (registry[INSTALLED] as PlatformServices).screenReader;
  };
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));
  const reportChange = (on: boolean) => {
    for (const [event, handler] of jest.mocked(
      AccessibilityInfo.addEventListener,
    ).mock.calls) {
      if (event === 'screenReaderChanged') handler(on);
    }
  };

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
