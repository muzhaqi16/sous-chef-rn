import { useEffect } from 'react';
import { useTranslation, type TranslationKey } from '#i18n';
import { useNavigationIntents } from '#platform/screen';
import { useIsLoggedOut } from '#hooks/auth/useIsLoggedOut';
import { useIsAuth } from '#hooks/app/useNavigationGuards';
import {
  useSetPendingDeepLinkAction,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import type { DeepLinkAction } from '#store/slices/navigationSlice';
import { toastService } from '#services/toastService';

type JoinLinkType = DeepLinkAction['type'];

const SIGN_IN_MESSAGE_KEY: Record<JoinLinkType, TranslationKey<'common'>> = {
  join_home: 'joinLink.signInHome',
  join_list: 'joinLink.signInList',
  join_link: 'joinLink.signInLink',
};

/**
 * Whether a join screen can go on: `signingIn` while a logged-out visitor is
 * sent to sign-in, `needsAccount` for a person using the app without one.
 */
export type JoinGate = 'open' | 'signingIn' | 'needsAccount';

/**
 * Auth gate for the anyone-with-link join screens. Without an account the code
 * is queued as a pending deep-link action, which `useDeepLinkRouter` replays
 * once the person has signed in; only an `open` gate runs auth-only queries.
 */
export function useJoinLinkAuthGate(
  type: JoinLinkType,
  code: string,
  landingListId?: string,
): JoinGate {
  const { t } = useTranslation('common');
  const { toAuth } = useNavigationIntents();
  const withoutAccount = useUsesWithoutAccount();
  const signedOut = useIsLoggedOut();
  // The server says what a link opens to a logged-out visitor too, but nothing
  // is asked of it while the app is used without an account.
  const isLoggedOut = signedOut && (type !== 'join_link' || withoutAccount);
  // At the sign-in they went to over the app, a link is any visitor's.
  const needsAccount = !useIsAuth() && withoutAccount;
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
    }
    // The screen says what it needs; nothing moves until the person does.
    if (needsAccount) return;
    if (code) toastService.info(t(SIGN_IN_MESSAGE_KEY[type]));
    toAuth();
  }, [
    isLoggedOut,
    needsAccount,
    code,
    landingListId,
    type,
    toAuth,
    t,
    setPendingDeepLinkAction,
  ]);

  if (!isLoggedOut) return 'open';
  return needsAccount ? 'needsAccount' : 'signingIn';
}
