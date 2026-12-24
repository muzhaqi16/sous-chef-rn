import { useState } from 'react';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { biometricService } from '#services/biometric/deviceCredential';
import { useAuthPreferences } from '#hooks/auth/useAuthPreferences';

/**
 * The set-up step's offer to remember the sign-in, on a device without
 * biometrics. Remembering enrols a device-bound credential: the password is
 * never stored. Either answer ends the step through `onDone`.
 */
export const useRememberMe = (onDone: () => void) => {
  const { t } = useTranslation('auth');
  const { markCredentialPromptDeclined } = useAuthPreferences();
  const [isSaving, setSaving] = useState(false);

  const remember = async (email: string) => {
    setSaving(true);
    // The step ends either way: a failure says so, and the app opens.
    if ((await biometricService.enrolDeviceCredential(email)) === 'unsaved') {
      toastService.error(t('errors.saveLoginFailed'));
    }
    onDone();
  };

  const decline = () => {
    // Not offered again on this install.
    markCredentialPromptDeclined();
    onDone();
  };

  return { isSaving, remember, decline };
};
