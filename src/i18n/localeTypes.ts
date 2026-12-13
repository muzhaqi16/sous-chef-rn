/**
 * The English copy as a TYPE: core plus every feature's namespaces, merged the
 * way `mergeFeatureLocales` merges them at runtime. English is the source
 * locale; `Translations` holds each other file to its key set.
 */
import type { SupportedLanguage } from './config';
import type core from './locales/en.json';
import type authCopy from '#features/auth/locales/en.json';
import type barcodeCopy from '#features/barcode/locales/en.json';
import type catalogCopy from '#features/catalog/locales/en.json';
import type devtoolsCopy from '#features/devtools/locales/en.json';
import type homeCopy from '#features/home/locales/en.json';
import type mealPlanCopy from '#features/mealPlan/locales/en.json';
import type notificationsCopy from '#features/notifications/locales/en.json';
import type onboardingCopy from '#features/onboarding/locales/en.json';
import type pantryCopy from '#features/pantry/locales/en.json';
import type profileCopy from '#features/profile/locales/en.json';
import type receiptsCopy from '#features/receipts/locales/en.json';
import type recipesCopy from '#features/recipes/locales/en.json';
import type shoppingListCopy from '#features/shoppingList/locales/en.json';
import type todayCopy from '#features/today/locales/en.json';

export type TranslationResources = typeof core &
  typeof authCopy &
  typeof barcodeCopy &
  typeof catalogCopy &
  typeof devtoolsCopy &
  typeof homeCopy &
  typeof mealPlanCopy &
  typeof notificationsCopy &
  typeof onboardingCopy &
  typeof pantryCopy &
  typeof profileCopy &
  typeof receiptsCopy &
  typeof recipesCopy &
  typeof shoppingListCopy &
  typeof todayCopy;

/**
 * `L` with exactly the keys `En` has, at every depth: a key English lacks is
 * typed `never`, and one the file lacks is a required property it is missing.
 */
type Translation<En, L> = {
  [K in keyof En | keyof L]: K extends keyof En
    ? K extends keyof L
      ? En[K] extends string
        ? string
        : Translation<En[K], L[K]>
      : never
    : never;
};

/**
 * One file's copy in every language, each holding exactly English's keys:
 * `locales satisfies Translations<typeof locales>`. A plural takes English's
 * suffixes; `completePluralCategories` fills the rest at init.
 */
export type Translations<L extends Record<SupportedLanguage, unknown>> = {
  [Lang in SupportedLanguage]: Translation<L['en'], L[Lang]>;
};
