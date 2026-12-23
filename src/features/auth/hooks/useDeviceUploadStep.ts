import { useEffect, useState } from 'react';
import {
  UploadStoppedError,
  type UploadProgress,
} from '#apollo/deviceUpload/uploadDeviceRows';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import {
  addPhoneData,
  finishDeviceUpload,
  leavePhoneData,
  phoneDataNotAdded,
  sendPhoneData,
} from '#services/auth/deviceProfile';
import { authService } from '#services/authService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { useAccountUser, useDeviceUpload } from '#store/useAppStore';
import { logger } from '#utils/environment';

const t = translateIn('auth');

/** What wasn't added, by the kind of thing each is and its name. */
export interface NotAddedRow {
  key: string;
  kind: string;
  name: string;
  /** It is in the account, without some of its details. */
  isPartial: boolean;
}

/** Why adding isn't moving: no connection, one row that keeps failing, or an error that ended it. */
export type Stall = 'offline' | 'stuck' | 'stopped';

/** How the person chose to end the step, while it ends. */
type Ending = 'leave' | 'signOut' | 'finish';

/** Sends the phone's rows from where they stopped; `onStopped` when an error ends it. */
const sendRows = (
  onProgress: (progress: UploadProgress) => void,
  onStopped: () => void,
): void => {
  sendPhoneData(onProgress).catch((error: unknown) => {
    logger.warn('[DeviceUpload] The upload stopped', error);
    // Its session ended, and this screen goes with it.
    if (!(error instanceof UploadStoppedError)) onStopped();
  });
};

/**
 * The step that takes the phone's own data to the account signed in: asked
 * first for an existing account, sent from where it stopped, then what wasn't
 * added, until the person closes it.
 */
export function useDeviceUploadStep() {
  const upload = useDeviceUpload();
  const email = useAccountUser()?.email ?? '';
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [isStopped, setIsStopped] = useState(false);
  const [ending, setEnding] = useState<Ending | null>(null);
  const isSending = upload?.stage === 'sending';

  // A launch resumes the upload with no press to start it; a second run joins the first.
  useEffect(() => {
    if (!isSending) return;
    sendRows(setProgress, () => setIsStopped(true));
  }, [isSending]);

  const tryAgain = () => {
    setIsStopped(false);
    sendRows(setProgress, () => setIsStopped(true));
  };

  // Ending the session keeps the phone's rows, how far adding them got, and
  // the changes the account left waiting here before, which this step can't show.
  const signOut = () => {
    setEnding('signOut');
    void authService.logout({
      keepBiometricCredentials: true,
      keepQueuedWrites: true,
    });
  };

  const leave = () => {
    alertService.alert(
      t('deviceUpload.leaveTitle'),
      t('withoutAccount.deleteBody'),
      destructiveConfirm(t('labels.delete'), () => {
        setEnding('leave');
        void leavePhoneData();
      }),
    );
  };

  const finish = () => {
    setEnding('finish');
    void finishDeviceUpload();
  };

  const notAdded: NotAddedRow[] =
    upload?.stage === 'sent'
      ? phoneDataNotAdded().map(({ kindKey, label, ...row }) => ({
          ...row,
          kind: t(`deviceUpload.kinds.${kindKey}`),
          name: label,
        }))
      : [];

  const state = progress?.state ?? 'sending';
  const unmoved = state === 'sending' ? null : state;
  const stall: Stall | null = isStopped ? 'stopped' : unmoved;

  return {
    stage: upload?.stage ?? null,
    email,
    progress,
    stall,
    notAdded,
    ending,
    add: addPhoneData,
    leave,
    finish,
    tryAgain,
    signOut,
  };
}
