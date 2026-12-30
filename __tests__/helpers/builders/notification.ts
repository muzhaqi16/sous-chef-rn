/**
 * The account's notifications in the app's terms. A test states only what it
 * turns on: a notification is an unread low-stock alert about rice, sent at
 * `SENT_AT`, in the pantry group at normal priority, worded by the app, about
 * no stack or source. Every other field is the server's, completed
 * from the SDL. The feed reads as whole once the account does (`anAccount`).
 */
import type {
  NotificationData,
  NotificationPriority,
  NotificationType,
} from '#features/notifications/domain/notification';
import type { NotificationCategory } from '#features/notifications/domain/notificationCategory';
import {
  NOTIFICATION_TABLE,
  type NotificationRow,
} from '#entities/account/accountRows.generated';
import { notificationsArrived } from '#entities/account/notificationArrivals';
import type { NotificationSourceType } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { landListSeed } from '../scopeRowSeed';
import type { Seed } from './seed';

const SENT_AT = '2026-01-05T12:00:00.000Z';

/** A payload the server states; an unknown one has no type in the SDL. */
export type StatedNotificationData = Exclude<
  NotificationData,
  { kind: 'unknown' | 'lowStock' }
>;

const TYPENAME_OF: Record<
  StatedNotificationData['kind'],
  NotificationRow['data']['__typename']
> = {
  accountWarning: 'AccountWarningNotificationData',
  authored: 'AuthoredNotificationData',
  collaborationAccepted: 'CollaborationAcceptedNotificationData',
  collaborationDeclined: 'CollaborationDeclinedNotificationData',
  collaborationInvite: 'CollaborationInviteNotificationData',
  collaboratorPermissionsUpdated:
    'CollaboratorPermissionsUpdatedNotificationData',
  collaboratorRemoved: 'CollaboratorRemovedNotificationData',
  collaboratorRoleChanged: 'CollaboratorRoleChangedNotificationData',
  cookingReminder: 'CookingReminderNotificationData',
  expiryDigest: 'ExpiryDigestNotificationData',
  expiryReminder: 'ExpiryReminderNotificationData',
  homeInvitation: 'HomeInvitationNotificationData',
  listReminder: 'ListReminderNotificationData',
  listUpdated: 'ListUpdatedNotificationData',
  mealPlanReminder: 'MealPlanReminderNotificationData',
  monthlyReport: 'MonthlyReportNotificationData',
  pantryChange: 'PantryChangeNotificationData',
  pantryWeeklyDigest: 'PantryWeeklyDigestNotificationData',
  recipeRecommendations: 'RecipeRecommendationsNotificationData',
  runningLow: 'RunningLowNotificationData',
  sharedListChanged: 'SharedListChangedNotificationData',
  test: 'TestNotificationData',
};

/** A reminder of the day's meals, each naming the planned meal it is. */
interface MealPlanReminderSeed {
  kind: 'mealPlanReminder';
  mealCount: number;
  meals: readonly { name: string; mealPlanItemId: string }[];
}

/** A low-stock alert; one stating no amount is older than its unit. */
interface LowStockSeed {
  kind: 'lowStock';
  itemName: string;
  currentAmount?: { value: number; unitId: string };
}

type SeededNotificationData =
  | StatedNotificationData
  | MealPlanReminderSeed
  | LowStockSeed;

/**
 * The payload as the server states it: a low stock's amount by its unit's id, a
 * recommended recipe's share and a digest's days under the server's names.
 */
const statedPayload = (data: SeededNotificationData) => {
  if (data.kind === 'lowStock') {
    const { itemName, currentAmount = null } = data;
    return {
      __typename: 'LowStockNotificationData',
      itemName,
      currentAmount,
    };
  }
  if (data.kind === 'recipeRecommendations') {
    const { kind, recipes, ...fields } = data;
    return {
      __typename: TYPENAME_OF[kind],
      ...fields,
      recipes: recipes.map(({ matchPercentage, ...recipe }) => ({
        ...recipe,
        coveragePercent: matchPercentage,
      })),
    };
  }
  if (data.kind === 'pantryWeeklyDigest') {
    const { kind, week, ...fields } = data;
    return {
      __typename: TYPENAME_OF[kind],
      ...fields,
      periodStartsOn: week.startsOn,
      periodEndsOn: week.endsOn,
    };
  }
  const { kind, ...fields } = data;
  return { __typename: TYPENAME_OF[kind], ...fields };
};

export interface NotificationSeed {
  id: string;
  type?: NotificationType;
  category?: NotificationCategory;
  priority?: NotificationPriority;
  data?: SeededNotificationData;
  sentAt?: string;
  read?: boolean;
  /** The words a person wrote, shown as written. */
  authored?: { title: string; message: string };
  /** The server's English on one the app words itself; never shown. */
  serverWords?: { title: string; message: string };
  /** What it is about, for an invite the invite. */
  sourceId?: string | null;
  /** Which model `sourceId` is an id of. */
  sourceType?: NotificationSourceType | null;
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
    kind: 'lowStock',
    itemName: 'Rice',
    currentAmount: { value: 2, unitId: 'unit-pc' },
  },
  sentAt = SENT_AT,
  read = false,
  authored,
  serverWords,
  sourceId = null,
  sourceType = null,
  pantryItemId = null,
  arrived = false,
}: NotificationSeed): Seed => ({
  land() {
    landListSeed({
      __typename: 'Notification',
      id,
      type,
      notificationCategory: category,
      priority,
      data: statedPayload(data),
      sentAt,
      status: read ? 'READ' : 'SENT',
      readAt: read ? sentAt : null,
      isAuthoredContent: !!authored,
      title: authored?.title ?? serverWords?.title ?? null,
      message: authored?.message ?? serverWords?.message ?? null,
      sourceId,
      sourceType,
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
