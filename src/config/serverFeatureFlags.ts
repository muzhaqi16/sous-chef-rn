import type { FeatureFlag } from './featureFlags';

/**
 * A flag the server decides, by its schema name. Its reader states the server's
 * answer as these, so a flag the schema adds fails to compile until it is
 * mapped below.
 */
export type ServerFlagName =
  | 'INGREDIENT_PASTE'
  | 'PANTRY_CHECK'
  | 'PANTRY_SUGGESTIONS'
  | 'RECEIPT_PARSING'
  | 'RECIPE_CAPTURE_PHOTO'
  | 'RECIPE_CAPTURE_TEXT'
  | 'RECIPE_CAPTURE_URL'
  | 'STORE_ROUTES';

const SERVER_FLAG: Record<ServerFlagName, FeatureFlag> = {
  INGREDIENT_PASTE: 'ingredientPaste',
  PANTRY_CHECK: 'pantryCheck',
  PANTRY_SUGGESTIONS: 'pantrySuggestions',
  RECEIPT_PARSING: 'receiptParsing',
  RECIPE_CAPTURE_PHOTO: 'recipeCapturePhoto',
  RECIPE_CAPTURE_TEXT: 'recipeCaptureText',
  RECIPE_CAPTURE_URL: 'recipeCaptureUrl',
  STORE_ROUTES: 'storeRoutes',
};

const SERVER_OWNED = new Set<FeatureFlag>(Object.values(SERVER_FLAG));

// A newer server can name a flag this build was compiled without.
const isKnownServerFlag = (name: string): name is ServerFlagName =>
  Object.hasOwn(SERVER_FLAG, name);

/** Whether the server decides this flag per user. */
export const isServerOwned = (flag: FeatureFlag): boolean =>
  SERVER_OWNED.has(flag);

/** The server's answer as client flags; a flag this build does not know is ignored. */
export function serverFlagsOf(
  states: readonly { flag: string; enabled: boolean }[],
): Partial<Record<FeatureFlag, boolean>> {
  const flags: Partial<Record<FeatureFlag, boolean>> = {};
  for (const { flag, enabled } of states) {
    if (isKnownServerFlag(flag)) flags[SERVER_FLAG[flag]] = enabled;
  }
  return flags;
}
