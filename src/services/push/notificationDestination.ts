import {
  CommonActions,
  StackActions,
  type NavigationAction,
  type RootParamList,
} from '@react-navigation/native';
import type { DaySpan } from '#domain/dateKey';
import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';
import type { NotificationType } from '#features/notifications/domain/notification';
import { rootNavigate } from '#navigation/rootNavigate';

/** Where tapping a notification leads: the same from a push as from the list. */
export type NotificationDestination =
  | { kind: 'feature'; tab: string; screen: string }
  | { kind: 'pantryWeek'; week: DaySpan | null }
  | { kind: 'detail'; id: string }
  | { kind: 'feed' };

/** A type as a push spells it: a server newer than this build can name another. */
const isType = (
  type: string | null | undefined,
  expected: NotificationType,
): boolean => type === expected;

/**
 * The weekly digest opens the week it sums up. Any other whose category a
 * feature claims opens that feature's screen; the rest open the notification's
 * own detail when its id is known, else the feed: a summary push stands for
 * several and names no one notification.
 */
export function notificationDestination({
  type,
  category,
  id,
  week,
}: {
  type: string | null | undefined;
  category: string | null | undefined;
  id: string | null | undefined;
  /** The days a weekly digest sums up, when it states them. */
  week: DaySpan | null;
}): NotificationDestination {
  if (isType(type, 'WEEKLY_DIGEST')) return { kind: 'pantryWeek', week };
  const route = STATIC_FEATURE_REGISTRY.find(
    feature => feature.pushRoute?.category === category?.toUpperCase(),
  )?.pushRoute;
  if (route) return { kind: 'feature', tab: route.tab, screen: route.screen };
  return id ? { kind: 'detail', id } : { kind: 'feed' };
}

// The digest names no pantry, so the screen shows the one the app is on.
const pantryWeekParams = (
  week: DaySpan | null,
): RootParamList['PantryAnalytics'] => ({ dateRange: week ?? 'LAST_WEEK' });

/**
 * The one action that opens a destination, dispatched by a tapped push and by
 * the list. `pop` returns to a screen already open beneath instead of stacking
 * a second one. A feature's tab and screen are its manifest's strings, which
 * the navigator types cannot see; `HomeTabs.test.tsx` holds them to the
 * feature's tab.
 */
export function notificationDestinationAction(
  destination: NotificationDestination,
): NavigationAction {
  switch (destination.kind) {
    case 'feature':
      return CommonActions.navigate(
        'Home',
        { screen: destination.tab, params: { screen: destination.screen } },
        { pop: true },
      );
    case 'pantryWeek':
      // Pushed: one already open may be on another pantry or range.
      return StackActions.push(
        'PantryAnalytics',
        pantryWeekParams(destination.week),
      );
    case 'detail':
      return rootNavigate(
        'Notifications',
        { screen: 'NotificationDetail', params: { id: destination.id } },
        { pop: true },
      );
    case 'feed':
      return rootNavigate(
        'Notifications',
        { screen: 'NotificationList' },
        { pop: true },
      );
  }
}
