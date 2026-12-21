import { useEffect, useState } from 'react';
import type { UploadProgress } from '#apollo/deviceUpload/uploadDeviceRows';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import {
  addPhoneData,
  finishDeviceUpload,
  leavePhoneData,
  phoneDataNotAdded,
  sendPhoneData,
} from '#services/auth/deviceProfile';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { useAccountUser, useDeviceUpload } from '#store/useAppStore';
import { logger } from '#utils/environment';

/** What wasn't added, by the kind of thing each is and its name. */
export interface NotAddedRow {
  key: string;
  kind: string;
  name: string;
}

/** The kind of thing a row of `table` is, as the person calls it. */
function kindOf(table: string): string {
  switch (table) {
    case 'home':
      return t('deviceUpload.kinds.home');
    case 'storage_location':
      return t('deviceUpload.kinds.storage_location');
    case 'store':
      return t('deviceUpload.kinds.store');
    case 'usual_store':
      return t('deviceUpload.kinds.usual_store');
    case 'pantry':
      return t('deviceUpload.kinds.pantry');
    case 'pantry_item':
      return t('deviceUpload.kinds.pantry_item');
    case 'pantry_item_batch':
      return t('deviceUpload.kinds.pantry_item_batch');
    case 'shopping_list':
      return t('deviceUpload.kinds.shopping_list');
    case 'shopping_list_item':
      return t('deviceUpload.kinds.shopping_list_item');
    case 'recipe':
      return t('deviceUpload.kinds.recipe');
    case 'saved_recipe':
      return t('deviceUpload.kinds.saved_recipe');
    case 'meal_template':
      return t('deviceUpload.kinds.meal_template');
    case 'meal_template_item':
      return t('deviceUpload.kinds.meal_template_item');
    case 'meal_plan':
      return t('deviceUpload.kinds.meal_plan');
    case 'meal_plan_item':
      return t('deviceUpload.kinds.meal_plan_item');
    case 'account':
      return t('deviceUpload.kinds.account');
    case 'dietary_restriction':
      return t('deviceUpload.kinds.dietary_restriction');
    default:
      return '';
  }
}

/**
 * The step that takes the phone's own data to the account signed in: asked
 * first for an existing account, sent from where it stopped, then what wasn't
 * added, until the person closes it.
 */
export function useDeviceUploadStep() {
  const upload = useDeviceUpload();
  const email = useAccountUser()?.email ?? '';
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [isFinishing, setIsFinishing] = useState(false);
  const isSending = upload?.stage === 'sending';

  // A launch resumes the upload with no press to start it; a second run joins the first.
  useEffect(() => {
    if (!isSending) return;
    sendPhoneData(setProgress).catch((error: unknown) => {
      logger.warn('[DeviceUpload] The upload stopped', error);
    });
  }, [isSending]);

  const leave = () => {
    alertService.alert(
      t('deviceUpload.leaveTitle'),
      t('withoutAccount.deleteBody'),
      destructiveConfirm(t('labels.delete'), () => {
        setIsFinishing(true);
        void leavePhoneData();
      }),
    );
  };

  const finish = () => {
    setIsFinishing(true);
    void finishDeviceUpload();
  };

  const notAdded: NotAddedRow[] =
    upload?.stage === 'sent'
      ? phoneDataNotAdded().map(({ table, id, label }) => ({
          key: `${table}:${id}`,
          kind: kindOf(table),
          name: label,
        }))
      : [];

  return {
    stage: upload?.stage ?? null,
    email,
    progress,
    notAdded,
    isFinishing,
    add: addPhoneData,
    leave,
    finish,
  };
}
