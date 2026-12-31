import { useTranslation } from '#i18n';
import { useUsesWithoutAccount } from '#store/useAppStore';

/**
 * What an empty expiry date says. The server estimates a date left blank, so
 * without an account it promises none.
 */
export function useExpiryPlaceholder(): string | undefined {
  const { t } = useTranslation('catalog');
  const withoutAccount = useUsesWithoutAccount();
  return withoutAccount ? undefined : t('instructions.expiryOptional');
}
