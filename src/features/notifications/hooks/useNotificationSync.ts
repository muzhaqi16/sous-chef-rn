/**
 * The notification actions, each a write over the account's notification rows:
 * one made offline shows at once and replays (all are idempotent server-side),
 * and the badge, a count over the same rows, moves with it.
 */

import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { isGoneCode } from '#apollo/utils/settleMutation';
import { alertService } from '#services/alertService';
import { useTranslation } from '#i18n';
import {
  bulkDeleteNotificationsWrite,
  deleteNotificationWrite,
  dropGoneNotification,
  markAllNotificationsAsReadWrite,
  markNotificationAsReadWrite,
} from '#features/notifications/offline/localWrites';
import { heldNotificationNow } from '#features/notifications/offline/notificationData';
import { unreadCountNow } from '#features/notifications/offline/unreadCount';
import { chunked } from '#utils/chunked';

/** The API's cap on the notifications one delete names: more go in several. */
const IDS_PER_CLEAR = 100;

export function useNotificationSync() {
  const { t } = useTranslation('notifications');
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

  const markSeenRead = async (id: string, sentAt: string | undefined) => {
    const { failure } = await markRead.send(
      { input: { id, sentAt } },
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

  /** Marks read the copy the person saw: one updated since stays unread. */
  const syncMarkAsRead = async (id: string) => {
    const held = heldNotificationNow(id);
    if (!held?.isRead) await markSeenRead(id, held?.sentAt);
  };

  /**
   * Its push may be newer than the copy held, if one is, so it is read as it
   * now stands, whatever that copy says.
   */
  const syncMarkPushOpenedRead = (id: string) => markSeenRead(id, undefined);

  const syncDelete = async (id: string) => {
    await remove.send({
      input: { id, sentAt: heldNotificationNow(id)?.sentAt },
    });
  };

  const syncMarkAllAsRead = async () => {
    if (!unreadCountNow()) return;

    await markAllRead.send({}, { now: new Date().toISOString() });
  };

  /**
   * "Clear read" — delete the already-read notifications, leaving unread ones.
   * Every removed notification is read, so the unread badge is untouched.
   */
  const syncClearRead = async (ids: string[]) => {
    for (const chunk of chunked(ids, IDS_PER_CLEAR)) {
      const { status } = await removeMultiple.send({ input: { ids: chunk } });
      if (status === 'failed') return;
    }
  };

  return {
    syncMarkAsRead,
    syncMarkPushOpenedRead,
    syncDelete,
    syncMarkAllAsRead,
    syncClearRead,
  };
}
