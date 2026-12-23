import { useEffect } from 'react';
import {
  useAccountUser,
  useClearPendingDeepLinkAction,
  useIsHydrated,
  usePendingDeepLinkAction,
} from '#store/useAppStore';
import { usePendingInstallJoin } from '#store/installReferralStore';
import { forgetInstallJoin } from '#store/installReferralAccessors';
import { useIsMainApp } from '#hooks/app/useNavigationGuards';
import { useNavigationIntents } from '#platform/screen';
import { logger } from '#utils/environment';
import type { DeepLinkAction } from '#store/slices/navigationSlice';
import { toastService } from '#services/toastService';
import { t, type TranslationKey } from '#i18n';

const STALE_AFTER_MS = 5 * 60 * 1000;

const STALE_MESSAGE_KEY: Record<
  DeepLinkAction['type'],
  TranslationKey<'common'>
> = {
  join_home: 'joinLink.staleHome',
  join_list: 'joinLink.staleList',
  join_link: 'joinLink.staleLink',
};

/**
 * Replays the join link `useJoinLinkAuthGate` queued for a logged-out visitor
 * once they are signed in and past the verification, onboarding and sign-in
 * gates: a join screen pushed over a gate refuses an unverified address, and
 * its success lands on a tab that is not mounted yet. Token links (verify,
 * reset, invite) reach their screens through the linking config instead.
 */
export const useDeepLinkRouter = (): void => {
  const { toJoinHomeByCode, toJoinByShareCode, toJoinByLink } =
    useNavigationIntents();
  const isHydrated = useIsHydrated();
  // A person using the app without an account joins once they have signed in.
  const hasAccount = !!useAccountUser();
  const isInApp = useIsMainApp() && hasAccount;
  const pendingDeepLinkAction = usePendingDeepLinkAction();
  const clearPendingDeepLinkAction = useClearPendingDeepLinkAction();

  useEffect(() => {
    if (!isHydrated || !pendingDeepLinkAction) {
      return;
    }
    const action = pendingDeepLinkAction;

    if (Date.now() - action.timestamp > STALE_AFTER_MS) {
      logger.warn('Discarding stale deep link action', { action });
      toastService.warning(t(STALE_MESSAGE_KEY[action.type]));
      clearPendingDeepLinkAction();
      return;
    }

    if (!isInApp) {
      return;
    }

    logger.info('Processing pending deep link action', { action });
    switch (action.type) {
      case 'join_home':
        toJoinHomeByCode(action.code, action.landingListId);
        break;
      case 'join_list':
        toJoinByShareCode(action.code);
        break;
      case 'join_link':
        toJoinByLink(action.code);
        break;
    }
    clearPendingDeepLinkAction();
    // A link tapped since the install is the newer intent: one join screen.
    forgetInstallJoin();
  }, [
    isHydrated,
    pendingDeepLinkAction,
    isInApp,
    clearPendingDeepLinkAction,
    toJoinHomeByCode,
    toJoinByShareCode,
    toJoinByLink,
  ]);

  // An invite link carried through the install waits for the app, however
  // long sign-up takes; a link tapped since replaces it.
  const installJoin = usePendingInstallJoin();
  useEffect(() => {
    if (!isHydrated || !isInApp || pendingDeepLinkAction || !installJoin) {
      return;
    }
    forgetInstallJoin();
    if (installJoin.type === 'join_home') {
      toJoinHomeByCode(installJoin.code, installJoin.landingListId);
    } else {
      toJoinByShareCode(installJoin.code);
    }
  }, [
    isHydrated,
    isInApp,
    pendingDeepLinkAction,
    installJoin,
    toJoinHomeByCode,
    toJoinByShareCode,
  ]);
};
