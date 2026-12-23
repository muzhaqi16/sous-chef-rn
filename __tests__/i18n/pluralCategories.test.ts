import { getI18n } from '#i18n/config';

/**
 * Every category a locale needs is filled from `_other` at load
 * (`completePluralCategories`, `src/i18n/config.ts`): without it a count in a
 * missing category falls through to `fallbackLng`
 * (`i18nextPluralFallback.library.test.ts`), so an Italian user reads English.
 */
describe('plural categories', () => {
  it('renders a count in a category only CLDR names in the locale itself', async () => {
    // `it` needs `many`; translators write only `_one`/`_other`.
    const i18n = getI18n();
    await i18n.changeLanguage('it');

    const needed = new Intl.PluralRules('it').resolvedOptions()
      .pluralCategories;
    expect(needed).toContain('many');

    // `completePluralCategories` filled it, so the Italian form is what renders.
    const italian = i18n.t('recipes.reviewCount', {
      ns: 'recipes',
      count: 1_000_000,
    });
    const english = i18n.t('recipes.reviewCount', {
      ns: 'recipes',
      count: 1_000_000,
      lng: 'en',
    });
    expect(italian).not.toBe(english);
  });
});

/**
 * The module must load on an engine without `Intl.PluralRules`.
 *
 * This is not hypothetical. `completePluralCategories` shipped with an
 * unguarded `new Intl.PluralRules(...)` and, because it runs at module load,
 * red-screened the app before React started:
 *
 *   [runtime not ready]: TypeError: undefined cannot be used as a constructor
 *     _loop
 *     completePluralCategories
 *
 * Every unit test passed — Node has full Intl — and typecheck and lint had
 * nothing to say. Only the simulator showed it. Hence this test: it removes
 * `Intl.PluralRules` and re-imports the module, which is the one thing Jest
 * can do that reproduces the device.
 */
describe('i18n config on an engine without Intl.PluralRules', () => {
  const original = Intl.PluralRules;

  afterEach(() => {
    Object.defineProperty(Intl, 'PluralRules', {
      value: original,
      configurable: true,
      writable: true,
    });
    jest.resetModules();
  });

  it('loads without throwing, and translates', () => {
    Reflect.deleteProperty(Intl, 'PluralRules');
    expect(Intl.PluralRules).toBeUndefined();

    jest.resetModules();
    // `require`, not dynamic `import()` — this Jest config runs without
    // --experimental-vm-modules, so `import()` rejects rather than loading.
    const config = require('#i18n/config') as typeof import('#i18n/config');

    // Reaching here at all is the assertion: the import must not throw.
    expect(typeof config.getI18n().t('labels.error')).toBe('string');
  });
});
