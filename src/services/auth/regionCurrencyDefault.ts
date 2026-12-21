import { requireApolloClient } from '#apollo/clientRegistry';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import {
  deviceRegionCurrency,
  isUnchosenCurrency,
} from '#domain/regionCurrency';
import { landRawAccountRow } from '#entities/account/accountRow';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import {
  accountNavigationState,
  recordAccountNavigationState,
} from '#store/navigationAccessors';
import {
  preferredCurrency,
  setPreferredCurrency,
} from '#store/preferenceAccessors';
import { logger } from '#utils/environment';

/**
 * Denominates a new account from the DEVICE REGION, once and silently: a cost
 * keeps the currency it was recorded in, so the answer must land before the
 * first one. A user who disagrees changes it in Profile.
 */
export async function applyRegionCurrencyDefault(account: {
  id: string;
  settings?: { preferredCurrency: string } | null;
}): Promise<void> {
  const navState = accountNavigationState(account.id);
  if (navState?.currencyDefaultApplied) return;

  // An account that HAS settings states a currency — its holder's, or this
  // write's from another device — so the server's own row is what stops this
  // running twice, and the flag below only stops it running twice here.
  if (!isUnchosenCurrency(account.settings?.preferredCurrency)) return;

  const inferred = deviceRegionCurrency();
  if (!inferred) return;

  const previous = preferredCurrency();
  // Ahead of the round trip so the money on screen is denominated at once;
  // reverted below if the server refuses.
  setPreferredCurrency(inferred);

  // Sent raw, never queued: a queued write would leave the money on screen in a
  // currency the account does not hold until some later replay. Its answer
  // lands on the account's row. A refusal or a failed send (offline, most
  // often) states no row, and reverts.
  const client = requireApolloClient();
  const { data, error } = await rawQuery(
    client,
    UpdateUserPreferencesDocument,
    {
      input: { regional: { preferredCurrency: inferred } },
    },
  );
  const payload = data?.updateSettings;
  const landed =
    payload?.__typename === 'UpdateSettingsPayload'
      ? landRawAccountRow(payload.userSettings.user)
      : null;
  if (landed) {
    recordAccountNavigationState(account.id, { currencyDefaultApplied: true });
    return;
  }

  setPreferredCurrency(previous);
  logger.warn('Could not apply the region currency default:', error ?? payload);
}
