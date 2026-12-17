import { changeLanguage, getResolvedLanguage, onLanguageChanged } from '#i18n';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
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
  await changeLanguage('en');
});

afterEach(async () => {
  stop?.();
  stop = undefined;
  if (realNavigator)
    Object.defineProperty(globalThis, 'navigator', realNavigator);
  await changeLanguage('en');
});

describe('at start', () => {
  it('speaks the language the phone sets for the app', () => {
    phoneSetTo('es-ES');

    stop = followDeviceLanguage();

    expect(getResolvedLanguage()).toBe('es');
  });

  it('speaks English where the phone names no language the app ships', async () => {
    await changeLanguage('it');
    phoneSetTo('de-DE');

    stop = followDeviceLanguage();

    expect(getResolvedLanguage()).toBe('en');
  });

  it('announces the starting language even when it is English', () => {
    phoneSetTo('en-US');
    const announced = jest.fn();
    const unsubscribe = onLanguageChanged(announced);

    stop = followDeviceLanguage();

    unsubscribe();
    expect(announced).toHaveBeenCalled();
  });
});

describe('on a return to the app', () => {
  it("takes the phone's new language", () => {
    phoneSetTo('en-US');
    stop = followDeviceLanguage();

    phoneSetTo('it-IT');
    returnFromSettings();

    expect(getResolvedLanguage()).toBe('it');
  });

  it('keeps a pick handed to the phone before the phone reports it', async () => {
    phoneSetTo('en-US');
    stop = followDeviceLanguage();
    await changeLanguage('es');

    returnFromSettings();

    expect(getResolvedLanguage()).toBe('es');
  });

  it("falls back to English for a phone language the app doesn't ship", () => {
    phoneSetTo('es-ES');
    stop = followDeviceLanguage();

    phoneSetTo('de-DE');
    returnFromSettings();

    expect(getResolvedLanguage()).toBe('en');
  });

  it('changes nothing while the app is away', () => {
    phoneSetTo('en-US');
    stop = followDeviceLanguage();

    phoneSetTo('it-IT');
    memoryLifecycle().moveTo('background');

    expect(getResolvedLanguage()).toBe('en');
  });
});
