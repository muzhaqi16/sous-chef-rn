/** The signed-in person's account, in the app's terms. */
import type { DeepPartial } from '@apollo/client/utilities';
import type { Unmasked } from '@apollo/client/masking';
import type { Diet, Intolerance } from '#domain/diet';
import type { ReadingSystem } from '#domain/measure';
import { mirroredFrom } from '#domain/serverSettings';
import {
  ACCOUNT_TABLE,
  DIETARY_RESTRICTION_TABLE,
} from '#entities/account/accountRows.generated';
import { DISLIKED_FOOD_TABLE } from '#entities/dislikedFood/dislikedFoodRows.generated';
import type { PantryItemOrder } from '#entities/account/domain/account';
import {
  SyncScopeKind,
  type ExpirationFrequency,
  type HealthGoal,
  type ProfileVisibility,
  type ReligiousDiet,
  type RestrictionSeverity,
  type UnitSystem,
} from '#graphql/generated/schemaTypes';
import type { RestatedRestriction_RowFragment } from '#operations/user/user.generated';
import { useStore } from '#store';
import { landListRows, leaveScopeUpdated } from '../listRowSeed';
import { landListSeed } from '../scopeRowSeed';
import {
  writeUserSettings,
  type DietaryProfileRowSeed,
  type NotificationPreferencesRowSeed,
  type PantryItemOrderRow,
  type ProfileRowSeed,
} from '../fixtures/userSettingsFixtures';
import { type ItemNames, displayNames } from './itemNames';
import type { Seed } from './seed';

/** What the person says about themselves; each field unstated is blank. */
export interface ProfileSeed {
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  bio?: string | null;
  avatar?: string | null;
  phone?: string | null;
  bornOn?: string | null;
  gender?: string | null;
  /** PRIVATE unless stated, as the server makes a profile. */
  profileVisibility?: ProfileVisibility;
}

/** Settings beyond `readsIn` and `pricesOn`; unstated, the server's own. */
export interface SettingsSeed {
  isTutorialsEnabled?: boolean;
  isStoreModeEnabled?: boolean;
  /** Overrides `readsIn` for the person's choice, SYSTEM included. */
  preferredUnitSystem?: UnitSystem;
  preferredCurrency?: string;
  locale?: string;
  isShoppingListItemImagesEnabled?: boolean;
  pantryItemOrder?: PantryItemOrder;
  /** The tours and tips seen, the Getting started card, the facts kept. */
  tutorialProgressKeys?: string[];
  /** When a tip last showed unasked, as the API states it. */
  lastUnpromptedTutorialAt?: string | null;
}

/** The person's goals and limits; each one unstated is unset. */
export interface DietaryProfileSeed {
  id: string;
  cooksFor?: number | null;
  calorieTarget?: number | null;
  proteinTarget?: number | null;
  carbsTarget?: number | null;
  fatTarget?: number | null;
  religiousDiet?: ReligiousDiet | null;
  maxCookTimeMinutes?: number | null;
}

/** What the person is told of, and when; each one unstated is the server's. */
export interface NotificationPreferencesSeed {
  id?: string;
  isEmailEnabled?: boolean;
  isPushEnabled?: boolean;
  isExpirationNotificationsEnabled?: boolean;
  expirationNotificationFrequency?: ExpirationFrequency;
  expirationDaysThreshold?: number;
  isLowStockAlertsEnabled?: boolean;
  isPantryChangesEnabled?: boolean;
  isShoppingListUpdatesEnabled?: boolean;
  isCollaborationInvitesEnabled?: boolean;
  isHomeInvitesEnabled?: boolean;
  isSharedListUpdatesEnabled?: boolean;
  isRecipeRecommendationsEnabled?: boolean;
  isMealPlanRemindersEnabled?: boolean;
  isCookingRemindersEnabled?: boolean;
  isWeeklyDigestEnabled?: boolean;
  isMonthlyReportEnabled?: boolean;
  isQuietHoursEnabled?: boolean;
  /** A wall-clock time, `HH:mm`. */
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  quietHoursTimezone?: string | null;
}

/** One restriction of the person's own: one kind, a preference unless said. */
export interface RestrictionSeed {
  id: string;
  diet?: Diet;
  intolerance?: Intolerance;
  healthGoal?: HealthGoal;
  religiousDiet?: ReligiousDiet;
  /** A food avoided, by its catalog item. */
  item?: { id: string; name: string; names?: ItemNames };
  severity?: RestrictionSeverity;
  notes?: string | null;
}

/** A brand on one of the person's lists, under the entry that holds it. */
export interface ListedBrandSeed {
  entryId: string;
  brandId: string;
  name: string;
  reason?: string | null;
}

/** One of the person's brand lists; switched on unless said. */
export interface BrandListSeed {
  id: string;
  name: string;
  isEnabled?: boolean;
  version?: number;
  brands?: readonly ListedBrandSeed[];
}

export interface AccountSeed {
  /** The id the person is signed in under; unstated, the session stays. */
  id?: string;
  /** The system the person reads amounts in; metric unless stated. */
  readsIn?: ReadingSystem;
  /** Whether the person turned prices and budgets on; null never answered. */
  pricesOn?: boolean | null;
  /** The person's other settings; null is an account with no settings row. */
  settings?: SettingsSeed | null;
  /** The person's profile; unstated, the server's own. */
  profile?: ProfileSeed | null;
  /** The profile the person cooks from; none unless stated. */
  dietaryProfile?: DietaryProfileSeed | null;
  /** The person's notification choices; null is an account with none. */
  notifications?: NotificationPreferencesSeed | null;
  /** The person's own restrictions, added in this order. */
  restrictions?: readonly RestrictionSeed[];
  brandLists?: readonly BrandListSeed[];
  /** The home the person's account opens on; none unless stated. */
  defaultHomeId?: string | null;
  /** The account's answer about the server reading receipt photos; unanswered unless stated. */
  receiptPhotoConsent?: { id: string; isGranted: boolean } | null;
  /** Whether the person may open the developer tools, on the row and the session's user. */
  canAccessDevTools?: boolean;
  /** Whether the person's email is verified, on the row and the session's user; verified unless said. */
  isEmailVerified?: boolean;
  /** When the person signed up, on the session's user; unknown unless said. */
  createdAt?: string;
  /** False lands the row but leaves the account's feed unread. */
  held?: boolean;
  /**
   * False lands the row alone, as the account's feed lands a change made on
   * another device: the session's mirror (`useSettingsMirror`) follows it.
   */
  mirrored?: boolean;
}

const pantryItemOrderRow = (order: PantryItemOrder): PantryItemOrderRow => ({
  __typename: 'PantryItemOrderPreference',
  ...order,
});

const profileRow = (profile: ProfileSeed): ProfileRowSeed => ({
  __typename: 'UserProfile',
  firstName: null,
  lastName: null,
  displayName: null,
  bio: null,
  avatar: null,
  phone: null,
  bornOn: null,
  gender: null,
  profileVisibility: 'PRIVATE',
  ...profile,
});

const dietaryProfileRow = ({
  proteinTarget = null,
  carbsTarget = null,
  fatTarget = null,
  ...profile
}: DietaryProfileSeed): DietaryProfileRowSeed => ({
  __typename: 'DietaryProfile',
  cooksFor: null,
  calorieTarget: null,
  proteinTargetGrams: proteinTarget,
  carbsTargetGrams: carbsTarget,
  fatTargetGrams: fatTarget,
  religiousDiet: null,
  maxCookTimeMinutes: null,
  ...profile,
});

// What the server writes beside a new account (notificationPreferencesDefaults).
const notificationPreferencesRow = (
  preferences: NotificationPreferencesSeed,
): NotificationPreferencesRowSeed => ({
  __typename: 'NotificationPreferences',
  id: 'notification-preferences-1',
  isEmailEnabled: false,
  isPushEnabled: false,
  isExpirationNotificationsEnabled: false,
  expirationNotificationFrequency: 'DAILY_MORNING',
  expirationDaysThreshold: 3,
  isLowStockAlertsEnabled: false,
  isPantryChangesEnabled: false,
  isShoppingListUpdatesEnabled: false,
  isCollaborationInvitesEnabled: true,
  isHomeInvitesEnabled: true,
  isSharedListUpdatesEnabled: false,
  isRecipeRecommendationsEnabled: false,
  isMealPlanRemindersEnabled: false,
  isCookingRemindersEnabled: false,
  isWeeklyDigestEnabled: false,
  isMonthlyReportEnabled: false,
  isQuietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  quietHoursTimezone: 'UTC',
  ...preferences,
});

// The account's feed reads restrictions oldest first.
const ADDED_FROM = Date.UTC(2026, 0, 1);

/** A restriction as the API states it, the `index`th added. */
export const restrictionRow = (
  { id, item, severity = 'PREFERENCE', notes = null, ...kind }: RestrictionSeed,
  index = 0,
): DeepPartial<Unmasked<RestatedRestriction_RowFragment>> => ({
  __typename: 'DietaryRestriction',
  id,
  createdAt: new Date(ADDED_FROM + index * 1000).toISOString(),
  diet: kind.diet ?? null,
  intolerance: kind.intolerance ?? null,
  healthGoal: kind.healthGoal ?? null,
  religiousDiet: kind.religiousDiet ?? null,
  item: item
    ? {
        __typename: 'Item',
        id: item.id,
        name: item.name,
        displayNames: displayNames(item.names),
      }
    : null,
  severity,
  notes,
});

const brandListRow = ({
  id,
  name,
  isEnabled = true,
  version = 1,
  brands = [],
}: BrandListSeed) => ({
  __typename: 'BrandList',
  id,
  name,
  isEnabled,
  version,
  entries: brands.map(brand => ({
    __typename: 'BrandListEntry',
    id: brand.entryId,
    reason: brand.reason ?? null,
    version: 1,
    brand: { __typename: 'Brand', id: brand.brandId, name: brand.name },
  })),
});

/** The foods `userId` doesn't like, oldest first, as their account feed lands them. */
export const theDislikedFoods = (
  userId: string,
  ...foods: readonly { id: string; name: string; names?: ItemNames }[]
): Seed => ({
  land() {
    landListRows(
      foods.map(({ id, name, names }, index) => ({
        table: DISLIKED_FOOD_TABLE.name,
        row: {
          id: `user:${userId}:${id}`,
          itemId: id,
          food: {
            __typename: 'Item',
            id,
            name,
            displayNames: displayNames(names),
            version: 1,
          },
          createdAt: new Date(ADDED_FROM + index * 1000).toISOString(),
        },
      })),
    );
  },
});

/**
 * `userId`'s account after an app update that added the list of foods not
 * liked, until the account is read again: its restrictions held as before.
 */
export const dislikesNotRead = (userId: string): Seed => ({
  land() {
    leaveScopeUpdated(SyncScopeKind.User, userId, [
      ACCOUNT_TABLE.name,
      DIETARY_RESTRICTION_TABLE.name,
    ]);
  },
});

/**
 * The account's settings on its row, and in the mirror a session fills from
 * the row as it starts (`useSettingsMirror`); both go after the test. Its
 * restrictions and brand lists land as its feed lands them.
 */
export const anAccount = ({
  id,
  readsIn = 'METRIC',
  pricesOn = false,
  settings: more = {},
  profile,
  dietaryProfile,
  notifications,
  restrictions = [],
  brandLists = [],
  defaultHomeId = null,
  receiptPhotoConsent = null,
  canAccessDevTools,
  isEmailVerified,
  createdAt,
  held = true,
  mirrored = true,
}: AccountSeed = {}): Seed => ({
  land() {
    if (id) {
      useStore.setState({
        user: {
          id,
          email: null,
          isEmailVerified: isEmailVerified ?? true,
          isOnboarded: true,
        },
      });
    }
    const { user } = useStore.getState();
    if (user) {
      useStore.setState({
        user: {
          ...user,
          ...(canAccessDevTools === undefined ? {} : { canAccessDevTools }),
          ...(isEmailVerified === undefined ? {} : { isEmailVerified }),
        },
      });
    }
    const { pantryItemOrder, ...stated } = more ?? {};
    const settings = more && {
      preferredUnitSystem: readsIn,
      deviceUnitSystem: readsIn,
      isBudgetAndPricesEnabled: pricesOn,
      ...stated,
      ...(pantryItemOrder && {
        pantryItemOrder: pantryItemOrderRow(pantryItemOrder),
      }),
    };
    writeUserSettings(settings, {
      dietaryProfile: dietaryProfile && dietaryProfileRow(dietaryProfile),
      ...(profile === undefined
        ? {}
        : { profile: profile && profileRow(profile) }),
      ...(notifications === undefined
        ? {}
        : {
            notificationPreferences:
              notifications && notificationPreferencesRow(notifications),
          }),
      canAccessDevTools,
      isEmailVerified,
      defaultHomeId,
      receiptPhotoReadingConsent: receiptPhotoConsent && {
        __typename: 'ConsentRecord',
        ...receiptPhotoConsent,
      },
      held,
    });
    // After the row: with no session yet, landing it signs its owner in.
    if (createdAt !== undefined) {
      useStore.setState(state => ({
        user: state.user && { ...state.user, createdAt },
      }));
    }
    if (restrictions.length > 0) landListSeed(restrictions.map(restrictionRow));
    if (brandLists.length > 0) landListSeed(brandLists.map(brandListRow));
    if (mirrored) useStore.getState().mirrorSettings(mirroredFrom(settings));
  },
});
