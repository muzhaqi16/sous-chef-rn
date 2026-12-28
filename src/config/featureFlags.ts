/**
 * Capabilities that ship inside a feature and can be switched off per fork, per
 * build, or per user by the server, so the feature around them works as it did
 * without them.
 */
export type FeatureFlag =
  | 'budgetAndPrices'
  | 'deviceReceiptModel'
  | 'deviceReceiptReading'
  | 'gettingStarted'
  | 'ingredientPaste'
  | 'ingredientSearchFilters'
  | 'pantryCheck'
  | 'pantrySuggestions'
  | 'pantryTrackingFoundation'
  | 'receiptParsing'
  | 'recipeCapturePhoto'
  | 'recipeCaptureText'
  | 'recipeCaptureUrl'
  | 'savedRecipeMatching'
  | 'storeMode'
  | 'storeRoutes'
  | 'storeShelfPrices'
  | 'useWithoutAccount'
  | 'weekPlanner';

/**
 * What a build allows when neither the fork nor the build says otherwise. A
 * flag the server owns is on only where the server also says so for the user.
 */
const FEATURE_FLAGS: Record<FeatureFlag, boolean> = {
  // A list's budget, estimates and prices, which a user turns on in Settings;
  // off, the shopping list is a plain list with no money on it.
  budgetAndPrices: true,
  // The phone's own model reads a receipt beside the rules; off, rules alone.
  // Goes once the model is on by default in every build that ships it.
  deviceReceiptModel: false,
  // A receipt read on the phone by `@muzhaqi16/receipt-rules` first, kept when it
  // adds up; off, every receipt is read as `receiptParsing` says.
  deviceReceiptReading: true,
  // Today's Getting started card for a new account; off, Today shows its tiles.
  gettingStarted: true,
  // Pasted ingredient lines read by the API's `parsedIngredientLines`.
  ingredientPaste: true,
  // The recipe filters on a search by the pantry's ingredients (the API's
  // `catalogRecipesByIngredients(filters:)`); off, they narrow a name search
  // only.
  ingredientSearchFilters: true,
  // Today's occasional question on how close the pantry is to the kitchen (the
  // API's `recordPantryAccuracy`); off, Today never asks.
  pantryCheck: true,
  // Discovery ranked by the API's `recipeSuggestions`; off, the catalog's discovery.
  pantrySuggestions: true,
  // The stock check, a use of one package and the reviewed cook (the API's
  // C1–C5); off, stock changes through the writes that predate them. Goes, with
  // those writes, once every fork and build ships it on.
  pantryTrackingFoundation: true,
  // A receipt read by the API's `createReceiptParse`; off, only the phone reads it.
  receiptParsing: true,
  // Recipes from cookbook photos, shared text or a page's link (`createRecipeCapture`).
  recipeCapturePhoto: true,
  recipeCaptureText: true,
  recipeCaptureUrl: true,
  // Saved Recipes narrowed by what the pantry covers (the API's
  // `Recipe.pantryMatch`); off, by search, folder and tag.
  savedRecipeMatching: true,
  // Store mode: the list walked aisle by aisle on a screen of its own, which a
  // user turns on in Settings; off, the shopping list offers no way in.
  storeMode: true,
  // A list's walking order learned from trips (`ShoppingList.storeRoute`).
  storeRoutes: true,
  // An item's shelf price at each store (`Item.storePrices`); off,
  // a list line's detail and store mode's scan card show no shelf prices.
  storeShelfPrices: true,
  // Using the app with no account, its data only on the phone; off, the
  // welcome screen doesn't offer it. Stays as the way to switch it off until the
  // upload of that data into an account has shipped and held up.
  useWithoutAccount: true,
  // A week of dinners proposed, changed and put on the plan with its list; off,
  // meals are added one by one.
  weekPlanner: true,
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
  return flag => chosen[flag] ?? FEATURE_FLAGS[flag];
}
