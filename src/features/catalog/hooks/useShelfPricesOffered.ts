import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/** The build offers stores' shelf prices, where the account shows prices. */
export function useShelfPricesOffered(): boolean {
  return useFeatureFlag('storeShelfPrices');
}
