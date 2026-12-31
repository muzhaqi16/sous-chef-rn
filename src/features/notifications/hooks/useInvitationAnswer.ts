import { useState } from 'react';
import {
  useInvitationActions,
  type InvitationFailure,
} from '#features/notifications/hooks/useInvitationActions';
import type { InvitationData } from '#features/notifications/types';
import { getNotificationCopy } from '#features/notifications/utils/notificationHelpers';
import { useToday } from '#hooks/app/useToday';
import { useVerifiedEmailGate } from '#hooks/auth/useEmailVerification';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { toastService } from '#services/toastService';
import { executeAsyncWithCleanup } from '#utils/finallyHelpers';

export interface InvitationAnswerHandlers {
  /** The invitation is answered, or can't be from here. */
  onClose: () => void;
  onAccept?: (invitation: InvitationData) => void;
  onReject?: (invitation: InvitationData) => void;
}

/** An invitation in words, and its two answers, each told as it settles. */
export function useInvitationAnswer(
  invitation: InvitationData,
  { onClose, onAccept, onReject }: InvitationAnswerHandlers,
) {
  const { t } = useTranslation('notifications');
  const { requireVerifiedEmail } = useVerifiedEmailGate();
  const today = useToday();
  const [accepting, setAccepting] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const { token, acceptHome, acceptList, declineHome, declineList } =
    useInvitationActions(invitation);
  const isHome = invitation.type === 'HOME_INVITE';

  const reportFailure = (failure: InvitationFailure) => {
    onClose();
    // The invite stays PENDING for a reader signed in as somebody else, which
    // no retry fixes, so it is explained rather than toasted.
    if (failure.forAnotherAccount) {
      alertService.alert(failure.title, failure.body);
      return;
    }
    toastService.error(failure.body);
  };

  const accept = () => {
    if (!token) return;
    // The API refuses an accept from an unverified email; the gate says so and
    // offers the way to verify, with the invite still pending afterwards.
    if (!requireVerifiedEmail()) return;

    setAccepting(true);
    void executeAsyncWithCleanup(
      async () => {
        const outcome = isHome
          ? await acceptHome(token)
          : await acceptList(token);

        if (outcome.status === 'failed') {
          reportFailure(outcome.failure);
          return;
        }

        // The homeId travels with the invitation so the handler can select it.
        onAccept?.(
          outcome.acceptedHomeId
            ? { ...invitation, acceptedHomeId: outcome.acceptedHomeId }
            : invitation,
        );
        onClose();
      },
      () => setAccepting(false),
      () => {
        onClose();
        toastService.error(t('invitationAcceptance.acceptFailed'));
      },
    );
  };

  const reject = (heldToken: string) => {
    setRejecting(true);
    void executeAsyncWithCleanup(
      async () => {
        const outcome = isHome
          ? await declineHome(heldToken)
          : await declineList(heldToken);

        if (outcome.status === 'failed') {
          reportFailure(outcome.failure);
          return;
        }

        toastService.success(
          t('success.invitationDeclinedTo', {
            entityName: invitation.entityName,
          }),
        );
        onReject?.(invitation);
        onClose();
      },
      () => setRejecting(false),
      () => {
        onClose();
        toastService.error(t('invitationAcceptance.declineFailed'));
      },
    );
  };

  const copy = getNotificationCopy(
    {
      type: isHome ? 'HOME_INVITATION' : 'COLLABORATION_INVITE',
      data: invitation.data,
    },
    t,
    today,
  );

  return {
    isHome,
    title: copy.title,
    message: copy.message,
    /** False for a notification that carries no invite: it has nothing to send. */
    canAnswer: !!token,
    accepting,
    rejecting,
    accept,
    /** Declines once that is confirmed. */
    confirmReject: () =>
      alertService.alert(
        t('confirmations.declineInvitationTitle'),
        t('confirmations.declineInvitation', {
          entityName: invitation.entityName,
        }),
        destructiveConfirm(t('labels.decline'), () => {
          if (token) reject(token);
        }),
      ),
  };
}
