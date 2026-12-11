import { useMutation } from '@apollo/client/react';
import { AddCollaboratorDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import type { CollaboratorRole } from '#entities/shoppingList/domain/collaborator';
import { settleMutation } from '#apollo/utils/settleMutation';
import { trackInviteShared } from '#services/telemetry/growthEvents';

/** Invite someone to a list by email; the feed brings the collaborator's row. */
export function useInviteCollaborator(listId: string) {
  const [shareList] = useMutation(AddCollaboratorDocument);

  /** @returns whether the invite was sent. */
  const inviteCollaborator = async (
    email: string,
    role: CollaboratorRole,
    failureMessage: string,
  ): Promise<boolean> => {
    const settled = await settleMutation(
      () =>
        shareList({
          variables: { input: { shoppingListId: listId, email, role } },
        }),
      { document: AddCollaboratorDocument, fallback: failureMessage },
    );
    if (settled.status === 'failed') return false;
    trackInviteShared('list', 'email');
    return true;
  };

  return { inviteCollaborator };
}
