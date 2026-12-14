import { useEffect } from 'react';
import { useAccount } from '#entities/account/accountData';
import {
  preferredCurrency,
  setPreferredCurrency,
} from '#store/preferenceAccessors';
import { signedInUser, updateSignedInUser } from '#store/sessionAccessors';

/**
 * Keeps this device's money in the currency the account's settings hold, as
 * the account's row holds it: a change made on another device arrives with the
 * account's feed.
 */
export function useAccountCurrencySync(): void {
  const currency = useAccount().account?.settings?.preferredCurrency;

  // Keyed on the server's value alone: a pick in flight moves the mirror ahead
  // of it (`useCurrencyPreference`), and reacting to that would undo the pick.
  useEffect(() => {
    if (!currency) return;
    if (preferredCurrency() !== currency) setPreferredCurrency(currency);
    // The persisted record follows: at the next launch it wins over the mirror.
    const user = signedInUser();
    if (user && user.preferredCurrency !== currency) {
      updateSignedInUser({ preferredCurrency: currency });
    }
  }, [currency]);
}
