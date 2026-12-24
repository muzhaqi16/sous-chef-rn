import { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { RemoveCollaboratorDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { settleMutation } from '#apollo/utils/settleMutation';
import { useTranslation } from '#i18n';

interface LeaveCallbacks {
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
}

/**
 * Takes a collaborator off a list: another member, or the viewer leaving it.
 * The feed takes the collaborator's row away.
 */
export function useRemoveCollaborator() {
  const { t } = useTranslation('shoppingList');
  const [removeMember] = useMutation(RemoveCollaboratorDocument);
  const [leaving, setLeaving] = useState(false);

  const remove = (
    collaboratorId: string,
    options: { fallback: string; present?: 'none' },
  ) =>
    settleMutation(
      () => removeMember({ variables: { input: { id: collaboratorId } } }),
      { document: RemoveCollaboratorDocument, removal: true, ...options },
    );

  /** `true` once the member is removed; a refusal is alerted here. */
  const removeCollaborator = async (memberId: string): Promise<boolean> => {
    const settled = await remove(memberId, {
      fallback: t('errors.removeMemberFailed'),
    });
    return settled.status !== 'failed';
  };

  /** The viewer's own entry; the caller shows a refusal through `onError`. */
  const leaveList = (collaboratorId: string, callbacks?: LeaveCallbacks) =>
    executeWithLoadingState(
      async () => {
        const settled = await remove(collaboratorId, {
          fallback: t('shoppingListScreens.failedToLeave'),
          present: 'none',
        });
        if (settled.status === 'failed') callbacks?.onError?.(settled.failure);
        else callbacks?.onSuccess?.();
      },
      setLeaving,
      callbacks?.onError,
    );

  return { removeCollaborator, leaveList, leaving };
}
