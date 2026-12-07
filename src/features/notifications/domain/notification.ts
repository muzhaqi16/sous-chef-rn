import type { ExpiryKind } from '#domain/expiry';

/** What a notification is about. */
export type NotificationType =
  | 'ACCOUNT_WARNING'
  | 'COLLABORATION_ACCEPTED'
  | 'COLLABORATION_DECLINED'
  | 'COLLABORATION_INVITE'
  | 'COLLABORATOR_PERMISSIONS_UPDATED'
  | 'COLLABORATOR_REMOVED'
  | 'COLLABORATOR_ROLE_CHANGED'
  | 'COOKING_REMINDER'
  | 'EXPIRY_REMINDER'
  | 'HOME_INVITATION'
  | 'HOME_JOINED'
  | 'ITEM_DELETED'
  | 'ITEM_UPDATED'
  | 'LIST_REMINDER'
  | 'LIST_UPDATED'
  | 'LOW_STOCK'
  | 'MEAL_PLAN_REMINDER'
  | 'MEMBERSHIP_INVITE'
  | 'MONTHLY_REPORT'
  | 'NEW_ITEM_ADDED'
  | 'RECIPE_COOKED'
  | 'RECIPE_RECOMMENDATIONS'
  | 'RECIPE_SAVED'
  | 'RUNNING_LOW'
  | 'SHARED_LIST_CHANGED'
  | 'WEEKLY_DIGEST';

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

export type NotificationPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

/** A list collaborator's role, as a role change names it. */
export type CollaboratorRole =
  | 'ADMIN'
  | 'CONTRIBUTOR'
  | 'EDITOR'
  | 'OWNER'
  | 'SHOPPER'
  | 'VIEWER';

/**
 * What a notification carries for its copy and its actions, one member per
 * kind of payload. `listNameIfKnown` is a list name the server may not know.
 */
export type NotificationData =
  | { readonly __typename: 'AccountWarningNotificationData' }
  | {
      readonly __typename: 'AuthoredNotificationData';
      readonly details: string | null;
    }
  | {
      readonly __typename: 'CollaborationAcceptedNotificationData';
      readonly accepterName: string;
      readonly listName: string;
    }
  | {
      readonly __typename: 'CollaborationDeclinedNotificationData';
      readonly declinerName: string;
      readonly listName: string;
    }
  | {
      readonly __typename: 'CollaborationInviteNotificationData';
      readonly inviteId: string;
      readonly inviterName: string;
      readonly listName: string;
      /** The invite's bearer token, which only this notification carries. */
      readonly token: string;
    }
  | {
      readonly __typename: 'CollaboratorPermissionsUpdatedNotificationData';
      readonly changerName: string;
      readonly listNameIfKnown: string | null;
    }
  | {
      readonly __typename: 'CollaboratorRemovedNotificationData';
      readonly listNameIfKnown: string | null;
      readonly removerName: string;
    }
  | {
      readonly __typename: 'CollaboratorRoleChangedNotificationData';
      readonly changerName: string;
      readonly listNameIfKnown: string | null;
      readonly newRole: CollaboratorRole;
      readonly previousRole: CollaboratorRole;
    }
  | {
      readonly __typename: 'CookingReminderNotificationData';
      readonly mealTime: string;
      readonly recipeName: string;
    }
  | {
      readonly __typename: 'ExpiryDigestNotificationData';
      readonly itemCount: number;
      readonly items: readonly {
        readonly __typename: 'NotificationPantryItem';
        readonly expiryKind: ExpiryKind | null;
        readonly name: string;
        /** The stack the reminder named, which opening it checks. */
        readonly pantryItemId: string | null;
      }[];
    }
  | {
      readonly __typename: 'ExpiryReminderNotificationData';
      readonly batchAddedAt: string | null;
      readonly batchOpenedAt: string | null;
      readonly daysUntilExpiry: number;
      readonly expiresOn: string | null;
      readonly isMultiBatch: boolean;
      readonly itemName: string;
    }
  | {
      readonly __typename: 'HomeInvitationNotificationData';
      readonly homeName: string;
      readonly inviteId: string;
      readonly inviterName: string;
      /** The invite's bearer token, which only this notification carries. */
      readonly token: string;
    }
  | {
      readonly __typename: 'ListReminderNotificationData';
      readonly itemCount: number;
      readonly listName: string;
    }
  | {
      readonly __typename: 'ListUpdatedNotificationData';
      readonly eventType: string;
      readonly listName: string;
    }
  | {
      readonly __typename: 'LowStockNotificationData';
      readonly currentQuantity: number;
      readonly itemName: string;
    }
  | {
      readonly __typename: 'MealPlanReminderNotificationData';
      readonly mealCount: number;
      readonly meals: readonly {
        readonly __typename: 'NotificationPlannedMeal';
        readonly name: string;
      }[];
    }
  | {
      readonly __typename: 'MonthlyReportNotificationData';
      readonly purchaseCount: number;
      readonly recipesCooked: number;
      readonly wastedItemCount: number;
    }
  | {
      readonly __typename: 'PantryChangeNotificationData';
      readonly actorNames: readonly string[];
      readonly itemCount: number;
      readonly items: readonly {
        readonly __typename: 'NotificationPantryItem';
        readonly name: string;
      }[];
      readonly pantryName: string;
    }
  | {
      readonly __typename: 'PantryWeeklyDigestNotificationData';
      readonly itemsAdded: number;
      readonly itemsExpiringSoon: number;
      readonly itemsUsed: number;
      readonly itemsWasted: number;
    }
  | {
      readonly __typename: 'RecipeRecommendationsNotificationData';
      readonly recipeCount: number;
      readonly recipes: readonly {
        readonly __typename: 'NotificationRecommendedRecipe';
        readonly matchPercentage: number;
        readonly name: string;
        readonly recipeId: string;
      }[];
    }
  | {
      readonly __typename: 'RunningLowNotificationData';
      readonly itemCount: number;
      readonly items: readonly {
        readonly __typename: 'NotificationCatalogItem';
        readonly name: string;
      }[];
    }
  | {
      readonly __typename: 'SharedListChangedNotificationData';
      readonly actorNames: readonly string[];
      readonly listName: string;
    }
  | {
      readonly __typename: 'TestNotificationData';
      readonly requestedAt: string;
    };

/** Every field optional, at every depth, except each member's `__typename`. */
type Shown<Value> = Value extends readonly (infer Item)[]
  ? readonly Shown<Item>[]
  : Value extends { readonly __typename: string }
  ? Pick<Value, '__typename'> & {
      [Field in Exclude<keyof Value, '__typename'>]?: Shown<Value[Field]>;
    }
  : Value;

/**
 * What the copy builder reads: a notification's data. A push fills the same
 * shape from its display parameters, which carry no ids and can be dropped to
 * fit the provider's size limit, so any field may be missing.
 */
export type NotificationCopyData = Shown<NotificationData>;

/** What a notification asks the person to do. */
export type NotificationAction =
  | 'ACCEPT_HOME_INVITE'
  | 'ACCEPT_SHOPPING_LIST_INVITE'
  | 'VIEW_EXPIRING_ITEMS';

/** A notification in the account's feed. */
export interface Notification {
  readonly id: string;
  readonly type: NotificationType;
  readonly category: NotificationCategory;
  readonly priority: NotificationPriority;
  /**
   * Whether a person wrote `title` and `message`. Only then do they reach the
   * screen; otherwise the words come from `type` and `data`.
   */
  readonly isAuthoredContent: boolean;
  readonly title: string | null;
  readonly message: string | null;
  readonly data: NotificationData;
  /** A test the person sent themselves. */
  readonly isTest: boolean;
  /** What an authored notification's author attached below the message. */
  readonly details: string | null;
  readonly sentAt: string;
  /** The id of what it is about, for an invite the invite's. */
  readonly sourceId: string | null;
  /** The pantry stack the server names for it now; null for none. */
  readonly pantryItemId: string | null;
  readonly isRead: boolean;
  /** What it asks the person to do; null when it asks nothing. */
  readonly action: NotificationAction | null;
}

/**
 * The stacks an expiry reminder names: a digest's items as it named them (read
 * again as they are now), else the one stack the server names for it now.
 */
export const reminderStackIds = ({
  data,
  pantryItemId,
}: {
  readonly data?: NotificationCopyData | null;
  readonly pantryItemId?: string | null;
}): string[] => {
  if (data?.__typename === 'ExpiryDigestNotificationData') {
    const ids = (data.items ?? []).flatMap(item => item.pantryItemId ?? []);
    return [...new Set(ids)];
  }
  return pantryItemId ? [pantryItemId] : [];
};

/**
 * What a notification of `type` asks the person to do. An expiry reminder
 * naming no stack (`stackIds` empty) has nothing to act on.
 */
export const notificationAction = (
  type: NotificationType,
  stackIds: readonly string[],
): NotificationAction | null => {
  switch (type) {
    case 'HOME_INVITATION':
    case 'MEMBERSHIP_INVITE':
      return 'ACCEPT_HOME_INVITE';
    case 'COLLABORATION_INVITE':
      return 'ACCEPT_SHOPPING_LIST_INVITE';
    case 'EXPIRY_REMINDER':
      return stackIds.length === 0 ? null : 'VIEW_EXPIRING_ITEMS';
    case 'ACCOUNT_WARNING':
    case 'COLLABORATION_ACCEPTED':
    case 'COLLABORATION_DECLINED':
    case 'COLLABORATOR_PERMISSIONS_UPDATED':
    case 'COLLABORATOR_REMOVED':
    case 'COLLABORATOR_ROLE_CHANGED':
    case 'COOKING_REMINDER':
    case 'HOME_JOINED':
    case 'ITEM_DELETED':
    case 'ITEM_UPDATED':
    case 'LIST_REMINDER':
    case 'LIST_UPDATED':
    case 'LOW_STOCK':
    case 'MEAL_PLAN_REMINDER':
    case 'MONTHLY_REPORT':
    case 'NEW_ITEM_ADDED':
    case 'RECIPE_COOKED':
    case 'RECIPE_RECOMMENDATIONS':
    case 'RECIPE_SAVED':
    case 'RUNNING_LOW':
    case 'SHARED_LIST_CHANGED':
    case 'WEEKLY_DIGEST':
    default:
      return null;
  }
};

/** The details an authored notification's author attached; null for none. */
export const authoredDetails = (data: NotificationData): string | null =>
  data.__typename === 'AuthoredNotificationData' && data.details
    ? data.details
    : null;
