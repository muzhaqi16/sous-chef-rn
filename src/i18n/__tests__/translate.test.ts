import { isTranslationKey, t, translateIn } from '../index';
import { getI18n } from '../config';
import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';

describe('t()', () => {
  /**
   * `fallbackLng: 'en'` means a key only authored in English still renders
   * English in every language.
   */
  describe('fallbackLng', () => {
    const i18n = getI18n();
    const originalLanguage = i18n.language;
    const spanish = i18n.getResourceBundle('es', 'translation');

    afterEach(async () => {
      i18n.addResourceBundle('es', 'translation', spanish, true, true);
      await i18n.changeLanguage(originalLanguage);
    });

    it('falls back to English for a key missing in the active language', async () => {
      // Spanish copy holding one key, so the other is missing in `es`.
      i18n.removeResourceBundle('es', 'translation');
      i18n.addResourceBundle('es', 'translation', {
        success: { itemAdded: 'Artículo añadido' },
      });
      await i18n.changeLanguage('es');

      expect(t('success.itemAdded')).toBe('Artículo añadido');
      expect(t('errors.addItemFailed')).toBe('Failed to add item');
    });
  });

  it('resolves a dot-path key from the configured locale', () => {
    expect(t('errors.addItemFailed')).toBe('Failed to add item');
  });

  it('resolves nested keys', () => {
    expect(t('success.itemAdded')).toBe('Item added successfully');
  });
});

describe('translateIn', () => {
  const i18n = getI18n();
  const originalLanguage = i18n.language;

  afterEach(async () => {
    await i18n.changeLanguage(originalLanguage);
  });

  it("reads the feature's copy, and the shared copy by its plain key", () => {
    const pantry = translateIn('pantry');

    expect(pantry('pantryScreen.searchPlaceholder')).toBe(
      t('pantryScreen.searchPlaceholder'),
    );
    expect(pantry('labels.cancel')).toBe('Cancel');
  });

  it('follows the language of each call', async () => {
    const pantry = translateIn('pantry');
    await i18n.changeLanguage('es');

    expect(pantry('labels.cancel')).toBe('Cancelar');
  });

  it.each(STATIC_FEATURE_REGISTRY.filter(({ locales }) => locales))(
    'has the copy of $id loaded in every language',
    ({ id, locales }) => {
      for (const language of Object.keys(locales ?? {})) {
        expect(i18n.hasResourceBundle(language, id)).toBe(true);
      }
    },
  );
});

describe('isTranslationKey', () => {
  it("accepts a namespace's own key and a shared one, no other feature's", () => {
    expect(isTranslationKey('pantryScreen.searchPlaceholder', 'pantry')).toBe(
      true,
    );
    expect(isTranslationKey('labels.cancel', 'pantry')).toBe(true);
    expect(isTranslationKey('today.mealsTitle', 'pantry')).toBe(false);
  });

  it('accepts a key the loaded copy declares', () => {
    expect(isTranslationKey('errors.addItemFailed')).toBe(true);
  });

  it('accepts a plural key named without its suffix', () => {
    expect(isTranslationKey('labels.itemCount')).toBe(true);
  });

  // A key composed from server data that the copy does not cover.
  it('rejects a key the copy does not declare', () => {
    expect(isTranslationKey('errors.field.notAField')).toBe(false);
  });
});
