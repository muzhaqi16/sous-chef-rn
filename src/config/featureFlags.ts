/**
 * Capabilities that ship inside a feature and can be switched off per fork, per
 * build, or per user by the server, so the feature around them works as it did
 * without them. A whole feature is switched by `appConfig.features` instead.
 */
export type FeatureFlag =
  | 'budgetAndPrices'
  | 'deviceReceiptModel'
  | 'deviceReceiptReading'
  | 'gettingStarted'
  | 'ingredientPaste'
  | 'pantrySuggestions'
  | 'pantryTrackingFoundation'
  | 'receiptParsing'
  | 'recipeCapturePhoto'
  | 'recipeCaptureText'
  | 'recipeCaptureUrl'
  | 'storeMode'
  | 'storeRoutes'
  | 'storeShelfPrices';

/**
 * A toggle's kind, after martinfowler.com/articles/feature-toggles.html: a
 * release toggle hides unfinished work and is short-lived, so it states when
 * it goes; an ops toggle is a kill switch; a permission toggle shapes what a
 * fork, a build or a user gets, for as long as the product offers the choice.
 */
type FeatureFlagEntry = { default: boolean } & (
  | { category: 'release'; removeWhen: string }
  | { category: 'experiment' | 'ops' | 'permission' }
);

/**
 * What a build allows when neither the fork nor the build says otherwise. A
 * flag the server owns is on only where the server also says so for the user.
 */
const FEATURE_FLAGS: Record<FeatureFlag, FeatureFlagEntry> = {
  // A list's budget, estimates and prices, which a user turns on in Settings;
  // off, the shopping list is a plain list with no money on it.
  budgetAndPrices: { default: true, category: 'permission' },
  // The phone's own model reads a receipt beside the rules; off, rules alone.
  deviceReceiptModel: {
    default: false,
    category: 'release',
    removeWhen:
      'The model reads receipts on by default in every build that ships it.',
  },
  // A receipt read on the phone by `@muzhaqi16/receipt-rules` first, kept when it
  // adds up; off, every receipt is read as `receiptParsing` says.
  deviceReceiptReading: { default: true, category: 'ops' },
  // Today's Getting started card for a new account; off, Today shows its tiles.
  gettingStarted: { default: true, category: 'permission' },
  // Pasted ingredient lines read by the API's `parsedIngredientLines`.
  ingredientPaste: { default: true, category: 'permission' },
  // Discovery ranked by the API's `recipeSuggestions`; off, the catalog's discovery.
  pantrySuggestions: { default: true, category: 'permission' },
  // The stock check, a use of one package and the reviewed cook (the API's
  // C1–C5); off, stock changes through the writes that predate them.
  pantryTrackingFoundation: {
    default: true,
    category: 'release',
    removeWhen:
      'Every fork and build ships it on, so the writes that predate C1–C5 go with it.',
  },
  // A receipt read by the API's `createReceiptParse`; off, only the phone reads it.
  receiptParsing: { default: true, category: 'permission' },
  // Recipes from cookbook photos, shared text or a page's link (`createRecipeCapture`).
  recipeCapturePhoto: { default: true, category: 'permission' },
  recipeCaptureText: { default: true, category: 'permission' },
  recipeCaptureUrl: { default: true, category: 'permission' },
  // Store mode: the list walked aisle by aisle on a screen of its own, which a
  // user turns on in Settings; off, the shopping list offers no way in.
  storeMode: { default: true, category: 'permission' },
  // A list's walking order learned from trips (`ShoppingList.storeRoute`).
  storeRoutes: { default: true, category: 'permission' },
  // An item's shelf price at each store (`Item.storePrices`); off,
  // a list line's detail and store mode's scan card show no shelf prices.
  storeShelfPrices: { default: true, category: 'permission' },
};

const isFeatureFlag = (name: string): name is FeatureFlag =>
  Object.hasOwn(FEATURE_FLAGS, name);

function switchValue(value: string): boolean | undefined {
  switch (value.toLowerCase()) {
    case 'on':
    case 'true':
      return true;
    case 'off':
    case 'false':
      return false;
    default:
      return undefined;
  }
}

/**
 * A build's `FEATURE_FLAGS` value, `pantrySuggestions=off,ingredientPaste=on`.
 * An unknown flag or value is ignored, so a stale build setting cannot fail
 * the app.
 */
function parseFeatureFlagOverrides(
  raw: string | undefined,
): Partial<Record<FeatureFlag, boolean>> {
  const overrides: Partial<Record<FeatureFlag, boolean>> = {};
  for (const entry of (raw ?? '').split(',')) {
    const [name = '', value = ''] = entry.split('=').map(part => part.trim());
    const enabled = switchValue(value);
    if (isFeatureFlag(name) && enabled !== undefined) overrides[name] = enabled;
  }
  return overrides;
}

/**
 * Whether the build allows a flag: the build's choice, else the fork's, else
 * the flag's default.
 */
export function resolveFeatureFlags(
  fork: Partial<Record<FeatureFlag, boolean>>,
  buildOverrides: string | undefined,
): (flag: FeatureFlag) => boolean {
  const chosen = { ...fork, ...parseFeatureFlagOverrides(buildOverrides) };
  return flag => chosen[flag] ?? FEATURE_FLAGS[flag].default;
}
