import { useUpdateSettings } from '#entities/account/accountData';
import { useCurrencies } from '#entities/currency/currencyData';
import { useDataState } from '#hooks/app/useDataState';
import { useIsApiUnavailable } from '#store/useAppStore';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { alertService } from '#services/alertService';
import { useTranslation } from '#i18n';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';

export interface CurrencyOption {
  value: string;
  label: string;
}

/**
 * The settings' own currency (`updateSettings { regional }`), which the server
 * denominates an unnamed cost from. Written as every account setting is, but
 * never queued (`sendsOnline`): queued, the money on screen would read in a
 * currency the account does not hold.
 */
export function useCurrencyPreference() {
  const { t } = useTranslation('profile');
  const preferredCurrency = usePreferredCurrency();
  const currencies = useCurrencies();
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const { updateSettings } = useUpdateSettings();

  // A retired currency is one nobody may choose any more.
  const offered = currencies?.filter(currency => currency.isActive) ?? [];
  const optionsState = useDataState({
    loading: heldReadLoading({ held: !!currencies, offline, stalled }),
    hasResult: !!currencies,
    isEmpty: !offered.length,
  });
  const options: CurrencyOption[] = offered.map(currency => ({
    value: currency.currencyCode,
    // Deliberately unlocalized: a currency's name and symbol are its own, and
    // the code disambiguates the dollars and the kronor from each other.
    label: `${currency.currencyCode} — ${currency.name} (${currency.symbol})`,
  }));

  // The picker needs the full name to tell two dollars apart; a settings row
  // has one line beside its label, where the name only truncates.
  const selected = currencies?.find(c => c.currencyCode === preferredCurrency);
  const currentLabel = selected
    ? `${selected.currencyCode} (${selected.symbol})`
    : preferredCurrency;

  /**
   * Confirmed, because the change is not retroactive: recorded costs keep their
   * currency, so a pantry can span two and the API withholds its value rather
   * than summing across them.
   */
  const selectCurrency = (code: string): void => {
    if (code === preferredCurrency) return;
    alertService.alert(
      t('labels.currency'),
      t('settings.currencyKeepsExisting'),
      [
        { text: t('labels.cancel'), style: 'cancel' },
        {
          text: t('labels.confirm'),
          onPress: () => {
            updateSettings({ preferredCurrency: code }).catch(() => {
              // The writer puts the pick back and alerts on its own.
            });
          },
        },
      ],
    );
  };

  return {
    preferredCurrency,
    currentLabel,
    options,
    optionsState,
    retryOptions: readFeedAgain,
    selectCurrency,
  };
}
