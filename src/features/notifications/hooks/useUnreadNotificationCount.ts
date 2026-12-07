import { useHeldUnreadCount } from '#features/notifications/offline/unreadCount';

/** The unread badge; 0, drawing nothing, until the notifications are held. */
export function useUnreadNotificationCount(): number {
  return useHeldUnreadCount() ?? 0;
}
