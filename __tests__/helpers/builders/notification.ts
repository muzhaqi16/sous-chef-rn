/**
 * The account's notifications in the app's terms. A test states only what it
 * turns on: a notification is an unread low-stock alert about rice, sent at
 * `SENT_AT`, in the pantry group at normal priority, worded by the app, about
 * no stack or source. Every other field is the server's, completed
 * from the SDL. The feed reads as whole once the account does (`anAccount`).
 */
import type {
  NotificationCategory,
  NotificationData,
  NotificationPriority,
  NotificationType,
} from '#features/notifications/domain/notification';
import { NOTIFICATION_TABLE } from '#entities/user/accountRows.generated';
import { notificationsArrived } from '#entities/user/notificationArrivals';
import { heldReplica } from '#replica/heldReplica';
import { landListSeed } from '../apolloMockProvider';
import type { Seed } from './seed';

const SENT_AT = '2026-01-05T12:00:00.000Z';

export interface NotificationSeed {
  id: string;
  type?: NotificationType;
  category?: NotificationCategory;
  priority?: NotificationPriority;
  data?: NotificationData;
  sentAt?: string;
  read?: boolean;
  /** The words a person wrote, shown as written. */
  authored?: { title: string; message: string };
  /** The server's English on one the app words itself; never shown. */
  serverWords?: { title: string; message: string };
  /** What it is about, for an invite the invite. */
  sourceId?: string | null;
  /** The pantry stack the server names for it. */
  pantryItemId?: string | null;
  /** Brought by a live pull, so what listens for arrivals hears of it. */
  arrived?: boolean;
}

/**
 * A notification the device holds whole. Landed again, it is the server's
 * newer copy, as a read on another device reaches this one.
 */
export const aNotification = ({
  id,
  type = 'LOW_STOCK',
  category = 'PANTRY',
  priority = 'NORMAL',
  data = {
    __typename: 'LowStockNotificationData',
    itemName: 'Rice',
    currentQuantity: 2,
  },
  sentAt = SENT_AT,
  read = false,
  authored,
  serverWords,
  sourceId = null,
  pantryItemId = null,
  arrived = false,
}: NotificationSeed): Seed => ({
  land() {
    landListSeed({
      __typename: 'Notification',
      id,
      type,
      category,
      priority,
      data,
      sentAt,
      status: read ? 'READ' : 'SENT',
      readAt: read ? sentAt : null,
      isAuthoredContent: !!authored,
      title: authored?.title ?? serverWords?.title ?? null,
      message: authored?.message ?? serverWords?.message ?? null,
      sourceId,
      pantryItemId,
      expiresAt: null,
      actionUrl: null,
    });
    const store = heldReplica();
    if (arrived && store) {
      notificationsArrived(store, [{ table: NOTIFICATION_TABLE.name, id }]);
    }
  },
});
