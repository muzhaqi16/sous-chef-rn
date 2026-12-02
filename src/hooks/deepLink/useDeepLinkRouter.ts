import { useEffect } from 'react';
import { useAppStore, useIsHydrated } from '#store/useAppStore';
import { useInstallReferralStore } from '#store/installReferralStore';
import { useIsMainApp } from '#hooks/navigation/useNavigationGuards';
import { useNavigationIntents } from '#platform/screen';
import { logger } from '#utils/environment';
import type { DeepLinkAction } from '#store/slices/navigationSlice';
import { toastService } from '#services/toastService';
import { t, type TranslationKey } from '#i18n';

const STALE_AFTER_MS = 5 * 60 * 1000;

const STALE_MESSAGE_KEY: Record<DeepLinkAction['type'], TranslationKey> = {
  join_home: 'joinLink.staleHome',
  join_list: 'joinLink.staleList',
};

/**
 * Replays the join link `useJoinLinkAuthGate` queued for a logged-out visitor
 * once they are signed in and past the verification, onboarding and sign-in
 * gates: a join screen pushed over a gate refuses an unverified address, and
 * its success lands on a tab that is not mounted yet. Token links (verify,
 * reset, invite) reach their screens through the linking config instead.
 */
export const useDeepLinkRouter = (): void => {
  const { toJoinHomeByCode, toJoinByShareCode } = useNavigationIntents();
  const isHydrated = useIsHydrated();
  const isInApp = useIsMainApp();
  const pendingDeepLinkAction = useAppStore(
    state => state.pendingDeepLinkAction,
  );
  const clearPendingDeepLinkAction = useAppStore(
    state => state.clearPendingDeepLinkAction,
  );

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
    if (action.type === 'join_home') {
      toJoinHomeByCode(action.code, action.landingListId);
    } else {
      toJoinByShareCode(action.code);
    }
    clearPendingDeepLinkAction();
    // A link tapped since the install is the newer intent: one join screen.
    useInstallReferralStore.getState().clearPendingJoin();
  }, [
    isHydrated,
    pendingDeepLinkAction,
    isInApp,
    clearPendingDeepLinkAction,
    toJoinHomeByCode,
    toJoinByShareCode,
  ]);

  // An invite link carried through the install waits for the app, however
  // long sign-up takes; a link tapped since replaces it.
  const installJoin = useInstallReferralStore(state => state.pendingJoin);
  useEffect(() => {
    if (!isHydrated || !isInApp || pendingDeepLinkAction || !installJoin) {
      return;
    }
    useInstallReferralStore.getState().clearPendingJoin();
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
