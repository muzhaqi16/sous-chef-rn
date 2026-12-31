import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { logger } from '#utils/environment';
import { useVerifyEmail } from './useVerifyEmail';

/** How a verification link ended; `reason` is localized copy. */
type LinkOutcome =
  | { status: 'verified' }
  | { status: 'failed'; reason: string };

/** Verifies an emailed link's token once, as it opens, and again on `retry`. */
export function useVerifyEmailLink(token = '') {
  const { t } = useTranslation('auth');
  const { verifyEmail } = useVerifyEmail();
  const [settled, setSettled] = useState<{
    token: string;
    outcome: LinkOutcome;
  } | null>(null);
  // Apart from the outcome, so a retry leaves the failure on screen.
  const [isRetrying, setIsRetrying] = useState(false);

  // The token is single-use and `verifyEmail` allows 10 requests an hour, so it
  // must be spent exactly once. Recording WHICH token was sent, not a bare "has
  // run" flag, still lets a genuinely different token through.
  const sentTokenRef = useRef<string | null>(null);

  // `verifyEmail` settles a refusal as an outcome, so this never rejects. A
  // link opened twice is a verified address, not a failure; a refused one is
  // spent or unknown, and the copy says so — never the server's own text.
  const verify = async (): Promise<void> => {
    const settle = (outcome: LinkOutcome) => {
      // A newer link's answer is not replaced by an older one's.
      if (sentTokenRef.current === token) setSettled({ token, outcome });
    };
    if (!token) {
      settle({ status: 'failed', reason: t('auth.invalidVerificationToken') });
      return;
    }

    logger.info('Attempting email verification');
    const outcome = await verifyEmail(
      token,
      undefined,
      t('auth.verificationFailedExpired'),
    );
    if (outcome.status === 'verified') {
      logger.info('Email verification successful');
      settle({ status: 'verified' });
      toastService.success(t('auth.emailVerifiedToast'));
      return;
    }
    logger.error('Email verification failed', { status: outcome.status });
    settle({ status: 'failed', reason: outcome.body });
    toastService.error(outcome.body);
  };

  const verifyOnce = useEffectEvent(() => {
    if (sentTokenRef.current === token) return;
    sentTokenRef.current = token;
    void verify();
  });
  useEffect(() => {
    verifyOnce();
  }, [token]);

  return {
    /** Null while the link is being verified. */
    outcome: settled?.token === token ? settled.outcome : null,
    isRetrying,
    retry: () => {
      setIsRetrying(true);
      void verify().then(() => setIsRetrying(false));
    },
  };
}
