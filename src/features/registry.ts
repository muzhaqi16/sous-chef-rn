import type { FeatureManifest, TabAppearance, TabbedFeature } from './types';
import { pantryFeature } from './pantry/manifest';
import { shoppingListFeature } from './shoppingList/manifest';
import { recipesFeature } from './recipes/manifest';
import { mealPlanFeature } from './mealPlan/manifest';
import { barcodeFeature } from './barcode/manifest';
import { notificationsFeature } from './notifications/manifest';
import { profileFeature } from './profile/manifest';
import { homeFeature } from './home/manifest';
import { catalogFeature } from './catalog/manifest';
import { authFeature } from './auth/manifest';
import { onboardingFeature } from './onboarding/manifest';
import { devtoolsFeature } from './devtools/manifest';
import { receiptsFeature } from './receipts/manifest';
import { todayFeature } from './today/manifest';

/** Every feature. */
const FEATURE_REGISTRY: FeatureManifest[] = [
  pantryFeature,
  shoppingListFeature,
  recipesFeature,
  mealPlanFeature,
  barcodeFeature,
  notificationsFeature,
  profileFeature,
  homeFeature,
  catalogFeature,
  authFeature,
  onboardingFeature,
  devtoolsFeature,
  receiptsFeature,
  todayFeature,
];

/** Features that have a tab in the bottom tab navigator, sorted by order. */
export const TAB_FEATURES: TabbedFeature[] = FEATURE_REGISTRY.filter(
  (f): f is TabbedFeature => !!f.tab,
).sort((a, b) => a.tab.order - b.tab.order);

/**
 * Tab icons, title keys and reset-to-root targets, keyed by screen name;
 * `HomeTabs` passes them to the kit's `FloatingTabBar` and `TabItem`, which
 * must not import this module.
 */
export const TAB_APPEARANCE: TabAppearance = Object.fromEntries(
  TAB_FEATURES.map(f => [
    f.tab.screenName,
    {
      icon: { active: f.tab.icon, inactive: `${f.tab.icon}-outline` },
      mainScreen: f.tab.mainScreen,
      titleKey: f.tab.titleKey,
    },
  ]),
);
