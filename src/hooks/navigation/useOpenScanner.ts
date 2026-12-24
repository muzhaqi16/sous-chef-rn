import { useTranslation } from '#i18n';
import { offerAccount } from '#services/auth/accountOffer';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { useAppNavigation } from './useAppNavigation';

type OpenScanner = ReturnType<typeof useAppNavigation>['toBarcode'];

/**
 * Opens the barcode scanner. The server looks a product up, so without an
 * account it says so first, before the camera is asked for, and offers
 * `addManually` instead.
 */
export function useOpenScanner(addManually: () => void): OpenScanner {
  const { t } = useTranslation('common');
  const { toBarcode } = useAppNavigation();
  const withoutAccount = useUsesWithoutAccount();
  return params => {
    if (!withoutAccount) {
      toBarcode(params);
      return;
    }
    offerAccount({
      title: t('withoutAccount.lookingUpProducts'),
      instead: { label: t('labels.addManually'), onPress: addManually },
    });
  };
}
