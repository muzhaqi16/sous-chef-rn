import { requirePlatform } from '#platform/install';
import { storage } from '#store/deviceStorage';
import { DISPLAY_DEFAULTS, useDisplayStore } from '#store/displayStore';
import { DISPLAY_STORAGE_KEY } from '#store/persistedKeys';
import {
  DensityPreference,
  FontScalePreference,
  ThemePreference,
} from '#types/preferenceTypes';

/** The app is opened again: a new store, over the same file. */
const reopened = (): typeof useDisplayStore => {
  let store: typeof useDisplayStore | undefined;
  jest.isolateModules(() => {
    ({ useDisplayStore: store } =
      require('#store/displayStore') as typeof import('#store/displayStore'));
  });
  if (!store) throw new Error('the display store did not load');
  return store;
};

const pickEach = () => {
  const store = useDisplayStore.getState();
  store.setTheme(ThemePreference.DARK);
  store.setPrimaryColorOverride('#2563EB');
  store.setDensityPreference(DensityPreference.COMPACT);
  store.setFontScalePreference(FontScalePreference.XL);
  store.setHighContrast(true);
  store.setHapticFeedbackEnabled(false);
  store.setShowNavigationLabels(false);
  store.setNutritionBesideMeals(false);
};

const PICKED = {
  theme: ThemePreference.DARK,
  primaryColorOverride: '#2563EB',
  densityPreference: DensityPreference.COMPACT,
  fontScalePreference: FontScalePreference.XL,
  highContrast: true,
  hapticFeedbackEnabled: false,
  showNavigationLabels: false,
  nutritionBesideMeals: false,
};

beforeEach(() => {
  useDisplayStore.setState({
    ...DISPLAY_DEFAULTS,
    phoneAsksHighContrast: false,
  });
  useDisplayStore.persist.clearStorage();
});

it('starts from the defaults', () => {
  expect(reopened().getState()).toMatchObject(DISPLAY_DEFAULTS);
});

it('reads back each setting the person picked after the app opens again', () => {
  pickEach();

  expect(reopened().getState()).toMatchObject(PICKED);
});

it('saves to the backed-up file, never the encrypted store', () => {
  pickEach();

  const saved = requirePlatform('backedUpStore').getString(DISPLAY_STORAGE_KEY);
  expect(JSON.parse(saved ?? '{}')).toMatchObject({ state: PICKED });
  expect(storage.contains(DISPLAY_STORAGE_KEY)).toBe(false);
});

it('shows a picked theme before anything subscribed hears of it', () => {
  const themeAtApply: ThemePreference[] = [];
  const applyTheme = jest
    .spyOn(requirePlatform('appearance'), 'applyTheme')
    .mockImplementation(() => {
      themeAtApply.push(useDisplayStore.getState().theme);
    });

  useDisplayStore.getState().setTheme(ThemePreference.DARK);

  expect(applyTheme).toHaveBeenCalledWith(ThemePreference.DARK);
  expect(themeAtApply).toEqual([ThemePreference.SYSTEM]);
  applyTheme.mockRestore();
});

it('shows a picked colour with the other appearance settings', () => {
  useDisplayStore.getState().setDensityPreference(DensityPreference.SPACIOUS);
  const apply = jest.spyOn(requirePlatform('appearance'), 'apply');

  useDisplayStore.getState().setPrimaryColorOverride('#0d9488');

  expect(apply).toHaveBeenCalledWith({
    primaryColorOverride: '#0d9488',
    densityPreference: DensityPreference.SPACIOUS,
    fontScalePreference: DISPLAY_DEFAULTS.fontScalePreference,
    highContrast: false,
  });
  apply.mockRestore();
});

it('shows what the device kept as the app opens', () => {
  pickEach();
  const appearance = requirePlatform('appearance');
  const applyTheme = jest.spyOn(appearance, 'applyTheme');
  const apply = jest.spyOn(appearance, 'apply');

  reopened();

  expect(applyTheme).toHaveBeenLastCalledWith(ThemePreference.DARK);
  expect(apply).toHaveBeenLastCalledWith({
    primaryColorOverride: '#2563EB',
    densityPreference: DensityPreference.COMPACT,
    fontScalePreference: FontScalePreference.XL,
    highContrast: true,
  });
  applyTheme.mockRestore();
  apply.mockRestore();
});

describe('high contrast', () => {
  const store = () => useDisplayStore.getState();
  /** Whether the contrast last applied is high. */
  const shownHigh = (apply: jest.SpyInstance) =>
    (apply.mock.lastCall as [{ highContrast: boolean }] | undefined)?.[0]
      .highContrast;
  let apply: jest.SpyInstance;

  beforeEach(() => {
    apply = jest.spyOn(requirePlatform('appearance'), 'apply');
  });

  afterEach(() => {
    apply.mockRestore();
  });

  it('stays off while neither the switch nor the phone asks for it', () => {
    store().setHighContrast(false);

    expect(shownHigh(apply)).toBe(false);
  });

  it("turns on with the app's own switch", () => {
    store().setHighContrast(true);

    expect(shownHigh(apply)).toBe(true);
  });

  it('turns on while the phone asks for it, its own switch left off', () => {
    store().setPhoneAsksHighContrast(true);

    expect(shownHigh(apply)).toBe(true);
    expect(store().highContrast).toBe(false);
  });

  it('stays on while the phone asks, though the switch turns off', () => {
    store().setHighContrast(true);
    store().setPhoneAsksHighContrast(true);
    store().setHighContrast(false);

    expect(shownHigh(apply)).toBe(true);
  });

  it('turns off once the phone stops asking', () => {
    store().setPhoneAsksHighContrast(true);
    store().setPhoneAsksHighContrast(false);

    expect(shownHigh(apply)).toBe(false);
  });

  it('asks the phone again at each launch, never keeping its answer', () => {
    store().setPhoneAsksHighContrast(true);

    expect(reopened().getState().phoneAsksHighContrast).toBe(false);
  });
});
