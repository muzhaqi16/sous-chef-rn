import { skipToken, useQuery } from '@apollo/client/react';
import { extractNodes } from '#utils/connectionUtils';
import { firstNonBlank } from '#domain/firstNonBlank';
import { personName } from '#utils/formatters/memberFormatters';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { useDataState } from '#hooks/app/useDataState';
import { useUser } from '#store/useAppStore';
import type { PendingInvite } from '#features/onboarding/domain/pendingInvite';
import { GetMyPendingInvitesDocument } from './useOnboardingInvites.generated';

/** The account's pending home invitations, for the setup screen's cards. */
export function useOnboardingInvites() {
  const userId = useUser()?.id;
  const { data, loading, error, refetch } = useQuery(
    GetMyPendingInvitesDocument,
    userId ? {} : skipToken,
  );
  const held = usePreservedQueryData(data, undefined, userId ?? '');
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
    loading: !userId || (loading && !held),
    state,
    /** Asks the server again, as a retry after a failed read. */
    refetch: () => {
      void refetch();
    },
  };
}
