/**
 * The single entry point for translation: `useTranslation(ns)` inside a
 * component or hook, `translateIn(ns)` or the shared copy's `t` elsewhere.
 * Everything is DEFINED here rather than re-exported — `no-barrel-files` bans
 * the re-export form.
 */
import { useSyncExternalStore } from 'react';
import { useTranslation as useI18nextTranslation } from 'react-i18next';
import type { ParseKeys, TOptions, TypeOptions } from 'i18next';
import { deviceLanguage } from '#utils/deviceLocale';
import { getI18n, SUPPORTED_LANGUAGES, type SupportedLanguage } from './config';

// ---------------------------------------------------------------------------
// Translating
// ---------------------------------------------------------------------------

/** A file of copy: a feature's folder name, or `common` for the shared one. */
export type CopyNamespace = keyof TypeOptions['resources'];

type DefaultNamespace = TypeOptions['defaultNS'];

/**
 * A key `Ns` or the shared copy declares in English; a plural key is named
 * without its suffix.
 */
export type TranslationKey<Ns extends CopyNamespace = DefaultNamespace> =
  ParseKeys<Ns>;

/** The keys under `prefix.`, relative to it: `KeyUnder<'itemValidation'>`. */
export type KeyUnder<
  Prefix extends string,
  Ns extends CopyNamespace = DefaultNamespace,
> = TranslationKey<Ns> extends infer Key
  ? Key extends `${Prefix}.${infer Rest}`
    ? Rest
    : never
  : never;

/**
 * A key composed at runtime from data the types cannot see (a server `field`,
 * a refusal code), checked against the loaded copy before it is translated.
 */
export function isTranslationKey<Ns extends CopyNamespace = DefaultNamespace>(
  key: string,
  ns?: Ns,
): key is TranslationKey<Ns> {
  const i18n = getI18n();
  // A plural key is declared only with its suffixes, so it exists for a count.
  return i18n.exists(key, { ns }) || i18n.exists(key, { ns, count: 2 });
}

/**
 * A translate function. It takes no fallback copy: a fallback renders English
 * in every locale and hides the missing key (`sous-chef/no-t-default-value`).
 */
export interface TranslateFn<Ns extends CopyNamespace = DefaultNamespace> {
  (key: TranslationKey<Ns>, options?: TOptions): string;
}

/**
 * Module-scope translation of the shared copy, for code that cannot run a hook. Does NOT subscribe
 * to language changes — in a component or hook use `useTranslation()`, which
 * `sous-chef/no-module-level-t` enforces for `.tsx`. Delegates straight to
 * i18next, so key echo and interpolation are native.
 */
export function t(key: TranslationKey, options?: TOptions): string {
  return getI18n().t(key, options);
}

/**
 * The module-scope `t` of one feature's copy: `const t = translateIn('pantry')`.
 * It follows the language of each call, and like `t` subscribes to nothing.
 */
export function translateIn<Ns extends CopyNamespace>(ns: Ns): TranslateFn<Ns>;
// i18next's key types resolve for the union of namespaces, not a generic one.
export function translateIn(ns: CopyNamespace): TranslateFn<CopyNamespace> {
  return (key, options) => getI18n().getFixedT(null, ns)(key, options);
}

/**
 * Translation for components and hooks; subscribes to language changes, which
 * the module-scope `t` does not. A thin pass-through to react-i18next that
 * exists only to give translation one import path — the returned `t` keeps
 * react-i18next's identity across renders. `ns` is the caller's own feature.
 */
export function useTranslation<Ns extends CopyNamespace = DefaultNamespace>(
  ns?: Ns,
): { t: TranslateFn<Ns> };
export function useTranslation(ns?: CopyNamespace): {
  t: TranslateFn<CopyNamespace>;
} {
  return useI18nextTranslation(ns);
}

// ---------------------------------------------------------------------------
// The current language
// ---------------------------------------------------------------------------

/**
 * The language i18next actually resolved, stripped of any region suffix, with
 * `en` as the floor. Defined here so nothing outside `src/i18n` reaches the
 * instance for it — the tag drives date-fns locales and Android channel copy,
 * and both want the same normalization.
 */
export function getResolvedLanguage(): string {
  const i18n = getI18n();
  // `init` runs synchronously with inline resources, so `language` is set by
  // the time `getI18n()` is reachable.
  return (i18n.resolvedLanguage ?? i18n.language).split('-')[0] ?? 'en';
}

/** The language of a user who never picked one: the device's, else English. */
export function deviceAppLanguage(): SupportedLanguage {
  return deviceLanguage(
    SUPPORTED_LANGUAGES.map(option => option.value),
    'en',
  );
}

/**
 * Switch languages. The store owns WHEN this happens; the instance stays behind
 * this entry point so the switch cannot drift from how the language is read.
 */
export async function changeLanguage(language: string): Promise<void> {
  await getI18n().changeLanguage(language);
}

/**
 * Run `listener` after every language change; returns the unsubscribe. Anything
 * cached per language — an Android channel name, a memoized formatter — renews
 * itself here rather than waiting to be rebuilt by chance.
 */
export function onLanguageChanged(listener: () => void): () => void {
  const i18n = getI18n();
  i18n.on('languageChanged', listener);
  return () => i18n.off('languageChanged', listener);
}

/** `getResolvedLanguage()` in a component or hook, re-rendering on a change. */
export function useResolvedLanguage(): string {
  return useSyncExternalStore(onLanguageChanged, getResolvedLanguage);
}
