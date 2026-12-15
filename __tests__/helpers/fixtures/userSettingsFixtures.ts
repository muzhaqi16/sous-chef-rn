import type { AccountFields } from '#entities/account/accountRows.generated';
import {
  PantryItemOrderField,
  SortOrder,
  UnitSystem,
} from '#graphql/generated/schemaTypes';
import { seedAccount } from '#/test-utils/scopeRowSeed';
import { useStore } from '#store';

type Settings = NonNullable<AccountFields['settings']>;
/** What a seed states of the profile; the rest is completed from the SDL. */
export type DietaryProfileRowSeed = Partial<
  NonNullable<AccountFields['dietaryProfile']>
>;
/** What a seed states of the person's profile; the rest from the SDL. */
export type ProfileRowSeed = Partial<NonNullable<AccountFields['profile']>>;
/** The person's pantry order, as the row holds it. */
export type PantryItemOrderRow = NonNullable<
  AccountFields['settings']
>['pantryItemOrder'];
/** The account's receipt-photo answer, as the row holds it. */
export type ConsentRowSeed = NonNullable<
  AccountFields['receiptPhotoReadingConsent']
>;
/** The person's notification choices, as the row holds them. */
export type NotificationPreferencesRowSeed = NonNullable<
  AccountFields['notificationPreferences']
>;

/** Who the settings belong to when a suite has signed nobody in. */
const SETTINGS_OWNER = {
  id: 'user-1',
  email: 'cook@example.com',
  isEmailVerified: true,
  isOnboarded: true,
};

/**
 * Seeds the signed-in account's settings whole on its row, so a settings
 * reader answers with no request; with nobody signed in, `user-1` is. Writing
 * it again changes a setting; null seeds an account with no settings row.
 * `dietaryProfile`, `profile` and `notificationPreferences`, when stated, land
 * beside them; `held: false`
 * leaves the account's feed unread. The suite opens the replica the row lands in.
 */
export function writeUserSettings(
  overrides: Partial<Omit<Settings, '__typename' | 'id'>> | null = {},
  {
    dietaryProfile,
    profile,
    notificationPreferences,
    canAccessDevTools,
    isEmailVerified,
    defaultHomeId = null,
    receiptPhotoReadingConsent = null,
    held = true,
  }: {
    dietaryProfile?: DietaryProfileRowSeed | null;
    profile?: ProfileRowSeed | null;
    notificationPreferences?: NotificationPreferencesRowSeed | null;
    canAccessDevTools?: boolean;
    isEmailVerified?: boolean;
    defaultHomeId?: string | null;
    receiptPhotoReadingConsent?: ConsentRowSeed | null;
    held?: boolean;
  } = {},
) {
  const userId = useStore.getState().user?.id ?? SETTINGS_OWNER.id;
  if (!useStore.getState().user) useStore.setState({ user: SETTINGS_OWNER });
  seedAccount(
    {
      id: userId,
      defaultHomeId,
      receiptPhotoReadingConsent,
      ...(dietaryProfile === undefined ? {} : { dietaryProfile }),
      ...(profile === undefined ? {} : { profile }),
      ...(notificationPreferences === undefined
        ? {}
        : { notificationPreferences }),
      ...(canAccessDevTools === undefined ? {} : { canAccessDevTools }),
      ...(isEmailVerified === undefined ? {} : { isEmailVerified }),
      settings: overrides && {
        __typename: 'UserSettings',
        id: 'settings-1',
        isTutorialsEnabled: true,
        isPartnerSharingEnabled: false,
        isPersonalizedAdsEnabled: false,
        preferredUnitSystem: UnitSystem.System,
        deviceUnitSystem: UnitSystem.Metric,
        language: 'en-US',
        timezone: 'America/New_York',
        preferredCurrency: 'USD',
        isStoreModeEnabled: true,
        isBudgetAndPricesEnabled: null,
        isShoppingListItemImagesEnabled: true,
        pantryItemOrder: {
          __typename: 'PantryItemOrderPreference',
          field: PantryItemOrderField.AddedAt,
          direction: SortOrder.Desc,
        },
        tutorialProgressKeys: [],
        lastUnpromptedTutorialAt: null,
        ...overrides,
      },
    },
    { held },
  );
}

/** `writeUserSettings` with a unit system, for `useReadingSystem`. */
export function writeUnitSystemSettings(
  preferredUnitSystem: UnitSystem,
  deviceUnitSystem: UnitSystem,
) {
  writeUserSettings({ preferredUnitSystem, deviceUnitSystem });
}
