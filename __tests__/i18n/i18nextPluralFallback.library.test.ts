import i18next from 'i18next';

describe('i18next on a count in a category the locale lacks', () => {
  it("falls through to fallbackLng, not the locale's own _other", () => {
    // The library behaviour `completePluralCategories` exists for, on a bare
    // instance. A failure here means i18next now falls back within the locale,
    // so the completion step can go. A real key, so `t` type-checks.
    const itemCount = (one: string, other: string) => ({
      common: { labels: { itemCount_one: one, itemCount_other: other } },
    });
    const bare = i18next.createInstance();
    void bare.init({
      lng: 'it',
      fallbackLng: 'en',
      defaultNS: 'common',
      initAsync: false,
      resources: {
        it: itemCount('articolo', 'articoli'),
        en: itemCount('item', 'items'),
      },
    });

    expect(bare.t('labels.itemCount', { count: 1_000_000 })).toBe('items');
  });
});
