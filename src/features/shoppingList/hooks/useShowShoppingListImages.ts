import { useAccount } from '#entities/account/accountData';
import { UNMIRRORED_SETTING_DEFAULTS } from '#domain/serverSettings';

/** Whether the person's lists show each line's item image: the account's. */
export const useShowShoppingListImages = (): boolean =>
  useAccount().account?.settings?.isShoppingListItemImagesEnabled ??
  UNMIRRORED_SETTING_DEFAULTS.isShoppingListItemImagesEnabled;
