import { unknownMember } from '#utils/closedEnum';
import { isDateKey, safeParseDate } from '#utils/dateUtils';
import type {
  CollaboratorRole,
  NotificationCopyData,
  NotificationType,
} from '#features/notifications/domain/notification';
import type { Translate } from '#i18n/types';
import {
  daysUntilExpiry as daysUntilExpiryOn,
  expiryFromDays,
  expiryLabel,
  isEstimateKind,
} from '#domain/expiry';
import type { TranslationKey } from '#i18n';
import { formatReading } from '#utils/formatQuantity';
import { formatMonthDay, formatTimeOfDay } from '#utils/formatters/date';
import { cappedNames } from '#utils/cappedNames';

type CopyKind = NotificationCopyData['kind'];
type CopyMember<Kind extends CopyKind> = Extract<
  NotificationCopyData,
  { kind: Kind }
>;

const isMember = <Kind extends CopyKind>(
  data: NotificationCopyData | null,
  kind: Kind,
): data is CopyMember<Kind> => data?.kind === kind;

/** The member of `data` that `kind` names; null for any other. */
const memberOf = <Kind extends CopyKind>(
  data: NotificationCopyData | null,
  kind: Kind,
): CopyMember<Kind> | null => (isMember(data, kind) ? data : null);

/** Text to show; null for none or a blank one. */
const shownText = (value: string | null | undefined): string | null =>
  value?.trim() ? value : null;

const shownNames = (names: readonly string[] | undefined): string[] =>
  (names ?? []).filter(name => name !== '');

const namesOf = (named: readonly { name?: string }[] | undefined): string[] =>
  shownNames(named?.flatMap(({ name }) => name ?? []));

interface ExpiryReminderFields {
  itemName: string;
  daysUntilExpiry: number;
  isMultiBatch: boolean;
  batchOpenedAt: string | null;
  batchAddedAt: string | null;
}

const readExpiryReminderFields = (
  data: NotificationCopyData | null,
  today: string,
): ExpiryReminderFields | null => {
  const reminder = memberOf(data, 'expiryReminder');
  const itemName = shownText(reminder?.itemName);
  if (!reminder || itemName === null) return null;
  const { expiresOn } = reminder;
  // The date is counted on this phone, so an old reminder in the feed does not
  // keep the day count it was sent with. A push carries only the count.
  const daysUntilExpiry =
    expiresOn && isDateKey(expiresOn)
      ? daysUntilExpiryOn(expiresOn, today)
      : reminder.daysUntilExpiry;
  if (daysUntilExpiry === undefined) return null;
  return {
    itemName,
    daysUntilExpiry,
    isMultiBatch: reminder.isMultiBatch === true,
    batchOpenedAt: reminder.batchOpenedAt ?? null,
    batchAddedAt: reminder.batchAddedAt ?? null,
  };
};

// Qualified only when more than one batch is active, by the batch's opened
// (else added) date in device-local time: the server's UTC-formatted message
// can be off by a day.
const buildExpiryName = (
  fields: ExpiryReminderFields,
  t: Translate<'notifications'>,
): string => {
  if (!fields.isMultiBatch) {
    return fields.itemName;
  }
  const openedAt = fields.batchOpenedAt;
  const parsed = safeParseDate(openedAt ?? fields.batchAddedAt);
  if (!parsed) {
    return fields.itemName;
  }
  const date = formatMonthDay(parsed);
  return openedAt
    ? t('notifications.expiry.qualifierOpened', { name: fields.itemName, date })
    : t('notifications.expiry.qualifierAdded', { name: fields.itemName, date });
};

const buildExpiryReminderMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
  today: string,
): string | null => {
  const fields = readExpiryReminderFields(data, today);
  if (!fields) {
    return null;
  }
  return t('notifications.expiry.reminder', {
    name: buildExpiryName(fields, t),
    // A reminder names no kind, and the API reminds only of alerting dates.
    status: expiryLabel(expiryFromDays(fields.daysUntilExpiry, null), t),
  });
};

/**
 * What a notification says on screen, built from its `type` and typed
 * `data`. The server's `title` and `message` are English in every locale,
 * so neither is read — unless `isAuthoredContent` says a person wrote them.
 */
export interface NotificationCopy {
  title: string;
  message: string;
}

/**
 * A notification as the copy builder reads it. `title` and `message` are the
 * server's, and only an authored row may show them.
 */
export interface NotificationCopySource {
  type: NotificationType;
  /** Null for a row with no typed payload. */
  data: NotificationCopyData | null;
  /** A test the user sent themselves, which has no typed payload. */
  isTest?: boolean;
  isAuthoredContent?: boolean | null;
  title?: string | null;
  message?: string | null;
}

/** The names a digest shows before summarising the rest as a count. */
const DIGEST_NAME_CAP = 3;

/** Frozen food's date is when its quality drops: it never "expires". */
const isAllFrozen = (digest: CopyMember<'expiryDigest'> | null): boolean =>
  !!digest?.items?.length && digest.items.every(item => item.isFrozen);

const buildDigestMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string | null => {
  const digest = memberOf(data, 'expiryDigest');
  const names = namesOf(digest?.items);
  const count = digest?.itemCount ?? names.length;
  if (count <= 0) return null;
  if (names.length === 0) {
    return t('notifications.copy.message.expiryDigestCount', { count });
  }
  const { shown, remainder } = cappedNames(names, count);
  if (isAllFrozen(digest)) {
    return remainder > 0
      ? t('notifications.copy.message.expiryDigestFrozenMore', {
          names: shown,
          count: remainder,
        })
      : t('notifications.copy.message.expiryDigestFrozen', {
          names: shown,
          count,
        });
  }
  // A guessed date is never stated as fact; one label date among them is.
  const items = digest?.items ?? [];
  const guessed =
    items.length > 0 && items.every(item => isEstimateKind(item.expiryKind));
  if (remainder > 0) {
    return t(
      guessed
        ? 'notifications.copy.message.expiryDigestEstimateMore'
        : 'notifications.copy.message.expiryDigestMore',
      { names: shown, count: remainder },
    );
  }
  return t(
    guessed
      ? 'notifications.copy.message.expiryDigestEstimate'
      : 'notifications.copy.message.expiryDigest',
    { names: shown, count },
  );
};

const buildHomeInvitationMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const invitation = memberOf(data, 'homeInvitation');
  const inviterName = shownText(invitation?.inviterName);
  const homeName = shownText(invitation?.homeName);
  if (!homeName) return t('notifications.copy.message.homeInvitationGeneric');
  return inviterName
    ? t('notifications.copy.message.homeInvitation', { inviterName, homeName })
    : t('notifications.copy.message.homeInvitationNoInviter', { homeName });
};

const buildCollaborationInviteMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const invitation = memberOf(data, 'collaborationInvite');
  const inviterName = shownText(invitation?.inviterName);
  const listName = shownText(invitation?.listName);
  if (!listName) {
    return t('notifications.copy.message.collaborationInviteGeneric');
  }
  return inviterName
    ? t('notifications.copy.message.collaborationInvite', {
        inviterName,
        listName,
      })
    : t('notifications.copy.message.collaborationInviteNoInviter', {
        listName,
      });
};

/**
 * The role names, keyed the same way the collaborator screens key them: one
 * concept, one string. `ADMIN` sits under `labels.*` because it names a
 * membership role too.
 */
const ROLE_LABEL: Record<CollaboratorRole, TranslationKey<'notifications'>> = {
  VIEWER: 'collaboratorRoles.viewer',
  SHOPPER: 'collaboratorRoles.shopper',
  CONTRIBUTOR: 'collaboratorRoles.contributor',
  EDITOR: 'collaboratorRoles.editor',
  ADMIN: 'labels.admin',
  OWNER: 'labels.owner',
};

/**
 * A role, named in the reader's language; null for one we cannot name. A role
 * this build predates arrives all the same, so it is read as the string it is:
 * rendering it raw would show the reader `CONTRIBUTOR`.
 */
const roleName = (
  role: string | undefined,
  t: Translate<'notifications'>,
): string | null => {
  const label = Object.entries(ROLE_LABEL).find(([known]) => known === role);
  return label ? t(label[1]) : null;
};

/**
 * The role change, named when the data says what it was. Falls back through
 * the wordings that need less, down to the one that names nothing.
 */
const buildRoleChangedMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const change = memberOf(data, 'collaboratorRoleChanged');
  const name = shownText(change?.changerName);
  const listName = shownText(change?.listNameIfKnown);
  const role = roleName(change?.newRole, t);
  if (!name || !listName)
    return t('notifications.copy.message.collaboratorRoleChangedGeneric');
  if (!role)
    return t('notifications.copy.message.collaboratorRoleChanged', {
      name,
      listName,
    });
  const previousRole = roleName(change?.previousRole, t);
  return previousRole
    ? t('notifications.copy.message.collaboratorRoleChangedFromTo', {
        name,
        listName,
        previousRole,
        role,
      })
    : t('notifications.copy.message.collaboratorRoleChangedTo', {
        name,
        listName,
        role,
      });
};

const buildListUpdatedCopy = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): NotificationCopy => {
  const update = memberOf(data, 'listUpdated');
  const listName = shownText(update?.listName);
  if (update?.eventType === 'complete') {
    return {
      title: t('notifications.copy.title.listCompleted'),
      message: listName
        ? t('notifications.copy.message.listCompleted', { listName })
        : t('notifications.copy.message.listCompletedGeneric'),
    };
  }
  return {
    title: t('notifications.copy.title.LIST_UPDATED'),
    message: listName
      ? t('notifications.copy.message.listUpdated', { listName })
      : t('notifications.copy.message.listUpdatedGeneric'),
  };
};

const buildLowStockMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const alert = memberOf(data, 'lowStock');
  const itemName = shownText(alert?.itemName);
  if (!itemName) return t('notifications.copy.message.lowStockGeneric');
  const { value, symbol = '', ...notation } = alert?.left ?? {};
  const quantity =
    value === undefined ? null : formatReading({ value, symbol, ...notation });
  return quantity === null
    ? t('notifications.copy.message.lowStockNoQuantity', { itemName })
    : t('notifications.copy.message.lowStock', { itemName, quantity });
};

/**
 * A message naming an actor and a list, e.g. "Ana removed you from Groceries";
 * the generic sentence when the data lacks either name.
 */
const buildActorListMessage = (
  actorName: string | undefined,
  listName: string | null | undefined,
  named: TranslationKey<'notifications'>,
  generic: TranslationKey<'notifications'>,
  t: Translate<'notifications'>,
): string => {
  const name = shownText(actorName);
  const list = shownText(listName);
  return name && list ? t(named, { name, listName: list }) : t(generic);
};

/**
 * "Ana", "Ana and Ben", "Ana, Ben and 2 others". `total` counts names a push
 * trimmed to fit its size budget, so the remainder stays true.
 */
const joinNames = (
  names: string[],
  total: number,
  t: Translate<'notifications'>,
): string | null => {
  const shown = names.slice(0, DIGEST_NAME_CAP);
  // No name to lead with: the caller counts instead.
  if (shown.length === 0) return null;
  const remainder = Math.max(total, names.length) - shown.length;
  if (remainder > 0) {
    return t('notifications.copy.names.andMore', {
      names: shown.join(', '),
      count: remainder,
    });
  }
  const last = shown[shown.length - 1];
  if (last === undefined) return null;
  const head = shown.slice(0, -1);
  return head.length === 0
    ? last
    : t('notifications.copy.names.and', { names: head.join(', '), last });
};

/**
 * Who made a change, and how many the verb agrees with. A person who gave no
 * name is counted beside the names, or on their own: "3 people", "Someone".
 */
const actorsOf = (
  change:
    | { actorNames?: readonly string[]; actorCount?: number }
    | null
    | undefined,
  t: Translate<'notifications'>,
): { names: string; count: number } => {
  const named = shownNames(change?.actorNames);
  const count = Math.max(change?.actorCount ?? 0, named.length, 1);
  const unnamed =
    count > 1 ? t('labels.peopleCount', { count }) : t('labels.someone');
  return { names: joinNames(named, count, t) ?? unnamed, count };
};

type PantryChangeType = 'NEW_ITEM_ADDED' | 'ITEM_UPDATED' | 'ITEM_DELETED';

/**
 * One item by name, or several by count. Pluralized on the number of people who
 * made the change: the verb agrees with them in es, it and sq.
 */
const PANTRY_CHANGE_COPY: Readonly<
  Record<
    PantryChangeType,
    {
      one: TranslationKey<'notifications'>;
      many: TranslationKey<'notifications'>;
    }
  >
> = {
  NEW_ITEM_ADDED: {
    one: 'notifications.copy.message.pantryAdded',
    many: 'notifications.copy.message.pantryAddedMany',
  },
  ITEM_UPDATED: {
    one: 'notifications.copy.message.pantryUpdated',
    many: 'notifications.copy.message.pantryUpdatedMany',
  },
  ITEM_DELETED: {
    one: 'notifications.copy.message.pantryRemoved',
    many: 'notifications.copy.message.pantryRemovedMany',
  },
};

const buildPantryChangeMessage = (
  type: PantryChangeType,
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const change = memberOf(data, 'pantryChange');
  const pantryName = shownText(change?.pantryName);
  const itemNames = namesOf(change?.items);
  const itemCount = change?.itemCount ?? itemNames.length;
  const [itemName] = itemNames;
  const generic = t(`notifications.copy.message.${type}`);
  if (!pantryName) return generic;
  const actors = actorsOf(change, t);
  if (itemCount > 1) {
    return t(PANTRY_CHANGE_COPY[type].many, {
      ...actors,
      itemCount,
      pantryName,
    });
  }
  return itemName
    ? t(PANTRY_CHANGE_COPY[type].one, { ...actors, itemName, pantryName })
    : generic;
};

const buildRunningLowMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const prediction = memberOf(data, 'runningLow');
  const itemNames = namesOf(prediction?.items);
  const itemCount = prediction?.itemCount ?? itemNames.length;
  const names = joinNames(itemNames, itemCount, t);
  if (names) {
    return t('notifications.copy.message.runningLow', {
      names,
      count: Math.max(itemCount, itemNames.length),
    });
  }
  return itemCount > 0
    ? t('notifications.copy.message.runningLowCount', { count: itemCount })
    : t('notifications.copy.message.runningLowGeneric');
};

const buildListReminderMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const reminder = memberOf(data, 'listReminder');
  const listName = shownText(reminder?.listName);
  if (!listName) return t('notifications.copy.message.listReminderGeneric');
  const count = reminder?.itemCount ?? 0;
  return count > 0
    ? t('notifications.copy.message.listReminder', { listName, count })
    : t('notifications.copy.message.listReminderEmpty', { listName });
};

const buildSharedListChangedMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const change = memberOf(data, 'sharedListChanged');
  const listName = shownText(change?.listName);
  if (!listName) return t('notifications.copy.message.listUpdatedGeneric');
  const actors = actorsOf(change, t);
  const changeCount = change?.changeCount ?? 0;
  if (changeCount > 1) {
    return t('notifications.copy.message.sharedListChangedMany', {
      ...actors,
      changeCount,
      listName,
    });
  }
  return changeCount === 1
    ? t('notifications.copy.message.sharedListChangedOnce', {
        ...actors,
        listName,
      })
    : t('notifications.copy.message.sharedListChanged', {
        ...actors,
        listName,
      });
};

const buildMealPlanReminderMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const reminder = memberOf(data, 'mealPlanReminder');
  const mealNames = namesOf(reminder?.meals);
  const mealCount = reminder?.mealCount ?? mealNames.length;
  const names = joinNames(mealNames, mealCount, t);
  if (names) return t('notifications.copy.message.mealPlanReminder', { names });
  return mealCount > 0
    ? t('notifications.copy.message.mealPlanReminderCount', {
        count: mealCount,
      })
    : t('notifications.copy.message.mealPlanReminderGeneric');
};

/** "18:30" as the reader's clock shows it; null for a time it cannot read. */
const readMealTime = (mealTime: string | undefined): string | null => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(mealTime ?? '');
  if (!match) return null;
  const at = new Date();
  at.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return formatTimeOfDay(at);
};

const buildCookingReminderMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const reminder = memberOf(data, 'cookingReminder');
  const recipeName = shownText(reminder?.recipeName);
  if (!recipeName)
    return t('notifications.copy.message.cookingReminderGeneric');
  const time = readMealTime(reminder?.mealTime);
  return time
    ? t('notifications.copy.message.cookingReminder', { recipeName, time })
    : t('notifications.copy.message.cookingReminderNoTime', { recipeName });
};

const buildRecipeRecommendationsMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const recommendation = memberOf(data, 'recipeRecommendations');
  const recipeNames = namesOf(recommendation?.recipes);
  const recipeCount = recommendation?.recipeCount ?? recipeNames.length;
  const names = joinNames(recipeNames, recipeCount, t);
  if (names) {
    return t('notifications.copy.message.recipeRecommendations', { names });
  }
  return recipeCount > 0
    ? t('notifications.copy.message.recipeRecommendationsCount', {
        count: recipeCount,
      })
    : t('notifications.copy.message.recipeRecommendationsGeneric');
};

type CountPart = readonly [
  count: number | undefined,
  copy: TranslationKey<'notifications'>,
];

/** A summary's non-zero figures, each worded with its own count, in order. */
const buildCountsMessage = (
  parts: readonly CountPart[],
  generic: TranslationKey<'notifications'>,
  t: Translate<'notifications'>,
): string => {
  const worded = parts.flatMap(([count, copy]) =>
    count !== undefined && count > 0 ? [t(copy, { count })] : [],
  );
  return worded.length > 0 ? worded.join(', ') : t(generic);
};

const buildWeeklyDigestMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const digest = memberOf(data, 'pantryWeeklyDigest');
  return buildCountsMessage(
    [
      [digest?.itemsAdded, 'notifications.copy.message.weeklyDigestAdded'],
      [digest?.itemsUsed, 'notifications.copy.message.weeklyDigestUsed'],
      [digest?.itemsWasted, 'notifications.copy.message.weeklyDigestWasted'],
      [
        digest?.itemsExpiringSoon,
        'notifications.copy.message.weeklyDigestExpiring',
      ],
    ],
    'notifications.copy.message.weeklyDigestGeneric',
    t,
  );
};

const buildMonthlyReportMessage = (
  data: NotificationCopyData | null,
  t: Translate<'notifications'>,
): string => {
  const report = memberOf(data, 'monthlyReport');
  return buildCountsMessage(
    [
      [
        report?.purchaseCount,
        'notifications.copy.message.monthlyReportPurchases',
      ],
      [
        report?.recipesCooked,
        'notifications.copy.message.monthlyReportRecipesCooked',
      ],
      [
        report?.wastedItemCount,
        'notifications.copy.message.monthlyReportWasted',
      ],
    ],
    'notifications.copy.message.monthlyReportGeneric',
    t,
  );
};

export const getNotificationCopy = (
  notification: NotificationCopySource,
  t: Translate<'notifications'>,
  today: string,
): NotificationCopy => {
  const { type, data } = notification;
  // An admin's announcement is content a person wrote, like a list's name —
  // not copy the server generated from a template. Shown as written, and only
  // on the server's own say-so: a row with no data is not authored for that.
  if (notification.isAuthoredContent === true) {
    return {
      title: notification.title ?? t('notifications.copy.title.authored'),
      message: notification.message ?? '',
    };
  }
  if (notification.isTest === true) {
    return {
      title: t('notifications.copy.title.test'),
      message: t('notifications.copy.message.test'),
    };
  }
  const title = t(
    `notifications.copy.title.${
      type === 'MEMBERSHIP_INVITE' ? 'HOME_INVITATION' : type
    }`,
  );
  switch (type) {
    case 'HOME_INVITATION':
    case 'MEMBERSHIP_INVITE':
      return { title, message: buildHomeInvitationMessage(data, t) };
    case 'COLLABORATION_INVITE':
      return { title, message: buildCollaborationInviteMessage(data, t) };
    case 'COLLABORATION_ACCEPTED': {
      const accepted = memberOf(data, 'collaborationAccepted');
      return {
        title,
        message: buildActorListMessage(
          accepted?.accepterName,
          accepted?.listName,
          'notifications.copy.message.collaborationAccepted',
          'notifications.copy.message.collaborationAcceptedGeneric',
          t,
        ),
      };
    }
    case 'COLLABORATION_DECLINED': {
      const declined = memberOf(data, 'collaborationDeclined');
      return {
        title,
        message: buildActorListMessage(
          declined?.declinerName,
          declined?.listName,
          'notifications.copy.message.collaborationDeclined',
          'notifications.copy.message.collaborationDeclinedGeneric',
          t,
        ),
      };
    }
    case 'COLLABORATOR_REMOVED': {
      const removal = memberOf(data, 'collaboratorRemoved');
      return {
        title,
        message: buildActorListMessage(
          removal?.removerName,
          removal?.listNameIfKnown,
          'notifications.copy.message.collaboratorRemoved',
          'notifications.copy.message.collaboratorRemovedGeneric',
          t,
        ),
      };
    }
    case 'COLLABORATOR_ROLE_CHANGED':
      return { title, message: buildRoleChangedMessage(data, t) };
    case 'COLLABORATOR_PERMISSIONS_UPDATED': {
      const change = memberOf(data, 'collaboratorPermissionsUpdated');
      return {
        title,
        message: buildActorListMessage(
          change?.changerName,
          change?.listNameIfKnown,
          'notifications.copy.message.collaboratorPermissionsUpdated',
          'notifications.copy.message.collaboratorPermissionsUpdatedGeneric',
          t,
        ),
      };
    }
    case 'LIST_UPDATED':
      return buildListUpdatedCopy(data, t);
    case 'LOW_STOCK':
      return { title, message: buildLowStockMessage(data, t) };
    case 'RUNNING_LOW':
      return { title, message: buildRunningLowMessage(data, t) };
    case 'EXPIRY_REMINDER': {
      const single = buildExpiryReminderMessage(data, t, today);
      if (single) return { title, message: single };
      const digest = buildDigestMessage(data, t);
      return digest
        ? {
            title: t(
              isAllFrozen(memberOf(data, 'expiryDigest'))
                ? 'notifications.copy.title.expiryDigestFrozen'
                : 'notifications.copy.title.expiryDigest',
            ),
            message: digest,
          }
        : { title, message: t('notifications.copy.message.expiryGeneric') };
    }
    case 'NEW_ITEM_ADDED':
    case 'ITEM_UPDATED':
    case 'ITEM_DELETED':
      return { title, message: buildPantryChangeMessage(type, data, t) };
    case 'LIST_REMINDER':
      return { title, message: buildListReminderMessage(data, t) };
    case 'SHARED_LIST_CHANGED':
      return { title, message: buildSharedListChangedMessage(data, t) };
    case 'MEAL_PLAN_REMINDER':
      return { title, message: buildMealPlanReminderMessage(data, t) };
    case 'COOKING_REMINDER':
      return { title, message: buildCookingReminderMessage(data, t) };
    case 'RECIPE_RECOMMENDATIONS':
      return { title, message: buildRecipeRecommendationsMessage(data, t) };
    case 'WEEKLY_DIGEST':
      return { title, message: buildWeeklyDigestMessage(data, t) };
    case 'MONTHLY_REPORT':
      return { title, message: buildMonthlyReportMessage(data, t) };
    case 'ACCOUNT_WARNING':
    case 'HOME_JOINED':
    case 'RECIPE_SAVED':
    case 'RECIPE_COOKED':
      return { title, message: t(`notifications.copy.message.${type}`) };
    default: {
      unknownMember(type, 'notification type');
      // Its own words if the server sent any, never the lookup key the
      // template would render.
      return {
        title: notification.title ?? t('notifications.copy.title.unknown'),
        message: notification.message ?? '',
      };
    }
  }
};
