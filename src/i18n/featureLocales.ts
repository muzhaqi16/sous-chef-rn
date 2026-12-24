import type { SupportedLanguage } from './config';
import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';

type LocaleTree = Record<string, unknown>;

/**
 * Feature-owned copy, keyed by feature id. Read from the STATIC registry, which
 * carries no screen — the screen-bearing `FEATURE_REGISTRY` would pull the whole
 * component graph into the launch path, and `i18n/config` is imported near the
 * top of `index.js`.
 */
export const FEATURE_LOCALES: Record<
  string,
  Record<SupportedLanguage, LocaleTree>
> = {};
for (const { id, locales } of STATIC_FEATURE_REGISTRY) {
  if (locales) FEATURE_LOCALES[id] = locales;
}
