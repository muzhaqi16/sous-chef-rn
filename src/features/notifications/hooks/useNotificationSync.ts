/**
 * The notification actions, each a write over the account's notification rows:
 * one made offline shows at once and replays (all are idempotent server-side),
 * and the badge, a count over the same rows, moves with it.
 */

import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { isGoneCode } from '#apollo/utils/settleMutation';
import { heldReplica } from '#replica/heldReplica';
import { alertService } from '#services/alertService';
import { useTranslation } from '#i18n';
import {
  bulkDeleteNotificationsWrite,
  deleteNotificationWrite,
  dropGoneNotification,
  heldNotification,
  markAllNotificationsAsReadWrite,
  markNotificationAsReadWrite,
} from '#features/notifications/offline/localWrites';
import { UNREAD_STATUSES } from '#features/notifications/utils/unreadStatuses';
import { unreadNotificationCount } from './useUnreadNotificationCount';

export function useNotificationSync() {
  const { t } = useTranslation();
  const markRead = useLocalWrite(markNotificationAsReadWrite, {
    fallback: t('notifications.actionFailed'),
    present: 'none',
  });
  const remove = useLocalWrite(deleteNotificationWrite, {
    fallback: t('notifications.deleteFailed'),
    removal: true,
  });
  const markAllRead = useLocalWrite(markAllNotificationsAsReadWrite, {
    fallback: t('notifications.actionFailed'),
  });
  const removeMultiple = useLocalWrite(bulkDeleteNotificationsWrite, {
    fallback: t('notifications.deleteFailed'),
    removal: true,
  });

  const syncMarkAsRead = async (id: string) => {
    // A push can open one the device does not hold yet, which the answer
    // lands; only a row held as read is left alone.
    const held = heldNotification(id);
    if (held && !UNREAD_STATUSES.includes(held.status)) return;

    const { failure } = await markRead.send(
      { input: { id } },
      { now: new Date().toISOString() },
    );
    if (!failure) return;
    // Deleted on another device: only the row is left to go.
    if (isGoneCode(failure.code)) {
      dropGoneNotification(id);
      return;
    }
    alertService.alert(failure.title, failure.body);
  };

  const syncDelete = async (id: string) => {
    await remove.send({ input: { id } });
  };

  const syncMarkAllAsRead = async () => {
    const store = heldReplica();
    if (!store || !unreadNotificationCount(store)) return;

    await markAllRead.send({}, { now: new Date().toISOString() });
  };

  /**
   * "Clear read" — delete the already-read notifications, leaving unread ones.
   * Every removed notification is read, so the unread badge is untouched.
   */
  const syncClearRead = async (ids: string[]) => {
    if (ids.length === 0) return;

    await removeMultiple.send({ input: { ids } });
  };

  return {
    syncMarkAsRead,
    syncDelete,
    syncMarkAllAsRead,
    syncClearRead,
  };
}
