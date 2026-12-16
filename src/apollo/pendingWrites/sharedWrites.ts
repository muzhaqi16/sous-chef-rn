import { ACCOUNT_TABLE } from '#entities/account/accountRows.generated';
import {
  accountPartMutator,
  accountRowOrder,
  settingsLeftToSend,
  settingsMutator,
} from '#entities/account/accountWrites';
import {
  CompleteOnboardingDocument,
  UpdateUserPreferencesDocument,
  UpdateUserProfileDocument,
} from '#operations/auth/user.generated';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import { defineRowWrite, type RegisteredRowWrite } from './defineRowWrite';

// The account's writes: sent from several features, the kit and the auth
// service, so they belong to the kernel. Each edits the account's row.
export const updateUserPreferencesWrite = defineRowWrite(
  UpdateUserPreferencesDocument,
  {
    ...accountRowOrder,
    rows: settingsMutator,
    narrowsEarlier: settingsLeftToSend,
  },
);
export const updateNotificationPreferencesWrite = defineRowWrite(
  UpdateNotificationPreferencesDocument,
  {
    ...accountRowOrder,
    rows: accountPartMutator('notificationPreferences'),
  },
);
export const completeOnboardingWrite = defineRowWrite(
  CompleteOnboardingDocument,
  { ...accountRowOrder, rows: entityFieldsMutator([ACCOUNT_TABLE]) },
);
export const updateUserProfileWrite = defineRowWrite(
  UpdateUserProfileDocument,
  {
    ...accountRowOrder,
    rows: accountPartMutator('profile'),
  },
);

export const SHARED_ROW_WRITES: readonly RegisteredRowWrite[] = [
  updateUserPreferencesWrite,
  updateNotificationPreferencesWrite,
  completeOnboardingWrite,
  updateUserProfileWrite,
];
