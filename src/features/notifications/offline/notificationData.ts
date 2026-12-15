/**
 * The account's notifications as the app reads them: its rows mapped to the
 * notification feature's `Notification`.
 */
import { desc, eq } from 'drizzle-orm';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useAccountHeld } from '#entities/account/accountRow';
import {
  NOTIFICATION_TABLE,
  notificationRows,
  type NotificationRow,
} from '#entities/account/accountRows.generated';
import { onNotificationsArrived as onRowsArrived } from '#entities/account/notificationArrivals';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { heldRow, useRow } from '#replica/useRow';
import {
  authoredDetails,
  notificationAction,
  reminderStackIds,
  type Notification,
  type NotificationData,
} from '#features/notifications/domain/notification';
import type { NotificationCategory } from '#features/notifications/domain/notificationCategory';
import { unknownMember } from '#utils/closedEnum';
import { UNREAD_STATUSES } from './unreadStatuses';

const names = (named: readonly { readonly name: string }[]) =>
  named.map(({ name }) => ({ name }));

const dataOf = (data: NotificationRow['data']): NotificationData => {
  switch (data.__typename) {
    case 'AccountWarningNotificationData':
      return { kind: 'accountWarning' };
    case 'AuthoredNotificationData':
      return { kind: 'authored', details: data.details };
    case 'CollaborationAcceptedNotificationData':
      return {
        kind: 'collaborationAccepted',
        accepterName: data.accepterName,
        listName: data.listName,
      };
    case 'CollaborationDeclinedNotificationData':
      return {
        kind: 'collaborationDeclined',
        declinerName: data.declinerName,
        listName: data.listName,
      };
    case 'CollaborationInviteNotificationData':
      return {
        kind: 'collaborationInvite',
        inviteId: data.inviteId,
        inviterName: data.inviterName,
        listName: data.listName,
        token: data.token,
      };
    case 'CollaboratorPermissionsUpdatedNotificationData':
      return {
        kind: 'collaboratorPermissionsUpdated',
        changerName: data.changerName,
        listNameIfKnown: data.listNameIfKnown,
      };
    case 'CollaboratorRemovedNotificationData':
      return {
        kind: 'collaboratorRemoved',
        listNameIfKnown: data.listNameIfKnown,
        removerName: data.removerName,
      };
    case 'CollaboratorRoleChangedNotificationData':
      return {
        kind: 'collaboratorRoleChanged',
        changerName: data.changerName,
        listNameIfKnown: data.listNameIfKnown,
        newRole: data.newRole,
        previousRole: data.previousRole,
      };
    case 'CookingReminderNotificationData':
      return {
        kind: 'cookingReminder',
        mealTime: data.mealTime,
        recipeName: data.recipeName,
      };
    case 'ExpiryDigestNotificationData':
      return {
        kind: 'expiryDigest',
        itemCount: data.itemCount,
        items: data.items.map(({ expiryKind, name, pantryItemId }) => ({
          expiryKind,
          name,
          pantryItemId,
        })),
      };
    case 'ExpiryReminderNotificationData':
      return {
        kind: 'expiryReminder',
        batchAddedAt: data.batchAddedAt,
        batchOpenedAt: data.batchOpenedAt,
        daysUntilExpiry: data.daysUntilExpiry,
        expiresOn: data.expiresOn,
        isMultiBatch: data.isMultiBatch,
        itemName: data.itemName,
      };
    case 'HomeInvitationNotificationData':
      return {
        kind: 'homeInvitation',
        homeName: data.homeName,
        inviteId: data.inviteId,
        inviterName: data.inviterName,
        token: data.token,
      };
    case 'ListReminderNotificationData':
      return {
        kind: 'listReminder',
        itemCount: data.itemCount,
        listName: data.listName,
      };
    case 'ListUpdatedNotificationData':
      return {
        kind: 'listUpdated',
        eventType: data.eventType,
        listName: data.listName,
      };
    case 'LowStockNotificationData':
      return {
        kind: 'lowStock',
        ...(data.currentAmount && {
          currentQuantity: data.currentAmount.value,
        }),
        itemName: data.itemName,
      };
    case 'MealPlanReminderNotificationData':
      return {
        kind: 'mealPlanReminder',
        mealCount: data.mealCount,
        meals: names(data.meals),
      };
    case 'MonthlyReportNotificationData':
      return {
        kind: 'monthlyReport',
        purchaseCount: data.purchaseCount,
        recipesCooked: data.recipesCooked,
        wastedItemCount: data.wastedItemCount,
      };
    case 'PantryChangeNotificationData':
      return {
        kind: 'pantryChange',
        actorNames: data.actorNames,
        itemCount: data.itemCount,
        items: names(data.items),
        pantryName: data.pantryName,
      };
    case 'PantryWeeklyDigestNotificationData':
      return {
        kind: 'pantryWeeklyDigest',
        itemsAdded: data.itemsAdded,
        itemsExpiringSoon: data.itemsExpiringSoon,
        itemsUsed: data.itemsUsed,
        itemsWasted: data.itemsWasted,
      };
    case 'RecipeRecommendationsNotificationData':
      return {
        kind: 'recipeRecommendations',
        recipeCount: data.recipeCount,
        recipes: data.recipes.map(({ coveragePercent, name, recipeId }) => ({
          matchPercentage: coveragePercent,
          name,
          recipeId,
        })),
      };
    case 'RunningLowNotificationData':
      return {
        kind: 'runningLow',
        itemCount: data.itemCount,
        items: names(data.items),
      };
    case 'SharedListChangedNotificationData':
      return {
        kind: 'sharedListChanged',
        actorNames: data.actorNames,
        listName: data.listName,
      };
    case 'TestNotificationData':
      return { kind: 'test', requestedAt: data.requestedAt };
    default:
      unknownMember(data, 'notification payload');
      return { kind: 'unknown' };
  }
};

const toNotification = (row: NotificationRow): Notification => {
  const data = dataOf(row.data);
  return {
    id: row.id,
    type: row.type,
    notificationCategory: row.notificationCategory ?? 'SYSTEM',
    priority: row.priority,
    isAuthoredContent: row.isAuthoredContent,
    title: row.title,
    message: row.message,
    data,
    isTest: data.kind === 'test',
    details: authoredDetails(data),
    sentAt: row.sentAt,
    sourceId: row.sourceId,
    pantryItemId: row.pantryItemId,
    isRead: !UNREAD_STATUSES.includes(row.status),
    action: notificationAction(
      row.type,
      reminderStackIds({ data, pantryItemId: row.pantryItemId }),
    ),
  };
};

const readFeed = (
  store: RowStore,
  category: NotificationCategory | null,
  previous: MappedRows<Notification> | undefined,
): MappedRows<Notification> =>
  mapRows(
    rowDb(store)
      .select()
      .from(notificationRows)
      .where(
        category
          ? eq(notificationRows.notificationCategory, category)
          : undefined,
      )
      .orderBy(desc(notificationRows.sentAt))
      .all(),
    previous,
    toNotification,
  );

/**
 * The notifications the device holds, newest first; a category narrows them.
 * The device holds every one the server keeps once `held`.
 */
export function useNotificationFeed(category: NotificationCategory | null): {
  readonly notifications: readonly Notification[];
  readonly held: boolean;
} {
  const feed = useTableRead<MappedRows<Notification>>(
    heldReplica(),
    NOTIFICATION_TABLE.name,
    `feed:${category ?? 'all'}`,
    (store, previous) => readFeed(store, category, previous),
    NO_MAPPED_ROWS,
  );
  return { notifications: feed.values, held: useAccountHeld() };
}

/** Asks the account's feed for what the device does not hold yet. */
export const readFeedAgain = (): void => {
  feedEngine.retry();
};

/** One notification the device holds, live; null when it holds none. */
export function useHeldNotification(id: string): Notification | null {
  const row = useRow(NOTIFICATION_TABLE, id);
  return row ? toNotification(row) : null;
}

/** A notification as the device holds it now, outside React. */
export const heldNotificationNow = (id: string): Notification | null => {
  const row = heldRow(NOTIFICATION_TABLE, id);
  return row ? toNotification(row) : null;
};

/**
 * Hears of the notifications a live pull brought. A full read, at sign-in or
 * after a gap, reports none.
 */
export const onNotificationsArrived = (
  listener: (arrived: readonly Notification[]) => void,
): (() => void) =>
  onRowsArrived(rows => {
    listener(rows.map(toNotification));
  });
