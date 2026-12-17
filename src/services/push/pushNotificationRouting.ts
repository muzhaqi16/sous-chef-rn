/**
 * Deep-link routing for a tapped push, platform-agnostic. Uses the imperative
 * NavigationService because a background/killed launch has no React tree to read
 * a navigation hook from. Where it leads is `notificationDestination`'s, which
 * the notification list asks too.
 */

import { addDaysToKey, type DaySpan } from '#domain/dateKey';
import { isDateKey } from '#utils/dateUtils';
import NavigationService from '#services/NavigationService';
import { noteOpenedFromPush } from '#features/notifications/store/notificationAccessors';
import {
  notificationDestination,
  notificationDestinationAction,
} from './notificationDestination';

// FCM/Notifee payloads are flat string maps. Routing keys off `type`,
// `category` and `notificationId`, and a weekly digest's days off its period.
export interface NotificationTapData {
  type?: string;
  category?: string;
  notificationId?: string;
  periodStart?: string;
  periodEnd?: string;
}

/** A weekly digest's days. The push's `periodEnd` is the day after its last. */
const weekOf = ({
  periodStart,
  periodEnd,
}: NotificationTapData): DaySpan | null =>
  periodStart && periodEnd && isDateKey(periodStart) && isDateKey(periodEnd)
    ? { startsOn: periodStart, endsOn: addDaysToKey(periodEnd, -1) }
    : null;

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const readTapData = (
  data: NotificationTapData | Record<string, unknown> | null | undefined,
): NotificationTapData =>
  data
    ? {
        type: textOf(data.type),
        category: textOf(data.category),
        notificationId: textOf(data.notificationId),
        periodStart: textOf(data.periodStart),
        periodEnd: textOf(data.periodEnd),
      }
    : {};

export const routeNotificationTap = (
  data: NotificationTapData | Record<string, unknown> | null | undefined,
): void => {
  const tapped = readTapData(data);
  const { type, category, notificationId } = tapped;
  // A push naming its row marks that row read once the signed-in app is there;
  // a summary push names no row and leaves its rows as they are.
  if (category && notificationId) {
    noteOpenedFromPush(notificationId);
  }

  NavigationService.dispatch(
    notificationDestinationAction(
      notificationDestination({
        type,
        category,
        id: category ? notificationId : undefined,
        week: weekOf(tapped),
      }),
    ),
  );
};
