/**
 * Tray copy for a delivered push, in the reader's language. A push arrives as
 * a flat map of strings, so the coercion to `getNotificationCopy`'s typed data
 * lives here; the wording stays in the one copy builder the in-app feed uses.
 */

import {
  CollaboratorRole,
  ExpiryKind,
  NotificationType,
} from '#graphql/generated/schemaTypes';
import type { NotificationCopyData } from '#features/notifications/domain/notification';
import { getNotificationCopy } from '#features/notifications/utils/notificationHelpers';
import { translateIn } from '#i18n';
import { todayKey } from '#utils/dateUtils';

const t = translateIn('notifications');

/**
 * A wire string is not an enum member, so a value this build predates has to
 * be recognized as unknown rather than asserted into the enum. Keyed by the
 * wire spelling, which is the enum's own value.
 */
const byValue = <Member extends string>(members: Member[]) =>
  new Map<string, Member>(members.map(member => [member, member]));

const NOTIFICATION_TYPE_BY_VALUE = byValue(Object.values(NotificationType));
const COLLABORATOR_ROLE_BY_VALUE = byValue(Object.values(CollaboratorRole));
const EXPIRY_KIND_BY_VALUE = byValue(Object.values(ExpiryKind));

/** The type a push spells; null for none, or one this build predates. */
export const readNotificationType = (
  value: string | undefined,
): NotificationType | null =>
  (value === undefined ? undefined : NOTIFICATION_TYPE_BY_VALUE.get(value)) ??
  null;

const readRole = (value: string | undefined): CollaboratorRole | undefined =>
  value === undefined ? undefined : COLLABORATOR_ROLE_BY_VALUE.get(value);

// The transport stringifies every value: `3`, `true` and `["Milk"]` arrive as
// `"3"`, `"true"` and `'["Milk"]'`.
const readCount = (value: string | undefined): number | undefined => {
  const count = value ? Number(value) : NaN;
  return Number.isFinite(count) ? count : undefined;
};

const readFlag = (value: string | undefined): boolean | undefined =>
  value === undefined ? undefined : value === 'true';

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/** Each item's date kind, in `itemNames`' order; one this build predates is none. */
const readKinds = (value: string | undefined): (ExpiryKind | undefined)[] => {
  const kinds = value ? parseJson(value) : null;
  return Array.isArray(kinds)
    ? kinds.map(kind =>
        typeof kind === 'string' ? EXPIRY_KIND_BY_VALUE.get(kind) : undefined,
      )
    : [];
};

/** One flag for each item, in `itemNames`' order. */
const readFlags = (value: string | undefined): boolean[] => {
  const flags = value ? parseJson(value) : null;
  return Array.isArray(flags) ? flags.map(flag => flag === true) : [];
};

const readNames = (value: string | undefined): string[] => {
  const names = value ? parseJson(value) : null;
  return Array.isArray(names)
    ? names.filter((name): name is string => typeof name === 'string')
    : [];
};

/**
 * A push's display parameters as the typed data the copy builder reads.
 * Contract: sous-chef-api docs/guides/push-notifications.md § Display
 * parameters. Null for a type with no typed payload.
 */
const readCopyData = (
  type: NotificationType,
  data: Record<string, string | undefined>,
): NotificationCopyData | null => {
  switch (type) {
    case NotificationType.HomeInvitation:
      return {
        kind: 'homeInvitation',
        homeName: data.homeName,
        inviterName: data.inviterName,
      };
    case NotificationType.CollaborationInvite:
      return {
        kind: 'collaborationInvite',
        listName: data.listName,
        inviterName: data.inviterName,
      };
    case NotificationType.CollaborationAccepted:
      return {
        kind: 'collaborationAccepted',
        listName: data.listName,
        accepterName: data.accepterName,
      };
    case NotificationType.CollaborationDeclined:
      return {
        kind: 'collaborationDeclined',
        listName: data.listName,
        declinerName: data.declinerName,
      };
    case NotificationType.CollaboratorRemoved:
      return {
        kind: 'collaboratorRemoved',
        listNameIfKnown: data.listName,
        removerName: data.removerName,
      };
    case NotificationType.CollaboratorRoleChanged:
      return {
        kind: 'collaboratorRoleChanged',
        listNameIfKnown: data.listName,
        changerName: data.changerName,
        previousRole: readRole(data.previousRole),
        newRole: readRole(data.newRole),
      };
    case NotificationType.CollaboratorPermissionsUpdated:
      return {
        kind: 'collaboratorPermissionsUpdated',
        listNameIfKnown: data.listName,
        changerName: data.changerName,
      };
    case NotificationType.ListUpdated:
      return {
        kind: 'listUpdated',
        listName: data.listName,
        eventType: data.eventType,
      };
    case NotificationType.ListReminder:
      return {
        kind: 'listReminder',
        listName: data.listName,
        itemCount: readCount(data.itemCount),
      };
    case NotificationType.SharedListChanged:
      return {
        kind: 'sharedListChanged',
        listName: data.listName,
        actorNames: readNames(data.actorNames),
        actorCount: readCount(data.actorCount),
        changeCount: readCount(data.changeCount),
      };
    case NotificationType.LowStock:
      return {
        kind: 'lowStock',
        itemName: data.itemName,
        left: {
          value: readCount(data.currentQuantity),
          symbol: data.unitSymbol,
        },
      };
    case NotificationType.ExpiryReminder:
      // One item names it; the weekly digest names several.
      return data.itemName === undefined
        ? {
            kind: 'expiryDigest',
            itemCount: readCount(data.itemCount),
            items: readNames(data.itemNames).map((name, at) => ({
              name,
              expiryKind: readKinds(data.expiryKinds)[at],
              isFrozen: readFlags(data.frozenFlags)[at],
            })),
          }
        : {
            kind: 'expiryReminder',
            itemName: data.itemName,
            daysUntilExpiry: readCount(data.daysUntilExpiry),
            isMultiBatch: readFlag(data.isMultiBatch),
          };
    case NotificationType.NewItemAdded:
    case NotificationType.ItemUpdated:
    case NotificationType.ItemDeleted:
      return {
        kind: 'pantryChange',
        pantryName: data.pantryName,
        actorNames: readNames(data.actorNames),
        actorCount: readCount(data.actorCount),
        itemCount: readCount(data.itemCount),
        items: readNames(data.itemNames).map(name => ({
          name,
        })),
      };
    case NotificationType.RunningLow:
      return {
        kind: 'runningLow',
        itemCount: readCount(data.itemCount),
        items: readNames(data.itemNames).map(name => ({
          name,
        })),
      };
    case NotificationType.MealPlanReminder:
      return {
        kind: 'mealPlanReminder',
        mealCount: readCount(data.mealCount),
        meals: readNames(data.mealNames).map(name => ({
          name,
        })),
      };
    case NotificationType.CookingReminder:
      return {
        kind: 'cookingReminder',
        recipeName: data.recipeName,
        mealTime: data.mealTime,
      };
    case NotificationType.RecipeRecommendations:
      return {
        kind: 'recipeRecommendations',
        recipeCount: readCount(data.recipeCount),
        recipes: readNames(data.recipeNames).map(name => ({
          name,
        })),
      };
    case NotificationType.WeeklyDigest:
      return {
        kind: 'pantryWeeklyDigest',
        itemsAdded: readCount(data.itemsAdded),
        itemsUsed: readCount(data.itemsUsed),
        itemsWasted: readCount(data.itemsWasted),
        itemsExpiringSoon: readCount(data.itemsExpiringSoon),
      };
    case NotificationType.MonthlyReport:
      return {
        kind: 'monthlyReport',
        purchaseCount: readCount(data.purchaseCount),
        recipesCooked: readCount(data.recipesCooked),
        wastedItemCount: readCount(data.wastedItemCount),
      };
    case NotificationType.AccountWarning:
    case NotificationType.HomeJoined:
    case NotificationType.MembershipInvite:
    case NotificationType.RecipeSaved:
    case NotificationType.RecipeCooked:
    default:
      return null;
  }
};

export interface PushTrayCopy {
  title: string;
  body: string;
}

/**
 * The tray entry for a delivered push. Null when the push carries nothing to
 * show; the English `title`/`body` in its own data are the last resort, taken
 * only for a type this build cannot word — which is also what a field dropped
 * to fit the provider's size limit leaves behind.
 */
export const getPushTrayCopy = (
  data: Record<string, string>,
): PushTrayCopy | null => {
  const englishTitle = data.title ?? '';
  const englishBody = data.body ?? '';
  const fallback: PushTrayCopy | null =
    englishTitle || englishBody
      ? { title: englishTitle, body: englishBody }
      : null;

  // A summary stands for several deferred rows and carries no row's type or
  // display parameters, so it is worded from its count alone.
  const coalescedCount = Number(data.coalescedCount);
  if (Number.isFinite(coalescedCount) && coalescedCount > 0) {
    return {
      title: t('pushNotification.title'),
      body: t('pushNotification.coalesced', { count: coalescedCount }),
    };
  }

  const type = readNotificationType(data.type);
  if (!type) return fallback;

  const copy = getNotificationCopy(
    {
      type,
      data: readCopyData(type, data),
      // An admin wrote these words, so they are already what the reader should
      // see — in whatever language the author chose.
      isAuthoredContent: data.isAuthoredContent === 'true',
      title: englishTitle || null,
      message: englishBody || null,
    },
    t,
    todayKey(),
  );
  return { title: copy.title, body: copy.message };
};
