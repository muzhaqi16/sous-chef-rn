/** What an amount taken from or put back on a stack went to. */
export type UsagePurpose =
  | 'ADJUSTMENT'
  | 'COOKING'
  | 'GENERAL'
  | 'GIFT'
  | 'MEAL_PREP'
  | 'RESTOCK'
  | 'SNACK'
  | 'TRANSFER'
  | 'WASTE';

export const USAGE_PURPOSES: readonly UsagePurpose[] = [
  'ADJUSTMENT',
  'COOKING',
  'GENERAL',
  'GIFT',
  'MEAL_PREP',
  'RESTOCK',
  'SNACK',
  'TRANSFER',
  'WASTE',
];

/** What recorded a use: a person, a cooked recipe, a transfer or a waste. */
export type UsageSource =
  | 'MANUAL'
  | 'RECIPE_AUTO'
  | 'RECIPE_MANUAL'
  | 'TRANSFER'
  | 'WASTE';

/** Why food went to waste. */
export type WasteReason =
  | 'BURNT'
  | 'COOKING_FAIL'
  | 'EXPIRED'
  | 'GAVE_AWAY'
  | 'MOLD'
  | 'OTHER'
  | 'OVERSTOCK'
  | 'PEST'
  | 'SPILLED'
  | 'SPOILED'
  | 'TASTE'
  | 'UNKNOWN_LOSS';

/** Who made a correction: the person, or the server merging or purging a stack. */
export type AdjustmentKind = 'STACK_MERGE' | 'STACK_PURGED' | 'USER';
