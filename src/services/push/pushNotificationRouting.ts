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
import { heldNotificationRecipesNow } from '#features/notifications/offline/notificationRecipes';
import {
  notificationDestination,
  notificationDestinationActions,
} from './notificationDestination';

// FCM/Notifee payloads are flat string maps. Routing keys off `type`,
// `category` and `notificationId`, a weekly digest's days off its period, and
// a planned meal's recipe off its source.
export interface NotificationTapData {
  type?: string;
  category?: string;
  notificationId?: string;
  periodStart?: string;
  periodEnd?: string;
  sourceType?: string;
  sourceId?: string;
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
        sourceType: textOf(data.sourceType),
        sourceId: textOf(data.sourceId),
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

  const id = category ? notificationId : undefined;
  NavigationService.dispatch(
    ...notificationDestinationActions(
      notificationDestination({
        type,
        category,
        id,
        week: weekOf(tapped),
        recipeIds: heldNotificationRecipesNow(id, {
          type: tapped.sourceType,
          id: tapped.sourceId,
        }),
      }),
    ),
  );
};
