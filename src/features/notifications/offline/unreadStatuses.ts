import { NotificationStatus } from '#graphql/generated/schemaTypes';

/**
 * The statuses the server counts as unread. Listed positively: a status added
 * later reads as settled rather than inflating every badge.
 */
export const UNREAD_STATUSES: readonly NotificationStatus[] = [
  NotificationStatus.Pending,
  NotificationStatus.Sent,
];
