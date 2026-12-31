import { requireApolloClient } from '#apollo/clientRegistry';
import {
  leftOut,
  NOTHING_SENT,
  sendAtHeldVersion,
  sendOf,
  uploadOf,
  type DeviceUploads,
  type UploadSend,
} from '#apollo/deviceUpload/deviceUploads';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import {
  ACCOUNT_TABLE,
  DIETARY_RESTRICTION_TABLE,
  type AccountFields,
  type DietaryRestrictionFields,
} from '#entities/account/accountRows.generated';
import { isMilderSeverity, restrictionLabel } from '#domain/dietary';
import {
  RestrictionSeverity,
  type RestrictionKindInput,
  type UpdateProfileInput,
} from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import {
  CompleteOnboardingDocument,
  UpdateUserPreferencesDocument,
  UpdateUserProfileDocument,
} from '#operations/auth/user.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import {
  AddDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
  UpdateDietaryRestrictionDocument,
} from '#operations/user/user.generated';
import {
  HeldReligiousDietDocument,
  HeldRestrictionsDocument,
} from './deviceUpload.generated';
import { severityChangeInput } from './restrictionRaises';

const t = translateIn('profile');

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

/**
 * The person's religious diet, for an account with a profile of its own. A
 * profile holds one: the API refuses a second, and the same one is held already.
 */
function religiousDietSends({ dietaryProfile }: AccountFields): UploadSend[] {
  const religiousDiet = dietaryProfile?.religiousDiet;
  if (!religiousDiet) return [];
  return [
    sendAtHeldVersion(
      () => {
        const client = requireApolloClient();
        return rawQuery(client, HeldReligiousDietDocument, {});
      },
      AddDietaryRestrictionDocument,
      ({ me }) =>
        me?.dietaryProfile?.religiousDiet === religiousDiet
          ? null
          : {
              input: {
                restrictionKind: { religiousDiet },
                // What the API gives one stated with the profile.
                severity: RestrictionSeverity.Preference,
              },
            },
    ),
  ];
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

/**
 * An account that restricts the same thing answers an add with its own, which
 * is then still to take the severity stated on the phone, where stricter.
 */
const raisedToStated = ({
  diet,
  healthGoal,
  intolerance,
  severity,
}: DietaryRestrictionFields): UploadSend =>
  sendAtHeldVersion(
    () => {
      const client = requireApolloClient();
      return rawQuery(client, HeldRestrictionsDocument, {});
    },
    UpdateDietaryRestrictionDocument,
    ({ me }) => {
      const held = me?.dietaryProfile?.restrictions.find(
        other =>
          other.diet === diet &&
          other.healthGoal === healthGoal &&
          other.intolerance === intolerance,
      );
      return held && isMilderSeverity(held.severity, severity)
        ? {
            input: severityChangeInput(
              { id: held.id, severity },
              held.severity,
            ),
          }
        : null;
    },
  );

/**
 * A new account takes the phone's settings, and an existing one keeps its own.
 * Both take what the person can't eat, which nothing may drop without a word.
 */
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
    sends: (account, { account: receiving }) => ({
      create: null,
      details:
        receiving === 'new'
          ? accountDetails(account)
          : religiousDietSends(account),
    }),
    finish: ({ defaultHomeId }, { account: receiving }) =>
      receiving === 'new' && defaultHomeId
        ? [sendOf(MarkHomeAsDefaultDocument, { input: { id: defaultHomeId } })]
        : [],
    // The one thing of it an existing account is sent is the religious diet.
    label: ({ displayName, dietaryProfile }, { account: receiving }) =>
      receiving === 'new'
        ? displayName ?? ''
        : restrictionLabel({ religiousDiet: dietaryProfile?.religiousDiet }, t),
  }),
  dietary_restriction: uploadOf(DIETARY_RESTRICTION_TABLE, {
    kindKey: 'dietary_restriction',
    leavesOut: {
      item: 'Avoiding a food needs an account',
      religiousDiet: 'The dietary profile states it',
    },
    after: ['account'],
    sends: (restriction, { account: receiving }) => {
      const restrictionKind = restrictionKindOf(restriction);
      if (!restrictionKind) return NOTHING_SENT;
      return {
        create: sendOf(AddDietaryRestrictionDocument, {
          input: {
            id: restriction.id,
            restrictionKind,
            severity: restriction.severity,
            notes: restriction.notes,
          },
        }),
        details: receiving === 'existing' ? [raisedToStated(restriction)] : [],
      };
    },
    label: restriction => restrictionLabel(restriction, t),
  }),
  brand_list: leftOut('Brand lists need an account'),
  brand_list_entry: leftOut('Brand lists need an account'),
  disliked_food: leftOut('Finding a food to dislike needs an account'),
} satisfies DeviceUploads;
