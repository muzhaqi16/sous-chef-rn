import { changeLanguage, getResolvedLanguage } from '#i18n';
import { requirePlatform } from '#platform/install';
import { useStore } from '#store';
import { zustandStorage } from '#store/deviceStorage';
import { STORAGE_KEY } from '#store/persistedKeys';

/** The root store's version in the 4.x releases, which kept the pick in it. */
const KEPT_THE_PICK = 16;

/** A blob from the release that kept the person's language pick in the store. */
async function storedBefore(state: Record<string, unknown>) {
  await zustandStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ version: KEPT_THE_PICK, state }),
  );
}

beforeEach(async () => {
  useStore.setState(useStore.getInitialState(), true);
  await changeLanguage('en');
});

afterEach(async () => {
  jest.restoreAllMocks();
  await changeLanguage('en');
});

it("hands an earlier pick to Android's per-app language, and speaks it", async () => {
  const set = jest.spyOn(requirePlatform('appLanguage'), 'set');
  await storedBefore({ language: 'sq', selectedHomeId: 'home-1' });

  await useStore.persist.rehydrate();

  expect(set).toHaveBeenCalledWith('sq');
  expect(getResolvedLanguage()).toBe('sq');
  // The rest of the earlier blob is discarded: the upgrade starts fresh.
  expect(useStore.getState().selectedHomeId).toBeNull();
});

it("leaves iOS on the phone's language", async () => {
  const appLanguage = requirePlatform('appLanguage');
  jest.replaceProperty(appLanguage, 'setsInApp', false);
  const set = jest.spyOn(appLanguage, 'set');
  await storedBefore({ language: 'sq' });

  await useStore.persist.rehydrate();

  expect(set).not.toHaveBeenCalled();
  expect(getResolvedLanguage()).toBe('en');
});

it('hands nothing over where no pick was made', async () => {
  const set = jest.spyOn(requirePlatform('appLanguage'), 'set');
  await storedBefore({ selectedHomeId: 'home-1' });

  await useStore.persist.rehydrate();

  expect(set).not.toHaveBeenCalled();
});
