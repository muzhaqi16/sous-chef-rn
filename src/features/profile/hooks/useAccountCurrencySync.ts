import { useEffect } from 'react';
import { useAccountRow } from '#entities/user/accountRow';
import { skipToken, useQuery } from '@apollo/client/react';
import { GetCurrenciesDocument } from '#features/profile/graphql/currency.generated';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useUser } from '#store/useAppStore';
import { useStore } from '#store';

/**
 * Keeps this device's money in the currency the account's settings hold, at
 * each currency's precision, as the account's row holds it: a change made on
 * another device arrives with the account's feed.
 */
export function useAccountCurrencySync(): void {
  const user = useUser();
  const currency = useAccountRow(user?.id ?? null)?.settings?.preferredCurrency;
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
    useStore
      .getState()
      .setCurrencyDecimals(
        Object.fromEntries(
          currencies.map(({ code, decimalPlaces }) => [code, decimalPlaces]),
        ),
      );
  }, [currencies]);

  // Keyed on the server's value alone: a pick in flight moves the mirror ahead
  // of it (`useCurrencyPreference`), and reacting to that would undo the pick.
  useEffect(() => {
    if (!currency) return;
    const store = useStore.getState();
    if (store.preferredCurrency !== currency) {
      store.setPreferredCurrency(currency);
    }
    // The persisted record follows: at the next launch it wins over the mirror.
    if (store.user && store.user.preferredCurrency !== currency) {
      store.updateUser({ preferredCurrency: currency });
    }
  }, [currency]);
}
