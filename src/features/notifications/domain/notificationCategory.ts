/** The group a notification is filtered and grouped under. */
export type NotificationCategory =
  | 'HOME'
  | 'PANTRY'
  | 'RECIPE'
  | 'SHOPPING'
  | 'SYSTEM';

export const NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
  'HOME',
  'PANTRY',
  'RECIPE',
  'SHOPPING',
  'SYSTEM',
];
