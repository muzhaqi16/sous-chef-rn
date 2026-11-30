import { appConfig } from './appConfig';
import { env } from './env';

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
  | 'homeChangeFeed'
  | 'ingredientPaste'
  | 'listChangeFeed'
  | 'listRowStore'
  | 'pantryChangeFeed'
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
 * What a build allows when neither the fork nor the build says otherwise. A
 * flag the server owns is on only where the server also says so for the user.
 */
const FEATURE_FLAG_DEFAULTS: Record<FeatureFlag, boolean> = {
  // A list's budget, estimates and prices, which a user turns on in Settings;
  // off, the shopping list is a plain list with no money on it.
  budgetAndPrices: true,
  // The phone's own model reads a receipt beside the rules; off, rules alone.
  deviceReceiptModel: false,
  // A receipt read on the phone by `@muzhaqi16/receipt-rules` first, kept when it
  // adds up; off, every receipt is read as `receiptParsing` says.
  deviceReceiptReading: true,
  // Today's Getting started card for a new account; off, Today shows its tiles.
  gettingStarted: true,
  // A home's members, pending invites and storage locations kept current by the
  // same feed; off, the home's reads and its subscription do it.
  homeChangeFeed: true,
  // Pasted ingredient lines read by the API's `parseIngredientLines`.
  ingredientPaste: true,
  // A shopping list kept current by the API's change feed; off, its screens
  // refresh through their own reads and no feed request is sent.
  listChangeFeed: true,
  // Shopping lists held as rows in a SQLite store on the device, a spike
  // measured against Apollo's cache; off, the lists live in Apollo's cache.
  listRowStore: false,
  // A pantry kept current by the same feed; off, its subscription and reads do it.
  pantryChangeFeed: true,
  // Discovery ranked by the API's `recipeSuggestions`; off, the catalog's discovery.
  pantrySuggestions: true,
  // The stock check, a use of one package and the reviewed cook (the API's
  // C1–C5); off, stock changes through the writes that predate them.
  pantryTrackingFoundation: true,
  // A receipt read by the API's `createReceiptParse`; off, only the phone reads it.
  receiptParsing: true,
  // Recipes from cookbook photos, shared text or a page's link (`createRecipeCapture`).
  recipeCapturePhoto: true,
  recipeCaptureText: true,
  recipeCaptureUrl: true,
  // Store mode: the list walked aisle by aisle on a screen of its own, which a
  // user turns on in Settings; off, the shopping list offers no way in.
  storeMode: true,
  // A list's walking order learned from trips (`ShoppingList.storeRoute`).
  storeRoutes: true,
  // An item's shelf price at each store (`Item.storePricesConnection`); off,
  // a list line's detail and store mode's scan card show no shelf prices.
  storeShelfPrices: true,
};

const isFeatureFlag = (name: string): name is FeatureFlag =>
  Object.hasOwn(FEATURE_FLAG_DEFAULTS, name);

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

/** The defaults, then the fork's choice, then the build's: the last one set wins. */
export function resolveFeatureFlags(
  fork: Partial<Record<FeatureFlag, boolean>>,
  buildOverrides: string | undefined,
): Record<FeatureFlag, boolean> {
  return {
    ...FEATURE_FLAG_DEFAULTS,
    ...fork,
    ...parseFeatureFlagOverrides(buildOverrides),
  };
}

// A build's flags cannot change while it runs, so they resolve once, at the
// first read rather than at load: the build config is a platform service.
let buildFlags: Record<FeatureFlag, boolean> | undefined;

/**
 * Whether the build allows `flag`. The whole answer for a flag the server does
 * not own, so launch code that runs before React reads one here; React reads
 * every flag through `useFeatureFlag`, which adds the server's half.
 */
export const buildAllows = (flag: FeatureFlag): boolean =>
  (buildFlags ??= resolveFeatureFlags(
    appConfig.featureFlags,
    env.FEATURE_FLAGS,
  ))[flag];
