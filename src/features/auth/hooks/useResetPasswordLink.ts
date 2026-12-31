import { useEffect, useState } from 'react';
import { useTranslation } from '#i18n';
import { authService } from '#services/authService';
import { localizedErrorMessage } from '#services/errorService';
import { toastService } from '#services/toastService';
import { holdsSessionTokens } from '#store/sessionAccessors';
import { logger } from '#utils/environment';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { useResetPassword } from './useResetPassword';

/**
 * Where a reset link stands. `unchecked`: the server gave no ruling on it, so
 * it may be asked again; `reason` is localized copy.
 */
type ResetLinkState =
  | { status: 'checking' | 'invalid' | 'form' | 'done' }
  | { status: 'unchecked'; reason: string };

/** A shorter token is no link of ours, and needs no server round trip. */
const MIN_TOKEN_LENGTH = 10;

/**
 * The server ended every session of the account the link was for, which may be
 * this one, and nothing says whose it was. So a session held here ends through
 * the one sign-out, keeping this account's stored sign-in and unsynced writes:
 * resetting a password is not discarding them.
 */
async function endHeldSession(): Promise<void> {
  if (!holdsSessionTokens()) return;
  await authService.logout({
    keepBiometricCredentials: true,
    keepQueuedWrites: true,
  });
}

/** Checks a password reset link as it opens, and sets the new password. */
export function useResetPasswordLink(token: string | undefined) {
  const { t } = useTranslation('auth');
  const { resetPassword, validateToken } = useResetPassword();
  const [resetting, setResetting] = useState(false);
  const isWellFormed = !!token && token.length >= MIN_TOKEN_LENGTH;
  const [isRejected, setIsRejected] = useState(false);
  // 'checking' until the server has ruled on the token; 'done' once the reset
  // has gone through.
  const [stage, setStage] = useState<'checking' | 'form' | 'done'>('checking');
  // Why the server gave no ruling on the token; null while it is asked.
  const [uncheckedReason, setUncheckedReason] = useState<string | null>(null);
  const [checkAttempt, setCheckAttempt] = useState(0);

  // Any web page can present a link, and this one may be another account's, so
  // opening it leaves the session alone: only a completed reset ends it.
  useEffect(() => {
    if (!isWellFormed || !token) return;

    let cancelled = false;

    const check = async () => {
      const ruling = await validateToken(token);
      if (cancelled) return;

      if (ruling.status === 'accepted') setStage('form');
      else if (ruling.status === 'rejected') setIsRejected(true);
      else setUncheckedReason(ruling.body);
    };

    // `validateToken` settles a failure as an outcome, so the check never rejects.
    void check();

    return () => {
      cancelled = true;
    };
  }, [token, isWellFormed, validateToken, checkAttempt]);

  /** `onRefused` takes the reason the server refused the password itself. */
  const reset = (newPassword: string, onRefused: (reason: string) => void) => {
    if (!token) {
      toastService.error(t('auth.invalidResetToken'));
      return;
    }
    const failed = t('auth.resetPasswordFailedFallback');

    void executeWithLoadingState(
      async () => {
        logger.info('Attempting password reset');
        const outcome = await resetPassword(token, newPassword);

        if (outcome.status === 'completed') {
          logger.info('Password reset successful');
          await endHeldSession();
          setStage('done');
          return;
        }

        // The form can never succeed with a spent link, and leaving the user on
        // it invites them to keep retrying.
        if (outcome.status === 'linkRejected') {
          setIsRejected(true);
          toastService.error(failed);
          return;
        }

        // A password the server refuses is a field the user can fix, so the
        // message belongs on the input rather than in a toast that says nothing
        // about which.
        if (outcome.field === 'newPassword') {
          onRefused(outcome.body);
          return;
        }

        toastService.error(outcome.body);
      },
      setResetting,
      (error: unknown) => {
        logger.error('Password reset failed', { error });
        toastService.error(localizedErrorMessage(error, failed));
      },
    );
  };

  const link = ((): ResetLinkState => {
    if (stage === 'done') return { status: 'done' };
    if (!isWellFormed || isRejected) return { status: 'invalid' };
    return uncheckedReason === null
      ? { status: stage }
      : { status: 'unchecked', reason: uncheckedReason };
  })();

  return {
    link,
    checkAgain: () => {
      setUncheckedReason(null);
      setCheckAttempt(attempt => attempt + 1);
    },
    resetting,
    reset,
  };
}
