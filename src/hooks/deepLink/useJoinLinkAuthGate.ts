import { useEffect } from 'react';
import { useTranslation, type TranslationKey } from '#i18n';
import { useNavigationIntents } from '#platform/screen';
import { useIsLoggedOut } from '#hooks/auth/useIsLoggedOut';
import { useSetPendingDeepLinkAction } from '#store/useAppStore';
import type { DeepLinkAction } from '#store/slices/navigationSlice';
import { toastService } from '#services/toastService';

type JoinLinkType = DeepLinkAction['type'];

const SIGN_IN_MESSAGE_KEY: Record<JoinLinkType, TranslationKey> = {
  join_home: 'joinLink.signInHome',
  join_list: 'joinLink.signInList',
};

/**
 * Auth gate for the anyone-with-link join screens: a logged-out visitor's code
 * is queued as a pending deep-link action and replayed by `useDeepLinkRouter`
 * after sign-in. Returns `isLoggedOut` so the screen can show a loader and skip
 * its auth-only queries while the redirect happens.
 */
export function useJoinLinkAuthGate(
  type: JoinLinkType,
  code: string,
  landingListId?: string,
): boolean {
  const { t } = useTranslation();
  const { toAuth } = useNavigationIntents();
  const isLoggedOut = useIsLoggedOut();
  const setPendingDeepLinkAction = useSetPendingDeepLinkAction();

  useEffect(() => {
    if (!isLoggedOut) {
      return;
    }
    if (code) {
      setPendingDeepLinkAction({
        type,
        code,
        ...(landingListId ? { landingListId } : {}),
        timestamp: Date.now(),
      });
      toastService.info(t(SIGN_IN_MESSAGE_KEY[type]));
    }
    toAuth();
  }, [
    isLoggedOut,
    code,
    landingListId,
    type,
    toAuth,
    t,
    setPendingDeepLinkAction,
  ]);

  return isLoggedOut;
}
