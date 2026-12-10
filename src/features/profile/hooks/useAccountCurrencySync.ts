import { useEffect } from 'react';
import { useAccount } from '#entities/account/accountData';
import { skipToken, useQuery } from '@apollo/client/react';
import { GetCurrenciesDocument } from '#features/profile/graphql/currency.generated';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useUser } from '#store/useAppStore';
import { recordCurrencyDecimals } from '#store/accessors';
import {
  preferredCurrency,
  setPreferredCurrency,
} from '#store/preferenceAccessors';
import { signedInUser, updateSignedInUser } from '#store/sessionAccessors';

/**
 * Keeps this device's money in the currency the account's settings hold, at
 * each currency's precision, as the account's row holds it: a change made on
 * another device arrives with the account's feed.
 */
export function useAccountCurrencySync(): void {
  const user = useUser();
  const currency = useAccount().account?.settings?.preferredCurrency;
  const table = useQuery(
    GetCurrenciesDocument,
    user?.id ? { fetchPolicy: 'cache-first' } : skipToken,
  );
  useApolloErrorLogger(GetCurrenciesDocument, table.error);
  const currencies = table.data?.currencies;

  // Apollo keeps the answer's identity when a re-read changes nothing, so this
  // writes only when the table does.
  useEffect(() => {
    if (!currencies) return;
    recordCurrencyDecimals(
      Object.fromEntries(
        currencies.map(({ code, decimalPlaces }) => [code, decimalPlaces]),
      ),
    );
  }, [currencies]);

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
