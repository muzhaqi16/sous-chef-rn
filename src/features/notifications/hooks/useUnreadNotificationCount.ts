/**
 * The unread badge count (`me.notificationSummary`). Asks nothing on mount:
 * the feed queries, which a resync re-asks, and every write's payload keep it
 * current.
 */
import { useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { NotificationSummaryDocument } from '#features/notifications/graphql/notifications.generated';

export function useUnreadNotificationCount(): number {
  const { data, error } = useQuery(NotificationSummaryDocument, {
    fetchPolicy: 'cache-only',
  });
  useApolloErrorLogger(NotificationSummaryDocument, error);
  return data?.me?.notificationSummary?.unreadCount ?? 0;
}
