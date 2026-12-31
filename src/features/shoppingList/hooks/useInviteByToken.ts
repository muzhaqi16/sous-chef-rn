import { skipToken, useFragment, useQuery } from '@apollo/client/react';
import {
  useAnswerHomeInvite,
  type HomeInviteAnswer,
} from '#features/home/hooks/useAnswerHomeInvite';
import {
  useAnswerListInvite,
  type ListInviteAnswer,
} from '#features/shoppingList/hooks/useAnswerListInvite';
import { presentFailure } from '#utils/errors/presentFailure';
import { useDataState } from '#hooks/app/useDataState';
import {
  CollaboratorStatus,
  InviteStatus,
} from '#graphql/generated/schemaTypes';
import {
  AcceptInvite_ShoppingListInviteFragmentDoc,
  AcceptInvite_HomeInviteFragmentDoc,
  GetHomeInviteByTokenDocument,
  GetShoppingListInviteByTokenDocument,
} from '#features/shoppingList/hooks/useInviteByToken.generated';
import type { CollaboratorRole } from '#entities/shoppingList/domain/collaborator';
import type { MembershipRole } from '#entities/home/domain/home';
import type { InviteDisplay } from '#features/shoppingList/domain/invite';

import { useVerifiedEmailGate } from '#hooks/auth/useEmailVerification';

export type InvitationType = 'shopping_list' | 'home' | 'unknown';

/** False when the write failed, after alerting why. */
const answered = (result: HomeInviteAnswer | ListInviteAnswer): boolean => {
  if (result.status === 'done') return true;
  presentFailure(result.failure);
  return false;
};

/**
 * Resolve an invite straight from a deep-link token, and accept or decline it.
 * The token is the credential because the invite may not be in the user's
 * cached pending list on a fresh device.
 */
export function useInviteByToken(token: string | undefined) {
  const { requireVerifiedEmail } = useVerifiedEmailGate();
  // No notification behind a link: the invite is named by its token alone.
  const { acceptHomeInvite, declineHomeInvite } = useAnswerHomeInvite();
  const { acceptListInvite, declineListInvite } = useAnswerListInvite();
  const homeQuery = useQuery(
    GetHomeInviteByTokenDocument,
    token ? { variables: { token } } : skipToken,
  );
  const listQuery = useQuery(
    GetShoppingListInviteByTokenDocument,
    token ? { variables: { token } } : skipToken,
  );
  const homeInviteData = homeQuery.data;
  const listInviteData = listQuery.data;

  // A spent token still names its invite, so only a pending one can be answered.
  const listMatch = listInviteData?.shoppingListInviteByToken;
  const homeMatch = homeInviteData?.homeInviteByToken;
  const shoppingListInvite =
    listMatch?.status === CollaboratorStatus.Pending ? listMatch : null;
  const homeInvite =
    homeMatch?.status === InviteStatus.Pending ? homeMatch : null;

  // Unmask display fields (pattern B — resilient fallback). The queries already
  // select these, so the cache has them without a spread.
  const listFragment = useFragment({
    fragment: AcceptInvite_ShoppingListInviteFragmentDoc,
    fragmentName: 'AcceptInvite_shoppingListInvite',
    from: shoppingListInvite ?? null,
  });
  const homeFragment = useFragment({
    fragment: AcceptInvite_HomeInviteFragmentDoc,
    fragmentName: 'AcceptInvite_homeInvite',
    from: homeInvite ?? null,
  });

  const invitationType: InvitationType = shoppingListInvite
    ? 'shopping_list'
    : homeInvite
    ? 'home'
    : 'unknown';

  // An unresolved invite has nothing to send; the screen explains it first.
  const accept = async (inviteToken: string): Promise<boolean> => {
    if (invitationType === 'unknown') return false;
    // The API refuses an accept from an unverified email; the gate says so and
    // offers the way to verify, with the invite still pending afterwards.
    if (!requireVerifiedEmail()) return false;
    return answered(
      invitationType === 'home'
        ? await acceptHomeInvite({ token: inviteToken })
        : await acceptListInvite({ token: inviteToken }),
    );
  };

  const decline = async (inviteToken: string): Promise<boolean> => {
    if (invitationType === 'unknown') return false;
    return answered(
      invitationType === 'home'
        ? await declineHomeInvite({ token: inviteToken })
        : await declineListInvite({ token: inviteToken }),
    );
  };

  const inviteDisplay: InviteDisplay | null =
    shoppingListInvite && listFragment.complete
      ? {
          inviterName: listFragment.data.inviterName,
          inviter: listFragment.data.inviter,
          name: listFragment.data.shoppingList.name,
          description: listFragment.data.shoppingList.description,
        }
      : homeInvite && homeFragment.complete
      ? {
          inviterName: homeFragment.data.inviterName,
          inviter: homeFragment.data.inviter,
          name: homeFragment.data.home.name,
          description: null,
        }
      : null;
  const inviteRole: CollaboratorRole | MembershipRole | null =
    (invitationType === 'home' ? homeInvite?.role : shoppingListInvite?.role) ??
    null;

  // A token names one kind of invite, so the other query answers null.
  const inviteState = useDataState({
    loading: homeQuery.loading || listQuery.loading,
    error: homeQuery.error ?? listQuery.error,
    hasResult: homeInviteData !== undefined || listInviteData !== undefined,
    isEmpty: !shoppingListInvite && !homeInvite,
    skipped: !token,
  });

  return {
    invitationType,
    inviteState,
    retry: () => {
      void homeQuery.refetch();
      void listQuery.refetch();
    },
    inviteRole,
    inviteDisplay,
    accept,
    decline,
  };
}
