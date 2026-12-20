import { useSyncExternalStore } from 'react';
import { watchReplicaAvailability } from '#hooks/data/replicaState';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import {
  openWithoutAccount,
  phoneKeepsData,
  startWithoutAccount,
} from '#services/auth/deviceProfile';
import { useUsesWithoutAccount } from '#store/useAppStore';

/**
 * The welcome screen's way into the app without an account, or null where it
 * is not offered. Someone already using it goes back to their data; anyone
 * else is told where it will be kept first. `kept` is false where this phone
 * could keep none.
 */
export function useContinueWithoutAccount(): {
  kept: boolean;
  onContinue: () => void;
} | null {
  const { t } = useTranslation();
  const offered = useFeatureFlag('useWithoutAccount');
  const started = useUsesWithoutAccount();
  const kept = useSyncExternalStore(watchReplicaAvailability, phoneKeepsData);

  if (started) return { kept: true, onContinue: openWithoutAccount };
  if (!offered) return null;
  return {
    kept,
    onContinue: () => {
      alertService.alert(
        t('withoutAccount.keptHereTitle'),
        t('withoutAccount.keptHereBody'),
        [
          { text: t('labels.cancel'), style: 'cancel' },
          {
            text: t('labels.continue'),
            onPress: () => {
              void startWithoutAccount();
            },
          },
        ],
      );
    },
  };
}
