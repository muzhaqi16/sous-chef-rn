import {
  leftOut,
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
import type { RestrictionKindInput } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import {
  CompleteOnboardingDocument,
  UpdateUserPreferencesDocument,
  UpdateUserProfileDocument,
} from '#operations/auth/user.generated';
import {
  AddDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';

/** What the person set up on the phone, which a new account starts with. */
function accountSends(account: AccountFields): UploadSend[] {
  const { profile, settings, dietaryProfile } = account;
  const sends: UploadSend[] = [];
  if (profile) {
    sends.push(
      sendOf(UpdateUserProfileDocument, {
        input: {
          displayName: profile.displayName,
          firstName: profile.firstName,
          lastName: profile.lastName,
          bio: profile.bio,
          phone: profile.phone,
          bornOn: profile.bornOn,
          gender: profile.gender,
        },
      }),
    );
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
    after: [],
    sends: (account, { account: receiving }) =>
      receiving === 'new' ? accountSends(account) : [],
    label: account => account.displayName ?? '',
  }),
  dietary_restriction: uploadOf(DIETARY_RESTRICTION_TABLE, {
    after: ['account'],
    sends: (restriction, { account }) => {
      const restrictionKind = restrictionKindOf(restriction);
      return account === 'new' && restrictionKind
        ? [
            sendOf(AddDietaryRestrictionDocument, {
              input: {
                id: restriction.id,
                restrictionKind,
                severity: restriction.severity,
                notes: restriction.notes,
              },
            }),
          ]
        : [];
    },
    label: restriction => restrictionLabel(restriction, t),
  }),
  brand_list: leftOut('Brand lists need an account'),
  brand_list_entry: leftOut('Brand lists need an account'),
} satisfies DeviceUploads;
