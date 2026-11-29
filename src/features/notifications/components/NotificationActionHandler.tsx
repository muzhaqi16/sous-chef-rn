import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { StockCheckSheet } from '#features/pantry/ui/StockCheckSheet';
import { InvitationAcceptanceModal } from './InvitationAcceptanceModal';
import type { InvitationData } from '#features/notifications/types';
import type { DisplayNotification as NotificationItem } from '#features/notifications/utils/toDisplayNotification';
import { reminderStackIds } from '#features/notifications/utils/notificationHelpers';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useAppStore } from '#store/useAppStore';
import { useNotificationActionData } from '#features/notifications/hooks/useNotificationActionData';
import { firstNonBlank } from '#utils/firstNonBlank';

/** What answering an invite reads from its notification; null for any other. */
const readInvite = (data: NotificationItem['data']) => {
  if (data?.__typename === 'HomeInvitationNotificationData') {
    return { ...data, entityName: data.homeName };
  }
  if (data?.__typename === 'CollaborationInviteNotificationData') {
    return { ...data, entityName: data.listName };
  }
  return null;
};

interface NotificationActionHandlerProps {
  children: (props: {
    showInvitationModal: (notification: NotificationItem) => void;
    handleNotificationAction: (notification: NotificationItem) => void;
    openReminder: (notification: NotificationItem) => void;
  }) => React.ReactElement;
}

export const NotificationActionHandler: React.FC<
  NotificationActionHandlerProps
> = ({ children }) => {
  const { t } = useTranslation();
  const [invitationModalVisible, setInvitationModalVisible] = useState(false);
  const [currentInvitation, setCurrentInvitation] =
    useState<InvitationData | null>(null);
  const [currentNotificationId, setCurrentNotificationId] = useState<
    string | null
  >(null);

  // The stacks a reminder named, kept while its check closes.
  const [reminderStacks, setReminderStacks] = useState<readonly string[]>([]);
  const [reminderOpen, setReminderOpen] = useState(false);
  const {
    toPantryMain,
    toPantryItemDetail,
    toShoppingListMain,
    toNotifications,
  } = useAppNavigation();
  const stockCheckOn = useFeatureFlag('pantryTrackingFoundation');
  const setHomeAndPantry = useAppStore(state => state.setHomeAndPantry);
  const { removeNotification } = useNotificationActionData();
  const showInvitationModal = (notification: NotificationItem) => {
    if (
      notification.actionType === 'ACCEPT_HOME_INVITE' ||
      notification.actionType === 'ACCEPT_SHOPPING_LIST_INVITE'
    ) {
      const invitationType =
        notification.actionType === 'ACCEPT_HOME_INVITE'
          ? 'HOME_INVITE'
          : 'SHOPPING_LIST_INVITE';

      const invite = readInvite(notification.data);
      const invitation: InvitationData = {
        type: invitationType,
        // The server's source correlation names the invite; the notification's
        // own data names it for one minted before the source fields existed.
        id: firstNonBlank(notification.sourceId, invite?.inviteId) ?? '',
        inviteId: invite?.inviteId,
        inviterName: invite?.inviterName,
        entityName: invite?.entityName ?? '',
        token: invite?.token,
        data: notification.data,
      };

      setCurrentInvitation(invitation);
      setCurrentNotificationId(notification.id);
      setInvitationModalVisible(true);
    }
  };

  /**
   * A reminder opens the stock check of the stacks it names. With stock checks
   * off it opens the one stack it names, or the pantry for several.
   */
  const openReminder = (notification: NotificationItem) => {
    const stacks = reminderStackIds(notification);
    const [only, ...more] = stacks;
    if (!only) return;
    if (!stockCheckOn) {
      if (more.length === 0) toPantryItemDetail({ itemId: only });
      else toPantryMain();
      return;
    }
    setReminderStacks(stacks);
    setReminderOpen(true);
  };

  const handleNotificationAction = (notification: NotificationItem) => {
    if (!notification.requiresAction || !notification.actionType) {
      return;
    }

    switch (notification.actionType) {
      case 'ACCEPT_HOME_INVITE':
      case 'ACCEPT_SHOPPING_LIST_INVITE':
        showInvitationModal(notification);
        break;

      case 'VIEW_EXPIRING_ITEMS':
        openReminder(notification);
        break;

      default:
        // Unknown action, show alert
        alertService.alert(
          t('notifications.actionRequiredTitle'),
          t('notifications.actionRequiredBody', {
            action: notification.actionType,
          }),
          [
            { text: t('labels.ok') },
            {
              text: t('notifications.goToNotifications'),
              onPress: () => {
                toNotifications();
              },
            },
          ],
        );
    }
  };

  const handleInvitationAccept = async (invitation: InvitationData) => {
    // Remove the notification so the user can't re-open the modal
    if (currentNotificationId) {
      removeNotification(currentNotificationId);
    }

    // Handle successful acceptance
    if (invitation.type === 'HOME_INVITE') {
      // Set the newly accepted home as selected
      const acceptedHomeId = invitation.acceptedHomeId;

      if (acceptedHomeId) {
        setHomeAndPantry(acceptedHomeId, null);

        // Defer navigation until idle to allow Zustand store update to propagate
        requestIdleCallback(() => {
          toPantryMain();
        });
      } else {
        toastService.success(
          t('toasts.welcomeToEntity', { name: invitation.entityName }),
        );
        toPantryMain();
      }
    } else {
      toastService.success(
        t('toasts.canCollaborateOn', { name: invitation.entityName }),
      );
      toShoppingListMain();
    }
  };

  const handleInvitationReject = () => {
    if (currentNotificationId) {
      removeNotification(currentNotificationId);
    }
  };

  const closeInvitationModal = () => {
    setInvitationModalVisible(false);
    setCurrentInvitation(null);
    setCurrentNotificationId(null);
  };

  return (
    <>
      {children({
        showInvitationModal,
        handleNotificationAction,
        openReminder,
      })}

      <InvitationAcceptanceModal
        visible={invitationModalVisible}
        invitation={currentInvitation}
        onClose={closeInvitationModal}
        onAccept={handleInvitationAccept}
        onReject={handleInvitationReject}
      />

      <StockCheckSheet
        visible={reminderOpen}
        pantryItemIds={reminderStacks}
        onDismiss={() => setReminderOpen(false)}
      />
    </>
  );
};
