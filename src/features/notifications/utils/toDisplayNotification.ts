/**
 * Derives the on-screen fields the server does not send, as a notification's
 * row is read.
 */

import type {
  NotificationType,
  Priority,
} from '#graphql/generated/schemaTypes';
import { NotificationCategory } from '#graphql/generated/schemaTypes';
import {
  authoredDetails,
  getNotificationAction,
  reminderStackIds,
  isTestNotification,
} from '#features/notifications/utils/notificationHelpers';
import { UNREAD_STATUSES } from '#features/notifications/utils/unreadStatuses';
import type { NotificationRow } from '#entities/user/accountRows.generated';

/**
 * The server's fields plus the derived ones; nothing holds it. `title` and
 * `message` reach the screen only when `isAuthoredContent` says a person wrote
 * them; otherwise the words come from `getNotificationCopy` at render.
 */
export interface DisplayNotification {
  id: string;
  type: NotificationType;
  isAuthoredContent: boolean;
  title?: string | null;
  message?: string | null;
  category: NotificationCategory;
  priority: Priority;
  /** What the notification carries, typed; an authored row's and a test's included. */
  data: NotificationRow['data'];
  isTest: boolean;
  /** What an authored row's author attached below the message. */
  details: string | null;
  sentAt: string;
  expiresAt?: string | null;
  sourceId?: string | null;
  sourceType?: string | null;
  /**
   * The pantry stack the server names for this notification NOW: it follows a
   * merge, and null says there is none. Absent only on a notification built
   * before the field existed.
   */
  pantryItemId?: string | null;
  actionUrl?: string | null;
  readAt?: string | null;
  isRead: boolean;
  requiresAction: boolean;
  actionType?: string | null;
}

export function toDisplayNotification(n: NotificationRow): DisplayNotification {
  const type = n.type;
  const { requiresAction, actionType } = getNotificationAction(
    type,
    reminderStackIds(n),
  );

  return {
    id: n.id,
    type,
    isAuthoredContent: n.isAuthoredContent,
    title: n.title,
    message: n.message,
    category: n.category ?? NotificationCategory.System,
    priority: n.priority,
    data: n.data,
    isTest: isTestNotification(n.data),
    details: authoredDetails(n.data),
    sentAt: n.sentAt,
    expiresAt: n.expiresAt,
    sourceId: n.sourceId,
    sourceType: n.sourceType,
    pantryItemId: n.pantryItemId,
    actionUrl: n.actionUrl,
    readAt: n.readAt,
    isRead: !UNREAD_STATUSES.includes(n.status),
    requiresAction,
    actionType,
  };
}
