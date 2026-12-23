import { useMutation, useQuery } from '@apollo/client/react';
import {
  DeleteAccountDocument,
  AccountDeletionEligibilityDocument,
} from '#operations/auth/user.generated';
import { settleMutation } from '#apollo/utils/settleMutation';
import { useTranslation } from '#i18n';
import { errorCopy } from '#services/errorService';
import type { DeletionBlocker } from '#features/profile/domain/accountDeletion';

/** Whether this account may be deleted, what blocks it, and the delete itself. */
export function useDeleteAccount() {
  const { t } = useTranslation('profile');
  const {
    data,
    loading: checkingEligibility,
    error: eligibilityError,
    refetch,
  } = useQuery(AccountDeletionEligibilityDocument, {
    fetchPolicy: 'network-only',
    refetchOn: false,
  });

  const [deleteAccountMutation] = useMutation(DeleteAccountDocument);

  /** True only once the server confirms the account is gone; a failure is alerted. */
  const deleteAccount = async (): Promise<boolean> => {
    const settled = await settleMutation(() => deleteAccountMutation(), {
      document: DeleteAccountDocument,
      fallback: t('account.deleteGenericError'),
    });
    return settled.status === 'applied';
  };

  return {
    canDelete: data?.accountDeletionEligibility.canDelete ?? false,
    blockers: (data?.accountDeletionEligibility.blockers ?? []).map(
      (blocker): DeletionBlocker => ({
        type: blocker.type,
        resourceId: blocker.resourceId,
        resourceName: blocker.resourceName,
        memberCount: blocker.memberCount,
        collaboratorCount: blocker.collaboratorCount,
      }),
    ),
    checkingEligibility,
    eligibilityErrorMessage: eligibilityError
      ? errorCopy(eligibilityError, t, t('account.deleteGenericError'))
      : null,
    refetchEligibility: (): void => {
      void refetch();
    },
    deleteAccount,
  };
}
