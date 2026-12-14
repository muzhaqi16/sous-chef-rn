import type { StaticFeatureManifest } from './staticTypes';
import { pantryStaticFeature } from './pantry/manifest.static';
import { shoppingListStaticFeature } from './shoppingList/manifest.static';
import { recipesStaticFeature } from './recipes/manifest.static';
import { mealPlanStaticFeature } from './mealPlan/manifest.static';
import { catalogStaticFeature } from './catalog/manifest.static';
import { profileStaticFeature } from './profile/manifest.static';
import { homeStaticFeature } from './home/manifest.static';
import { notificationsStaticFeature } from './notifications/manifest.static';
import { barcodeStaticFeature } from './barcode/manifest.static';
import { authStaticFeature } from './auth/manifest.static';
import { onboardingStaticFeature } from './onboarding/manifest.static';
import { devtoolsStaticFeature } from './devtools/manifest.static';
import { receiptsStaticFeature } from './receipts/manifest.static';
import { todayStaticFeature } from './today/manifest.static';

/**
 * Every feature, as the APP SHELL sees it — i18n init, the cache, the offline
 * queue. Separate from `FEATURE_REGISTRY` because those run on the launch path
 * and the screen-bearing registry pulls the component graph in with it.
 */
const STATIC_FEATURES = [
  pantryStaticFeature,
  shoppingListStaticFeature,
  recipesStaticFeature,
  mealPlanStaticFeature,
  catalogStaticFeature,
  profileStaticFeature,
  homeStaticFeature,
  notificationsStaticFeature,
  barcodeStaticFeature,
  authStaticFeature,
  onboardingStaticFeature,
  devtoolsStaticFeature,
  receiptsStaticFeature,
  todayStaticFeature,
] satisfies readonly [StaticFeatureManifest, ...StaticFeatureManifest[]];

/** The push category a manifest answers; every category once its type is widened. */
type PushCategoryOf<F> = 'pushRoute' extends keyof F
  ? NonNullable<F['pushRoute' & keyof F]> extends { category: infer C }
    ? C
    : never
  : never;

/** Categories two features answer: a tap would land on whichever is listed first. */
type RepeatedCategories<
  T extends readonly unknown[],
  Seen = never,
> = T extends readonly [infer F, ...infer Rest]
  ?
      | (PushCategoryOf<F> & Seen)
      | RepeatedCategories<Rest, Seen | PushCategoryOf<F>>
  : never;

/** `T` while each push category has one feature; else names the repeated ones. */
type UniqueCategories<T extends readonly unknown[]> = [
  RepeatedCategories<T>,
] extends [never]
  ? T
  : { readonly 'a push category two features answer': RepeatedCategories<T> };

export const STATIC_FEATURE_REGISTRY: StaticFeatureManifest[] = [
  ...(STATIC_FEATURES satisfies UniqueCategories<typeof STATIC_FEATURES>),
];
