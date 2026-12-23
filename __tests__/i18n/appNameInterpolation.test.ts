import { isTranslationKey, translateIn, type CopyNamespace } from '#i18n';
import { getI18n } from '#i18n/config';
import { appConfig } from '#config/appConfig';
import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';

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
 * read from every namespace the app loads, the shared one and each feature's.
 */
describe('appName interpolation', () => {
  it('resolves {{appName}} to the configured display name', () => {
    const i18n = getI18n();
    const withVariable = [
      'common' as const,
      ...STATIC_FEATURE_REGISTRY.map(({ id }) => id as CopyNamespace),
    ].flatMap((ns: CopyNamespace) =>
      flatten(i18n.getResourceBundle('en', ns) ?? {})
        .filter(([, v]) => v.includes('{{appName}}'))
        .map(([key]) => ({ ns, key })),
    );
    // Guard against the scan going vacuous if the copy is reworded.
    expect(withVariable.length).toBeGreaterThan(0);

    for (const { ns, key } of withVariable) {
      expect(isTranslationKey(key, ns)).toBe(true);
      if (!isTranslationKey(key, ns)) continue;
      const rendered = translateIn(ns)(key);
      expect(rendered).toContain(appConfig.identity.displayName);
      expect(rendered).not.toContain('{{appName}}');
    }
  });
});
