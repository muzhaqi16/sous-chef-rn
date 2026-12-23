/**
 * The English copy as a TYPE, one namespace per file. English is the source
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

/** Each feature's copy, under the namespace named for its folder. */
interface FeatureNamespaces {
  auth: typeof authCopy;
  barcode: typeof barcodeCopy;
  catalog: typeof catalogCopy;
  devtools: typeof devtoolsCopy;
  home: typeof homeCopy;
  mealPlan: typeof mealPlanCopy;
  notifications: typeof notificationsCopy;
  onboarding: typeof onboardingCopy;
  pantry: typeof pantryCopy;
  profile: typeof profileCopy;
  receipts: typeof receiptsCopy;
  recipes: typeof recipesCopy;
  shoppingList: typeof shoppingListCopy;
  today: typeof todayCopy;
}

/** Every i18next namespace: the shared copy and one per feature. */
export type Namespaces = { common: typeof core } & FeatureNamespaces;

type Intersection<U> = (U extends unknown ? (of: U) => void : never) extends (
  of: infer I,
) => void
  ? I
  : never;

/** All the copy as one namespace, for a call that names none. */
export type TranslationResources = typeof core &
  Intersection<FeatureNamespaces[keyof FeatureNamespaces]>;

/** `Copy`'s keys, none of which another tree may declare. */
type Unclaimed<Copy> = {
  [K in keyof Copy]?: Copy[K] extends string ? never : Unclaimed<Copy[K]>;
};

/**
 * Core copy holds no key a feature declares: the feature's would be read in its
 * place there, and no one would see the two differ.
 */
export type SharedCopy = Record<
  SupportedLanguage,
  Unclaimed<Intersection<FeatureNamespaces[keyof FeatureNamespaces]>>
>;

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
 * A plural holds both `_one` and `_other`, at every depth. The app's Hermes
 * build has no `Intl.PluralRules`, so `completePluralCategories` fills nothing
 * there and i18next asks for one or other: a missing one renders the key.
 */
type PluralPairs<En> = {
  [K in keyof En as K extends `${infer Base}_${'one' | 'other'}`
    ? `${Base}_one` | `${Base}_other`
    : never]: string;
} & {
  [K in keyof En as En[K] extends string ? never : K]: PluralPairs<En[K]>;
};

/**
 * One file's copy in every language, each holding exactly English's keys:
 * `locales satisfies Translations<typeof locales>`. A plural takes English's
 * suffixes, `_one` and `_other` at least; `completePluralCategories` fills the
 * rest at init where the engine names them.
 */
export type Translations<L extends Record<SupportedLanguage, unknown>> = {
  [Lang in SupportedLanguage]: Translation<L['en'], L[Lang]> &
    PluralPairs<L['en']>;
};
