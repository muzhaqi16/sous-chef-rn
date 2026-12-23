import type { Notification } from '#features/notifications/domain/notification';
import { safeParseDate } from '#utils/dateUtils';
import type { Translate } from '#i18n/types';

export interface NotificationGroups {
  urgent: Notification[];
  today: Notification[];
  yesterday: Notification[];
  older: Notification[];
}

export const groupNotificationsByDate = (
  notifications: readonly Notification[],
): NotificationGroups => {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  const groups: NotificationGroups = {
    urgent: [],
    today: [],
    yesterday: [],
    older: [],
  };

  notifications.forEach(notification => {
    // Urgent notifications go to urgent group (both read and unread)
    if (notification.priority === 'URGENT') {
      groups.urgent.push(notification);
      return;
    }

    // Handle invalid dates safely
    const notificationDate = safeParseDate(notification.sentAt);
    if (!notificationDate) {
      // If we can't parse the date, put it in older group
      groups.older.push(notification);
      return;
    }

    if (notificationDate.toDateString() === today.toDateString()) {
      groups.today.push(notification);
    } else if (notificationDate.toDateString() === yesterday.toDateString()) {
      groups.yesterday.push(notification);
    } else {
      groups.older.push(notification);
    }
  });

  return groups;
};

/** A group header, or one notification under it. */
export type NotificationFeedRow =
  | { kind: 'header'; title: string }
  | { kind: 'item'; notification: Notification };

/**
 * The feed as ONE array, headers inlined. FlashList takes a flat list and tells
 * the two apart by `getItemType`, which is also what keeps a header out of the
 * row recycling pool.
 */
export const createNotificationFeedRows = (
  groups: NotificationGroups,
  translate: Translate<'notifications'>,
): NotificationFeedRow[] =>
  [
    { title: translate('notificationGroups.urgent'), data: groups.urgent },
    { title: translate('labels.today'), data: groups.today },
    {
      title: translate('notificationGroups.yesterday'),
      data: groups.yesterday,
    },
    { title: translate('notificationGroups.older'), data: groups.older },
  ]
    .filter(section => section.data.length > 0)
    .flatMap((section): NotificationFeedRow[] => [
      { kind: 'header', title: section.title },
      ...section.data.map(
        (notification): NotificationFeedRow => ({
          kind: 'item',
          notification,
        }),
      ),
    ]);
