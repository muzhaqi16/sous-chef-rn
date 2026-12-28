/** The first things worth doing, each with a short guide. */
export const GUIDE_ITEMS = [
  'stock',
  'shop',
  'cook',
  'plan',
] satisfies readonly Lowercase<string>[];
export type GuideItem = (typeof GUIDE_ITEMS)[number];

/**
 * Every tour, as this session's rationing and the counts name it. A screen's
 * own tour is named for its first step.
 */
export const TOUR_IDS = [
  'stock_pantry',
  'first_shop',
  'cook_from_pantry',
  'plan_meal',
  'feature_store_mode',
  'list_receipt',
  'list_swipe',
  'low_stock_tutorial_item_cart',
  'pantry_tutorial_home',
  'pantry_tutorial_settings',
  'recipe_tutorial_saved',
] satisfies readonly Lowercase<string>[];
export type TourId = (typeof TOUR_IDS)[number];

/** Every tour's steps, as the account keeps which were shown. */
export const TOUR_STEP_IDS = [
  'cook_guide_cook',
  'cook_guide_suggestions',
  'feature_store_mode',
  'first_shop_add',
  'first_shop_check',
  'first_shop_pantry',
  'first_shop_pick',
  'list_receipt_offer',
  'low_stock_tutorial_header_cart',
  'low_stock_tutorial_item_cart',
  'pantry_tutorial_add',
  'pantry_tutorial_home',
  'pantry_tutorial_settings',
  'plan_guide_add',
  'plan_guide_create',
  'recipe_tutorial_my_recipes',
  'recipe_tutorial_pantry',
  'recipe_tutorial_saved',
  'shopping_list_swipe',
  'stock_guide_receipt',
] satisfies readonly Lowercase<string>[];
export type TourStepId = (typeof TOUR_STEP_IDS)[number];

/**
 * Each guide's tour id: the Getting started card starts it, and the screen it
 * runs on hosts it under this id.
 */
export const GUIDE_TOURS: Record<GuideItem, TourId> = {
  stock: 'stock_pantry',
  shop: 'first_shop',
  cook: 'cook_from_pantry',
  plan: 'plan_meal',
};
