import { changeLanguage, getResolvedLanguage, onLanguageChanged } from '#i18n';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { drainTimers } from '#/test-utils/drainTimers';
import { followDeviceLanguage } from '../followDeviceLanguage';

const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

/** The language the phone sets for the app, else its own, as the app reads it. */
function phoneSetTo(language: string) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language },
  });
}

/** The user leaves for Settings and comes back. */
function returnFromSettings() {
  memoryLifecycle().moveTo('background');
  memoryLifecycle().moveTo('active');
}

let stop: (() => void) | undefined;

beforeEach(async () => {
  jest.useFakeTimers();
  await changeLanguage('en');
});

afterEach(async () => {
  stop?.();
  stop = undefined;
  jest.useRealTimers();
  if (realNavigator)
    Object.defineProperty(globalThis, 'navigator', realNavigator);
  await changeLanguage('en');
});

describe('at start', () => {
  it('speaks the language the phone sets for the app', async () => {
    phoneSetTo('es-ES');

    stop = followDeviceLanguage();

    await drainTimers();
    expect(getResolvedLanguage()).toBe('es');
  });

  it('speaks English where the phone names no language the app ships', async () => {
    await changeLanguage('it');
    phoneSetTo('de-DE');

    stop = followDeviceLanguage();

    await drainTimers();
    expect(getResolvedLanguage()).toBe('en');
  });

  it('announces the starting language even when it is English', async () => {
    phoneSetTo('en-US');
    const announced = jest.fn();
    const unsubscribe = onLanguageChanged(announced);

    stop = followDeviceLanguage();

    await drainTimers();
    unsubscribe();
    expect(announced).toHaveBeenCalled();
  });
});

describe('on a return to the app', () => {
  it("takes the phone's new language", async () => {
    phoneSetTo('en-US');
    stop = followDeviceLanguage();

    phoneSetTo('it-IT');
    returnFromSettings();

    await drainTimers();
    expect(getResolvedLanguage()).toBe('it');
  });

  it('keeps a pick handed to the phone before the phone reports it', async () => {
    phoneSetTo('en-US');
    stop = followDeviceLanguage();
    await changeLanguage('es');

    returnFromSettings();

    await drainTimers();
    expect(getResolvedLanguage()).toBe('es');
  });

  it("falls back to English for a phone language the app doesn't ship", async () => {
    phoneSetTo('es-ES');
    stop = followDeviceLanguage();

    phoneSetTo('de-DE');
    returnFromSettings();

    await drainTimers();
    expect(getResolvedLanguage()).toBe('en');
  });

  it('changes nothing while the app is away', async () => {
    phoneSetTo('en-US');
    stop = followDeviceLanguage();

    phoneSetTo('it-IT');
    memoryLifecycle().moveTo('background');

    await drainTimers();
    expect(getResolvedLanguage()).toBe('en');
  });
});
