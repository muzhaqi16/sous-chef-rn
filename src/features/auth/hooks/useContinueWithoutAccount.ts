import { useSyncExternalStore } from 'react';
import { watchReplicaAvailability } from '#hooks/data/replicaState';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import {
  openWithoutAccount,
  phoneKeepsData,
  startWithoutAccount,
  takeBackPhoneData,
} from '#services/auth/deviceProfile';
import { useUploadUnderWay, useUsesWithoutAccount } from '#store/useAppStore';

/**
 * The welcome screen's way into the app without an account, or null where it
 * is not offered. Someone already using it goes back to their data, told first
 * what an account has of it where an upload was cut short; anyone else is told
 * where it will be kept. `kept` is false where this phone could keep none.
 */
export function useContinueWithoutAccount(): {
  kept: boolean;
  /** The phone's data is part-way to an account, whose sign-in goes on with it. */
  isUploadUnderWay: boolean;
  onContinue: () => void;
} | null {
  const { t } = useTranslation('auth');
  const offered = useFeatureFlag('useWithoutAccount');
  const started = useUsesWithoutAccount();
  const isUploadUnderWay = useUploadUnderWay();
  const kept = useSyncExternalStore(watchReplicaAvailability, phoneKeepsData);

  const askThen = (title: string, body: string, onContinue: () => void) =>
    alertService.alert(title, body, [
      { text: t('labels.cancel'), style: 'cancel' },
      { text: t('labels.continue'), onPress: onContinue },
    ]);

  if (started) {
    return {
      kept: true,
      isUploadUnderWay: false,
      onContinue: openWithoutAccount,
    };
  }
  if (isUploadUnderWay) {
    return {
      kept: true,
      isUploadUnderWay,
      onContinue: () =>
        askThen(
          t('withoutAccount.uploadCutTitle'),
          t('withoutAccount.uploadCutBody'),
          takeBackPhoneData,
        ),
    };
  }
  if (!offered) return null;
  return {
    kept,
    isUploadUnderWay,
    onContinue: () =>
      askThen(
        t('withoutAccount.keptHereTitle'),
        t('withoutAccount.keptHereBody'),
        () => {
          void startWithoutAccount();
        },
      ),
  };
}
