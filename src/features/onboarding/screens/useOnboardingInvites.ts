import { skipToken, useQuery } from '@apollo/client/react';
import { extractNodes } from '#utils/connectionUtils';
import { firstNonBlank } from '#domain/firstNonBlank';
import { personName } from '#utils/formatters/memberFormatters';
import { usePreservedValue } from '#hooks/utils/usePreservedValue';
import { useDataState, type DataState } from '#hooks/app/useDataState';
import { useAccountUser, useUsesWithoutAccount } from '#store/useAppStore';
import type { PendingInvite } from '#features/onboarding/domain/pendingInvite';
import { GetMyPendingInvitesDocument } from './useOnboardingInvites.generated';

const NO_INVITES: DataState = 'empty';

/**
 * The account's pending home invitations, for the setup screen's cards; none
 * for a person with no account, whom nobody can invite.
 */
export function useOnboardingInvites() {
  const userId = useAccountUser()?.id;
  const withoutAccount = useUsesWithoutAccount();
  const { data, loading, error, refetch } = useQuery(
    GetMyPendingInvitesDocument,
    userId ? {} : skipToken,
  );
  const held = usePreservedValue(data, undefined, userId ?? '');
  const invites: PendingInvite[] = extractNodes(
    held?.me?.pendingHomeInvitesConnection,
  ).map(invite => ({
    id: invite.id,
    homeName: invite.home.name,
    role: invite.role,
    inviterName:
      firstNonBlank(invite.inviterName, personName(invite.inviter)) ?? null,
  }));
  const state = useDataState({
    loading,
    error,
    hasResult: held !== undefined,
    isEmpty: invites.length === 0,
    skipped: !userId,
  });
  return {
    invites,
    loading: !withoutAccount && (!userId || (loading && !held)),
    state: withoutAccount ? NO_INVITES : state,
    /** Asks the server again, as a retry after a failed read. */
    refetch: () => {
      void refetch();
    },
  };
}
