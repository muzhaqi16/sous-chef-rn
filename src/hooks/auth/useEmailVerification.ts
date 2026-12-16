import { useTranslation } from '#i18n';
import {
  useNavigationUtils,
  useUserId,
  useHasUnverifiedEmail,
} from '#store/useAppStore';
import { alertService } from '#services/alertService';
import { useNavigationIntents } from '#platform/screen';

/**
 * The post-login gate is a headerless conditional group at the root navigator,
 * so an account that never receives its code has no way out. `skipVerification`
 * sets the per-user flag `resolveNavTarget` reads. Deliberately no counterpart:
 * clearing it swaps the navigator group and strands the user on the sign-in gate.
 */
export function useEmailVerificationActions() {
  const userId = useUserId();
  const { setUserNavigationState } = useNavigationUtils();

  const skipVerification = () => {
    if (!userId) return;
    setUserNavigationState(userId, { verificationSkipped: true });
  };

  return { skipVerification };
}

/**
 * The API refuses an outward-facing mutation from an unverified account with
 * `AUTH_EMAIL_NOT_VERIFIED`; its list is the API's `docs/api/errors.md`. Call
 * `requireVerifiedEmail()` at the top of each such handler, so the person
 * verifies first.
 */
export function useVerifiedEmailGate() {
  const { t } = useTranslation();
  const hasUnverifiedEmail = useHasUnverifiedEmail();
  const { toVerifyEmail } = useNavigationIntents();

  const requireVerifiedEmail = (): boolean => {
    if (!hasUnverifiedEmail) return true;

    alertService.alert(
      t('auth.verifyToCollaborateTitle'),
      t('auth.verifyToCollaborateMessage'),
      [
        { text: t('labels.cancel'), style: 'cancel' },
        { text: t('auth.verifyNow'), onPress: toVerifyEmail },
      ],
    );
    return false;
  };

  return { requireVerifiedEmail, hasUnverifiedEmail };
}
