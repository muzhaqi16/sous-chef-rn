import type { OperationVariables } from '@apollo/client';
import { dropUnitSystemAnswers } from '#apollo/utils/unitSystemAnswers';
import { ACCOUNT_TABLE } from '#entities/user/accountRows.generated';
import {
  accountPartMutator,
  accountRowOrder,
} from '#entities/user/accountWrites';
import {
  CompleteOnboardingDocument,
  UpdateUserPreferencesDocument,
  UpdateUserProfileDocument,
} from '#operations/auth/user.generated';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import { isRecord } from '#utils/isRecord';
import { defineRowWrite, type RegisteredRowWrite } from './defineRowWrite';

const setsUnitSystem = ({ input }: OperationVariables): boolean =>
  isRecord(input) &&
  isRecord(input.regional) &&
  input.regional.preferredUnitSystem !== undefined;

// The account's writes: sent from several features, the kit and the auth
// service, so they belong to the kernel. Each edits the account's row.
export const updateUserPreferencesWrite = defineRowWrite(
  UpdateUserPreferencesDocument,
  {
    ...accountRowOrder,
    rows: accountPartMutator('settings', { answerStatesRow: true }),
    // A picker's answers in the old unit system are Apollo's.
    apollo: {
      online: {
        commit: (cache, { variables }) => {
          if (setsUnitSystem(variables)) dropUnitSystemAnswers(cache);
        },
      },
    },
  },
);
export const updateNotificationPreferencesWrite = defineRowWrite(
  UpdateNotificationPreferencesDocument,
  {
    ...accountRowOrder,
    rows: accountPartMutator('notificationPreferences', {
      answerStatesRow: false,
    }),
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
    rows: accountPartMutator('profile', { answerStatesRow: false }),
  },
);

export const SHARED_ROW_WRITES: readonly RegisteredRowWrite[] = [
  updateUserPreferencesWrite,
  updateNotificationPreferencesWrite,
  completeOnboardingWrite,
  updateUserProfileWrite,
];
