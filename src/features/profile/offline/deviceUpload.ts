import {
  leftOut,
  NOTHING_SENT,
  sendOf,
  uploadOf,
  type DeviceUploads,
  type UploadSend,
} from '#apollo/deviceUpload/deviceUploads';
import {
  ACCOUNT_TABLE,
  DIETARY_RESTRICTION_TABLE,
  type AccountFields,
  type DietaryRestrictionFields,
} from '#entities/account/accountRows.generated';
import { restrictionLabel } from '#domain/dietary';
import type {
  RestrictionKindInput,
  UpdateProfileInput,
} from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import {
  CompleteOnboardingDocument,
  UpdateUserPreferencesDocument,
  UpdateUserProfileDocument,
} from '#operations/auth/user.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import {
  AddDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';

/** Without its empty fields: a null clears the account's own, as the name typed at sign-up. */
const filledIn = (profile: UpdateProfileInput): UpdateProfileInput =>
  Object.fromEntries(
    Object.entries(profile).filter(([, value]) => value !== null),
  );

/** What the person set up on the phone: an account has its row already, and takes each apart. */
function accountDetails(account: AccountFields): UploadSend[] {
  const { profile, settings, dietaryProfile } = account;
  const sends: UploadSend[] = [];
  if (profile) {
    const input = filledIn({
      displayName: profile.displayName,
      firstName: profile.firstName,
      lastName: profile.lastName,
      bio: profile.bio,
      phone: profile.phone,
      bornOn: profile.bornOn,
      gender: profile.gender,
    });
    if (Object.keys(input).length > 0) {
      sends.push(sendOf(UpdateUserProfileDocument, { input }));
    }
  }
  if (settings) {
    sends.push(
      sendOf(UpdateUserPreferencesDocument, {
        input: {
          regional: {
            locale: settings.locale,
            preferredCurrency: settings.preferredCurrency,
            preferredUnitSystem: settings.preferredUnitSystem,
            timezone: settings.timezone,
          },
          shopping: {
            isBudgetAndPricesEnabled: settings.isBudgetAndPricesEnabled,
            isShoppingListItemImagesEnabled:
              settings.isShoppingListItemImagesEnabled,
            isStoreModeEnabled: settings.isStoreModeEnabled,
          },
          pantry: {
            pantryItemOrder: {
              field: settings.pantryItemOrder.field,
              direction: settings.pantryItemOrder.direction,
            },
          },
          ui: { isTutorialsEnabled: settings.isTutorialsEnabled },
          tutorialProgress: {
            addTutorialProgressKeys: settings.tutorialProgressKeys,
            lastUnpromptedTutorialAt: settings.lastUnpromptedTutorialAt,
          },
        },
      }),
    );
  }
  if (dietaryProfile) {
    sends.push(
      sendOf(UpdateDietaryProfileDocument, {
        input: {
          calorieTarget: dietaryProfile.calorieTarget,
          carbsTargetGrams: dietaryProfile.carbsTargetGrams,
          fatTargetGrams: dietaryProfile.fatTargetGrams,
          proteinTargetGrams: dietaryProfile.proteinTargetGrams,
          cooksFor: dietaryProfile.cooksFor,
          maxCookTimeMinutes: dietaryProfile.maxCookTimeMinutes,
          religiousDiet: dietaryProfile.religiousDiet,
        },
      }),
    );
  }
  if (account.isOnboarded) {
    sends.push(sendOf(CompleteOnboardingDocument, {}));
  }
  return sends;
}

// A religious diet goes with the dietary profile, which holds one.
const restrictionKindOf = ({
  diet,
  healthGoal,
  intolerance,
}: DietaryRestrictionFields): RestrictionKindInput | null =>
  diet
    ? { diet }
    : healthGoal
    ? { healthGoal }
    : intolerance
    ? { intolerance }
    : null;

/** A new account takes the phone's settings; an existing one keeps its own. */
export const PROFILE_DEVICE_UPLOADS = {
  account: uploadOf(ACCOUNT_TABLE, {
    kindKey: 'account',
    leavesOut: {
      id: 'An account has its own',
      email: 'The sign-up states it',
      isEmailVerified: 'The sign-up states it',
      canAccessDevTools: 'The server grants it',
      role: 'The server grants it',
      displayName: 'The profile states it',
      'profile.id': 'An account has its own',
      'profile.avatar': 'A photo needs an account',
      'profile.profileVisibility': 'Set only with an account',
      notificationPreferences: 'Notifications need an account',
      receiptPhotoReadingConsent: 'Reading a receipt needs an account',
      'settings.deviceUnitSystem': 'Each device reads its own',
      'settings.isPartnerSharingEnabled': 'No screen sets it',
      'settings.isPersonalizedAdsEnabled': 'No screen sets it',
    },
    after: [],
    sends: (account, { account: receiving }) =>
      receiving === 'new'
        ? { create: null, details: accountDetails(account) }
        : NOTHING_SENT,
    finish: ({ defaultHomeId }, { account: receiving }) =>
      receiving === 'new' && defaultHomeId
        ? [sendOf(MarkHomeAsDefaultDocument, { input: { id: defaultHomeId } })]
        : [],
    label: account => account.displayName ?? '',
  }),
  dietary_restriction: uploadOf(DIETARY_RESTRICTION_TABLE, {
    kindKey: 'dietary_restriction',
    leavesOut: {
      item: 'Avoiding a food needs an account',
      religiousDiet: 'The dietary profile states it',
    },
    after: ['account'],
    sends: (restriction, { account }) => {
      const restrictionKind = restrictionKindOf(restriction);
      if (account !== 'new' || !restrictionKind) return NOTHING_SENT;
      return {
        create: sendOf(AddDietaryRestrictionDocument, {
          input: {
            id: restriction.id,
            restrictionKind,
            severity: restriction.severity,
            notes: restriction.notes,
          },
        }),
        details: [],
      };
    },
    label: restriction => restrictionLabel(restriction, t),
  }),
  brand_list: leftOut('Brand lists need an account'),
  brand_list_entry: leftOut('Brand lists need an account'),
} satisfies DeviceUploads;
