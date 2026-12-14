import { getI18n } from '#i18n/config';
import { isTranslationKey } from '#i18n';
import { appConfig } from '#config/appConfig';
import { mergedLocale } from '#/test-utils/mergedLocales';

/** Every leaf string in a locale tree, with its dotted key. */
const flatten = (obj: unknown, prefix = ''): Array<[string, string]> => {
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.push([key, v]);
    else if (v && typeof v === 'object') out.push(...flatten(v, key));
  }
  return out;
};

/**
 * The product name reaches copy through `{{appName}}`, fed by
 * `interpolation.defaultVariables` from `appConfig.identity.displayName`;
 * unsupplied, users read a raw `{{appName}}` on the login screen. The keys are
 * read from the whole tree the app loads, core plus every feature's.
 */
describe('appName interpolation', () => {
  it('resolves {{appName}} to the configured display name', () => {
    const withVariable = flatten(mergedLocale('en')).filter(([, v]) =>
      v.includes('{{appName}}'),
    );
    // Guard against the scan going vacuous if the copy is reworded.
    expect(withVariable.length).toBeGreaterThan(0);

    for (const [key] of withVariable) {
      expect(isTranslationKey(key)).toBe(true);
      if (!isTranslationKey(key)) continue;
      const rendered = getI18n().t(key);
      expect(rendered).toContain(appConfig.identity.displayName);
      expect(rendered).not.toContain('{{appName}}');
    }
  });
});
