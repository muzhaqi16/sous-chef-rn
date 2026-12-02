/** Invite, preview-by-code, and join-by-code mutations. */

import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useLazyQuery, useMutation } from '@apollo/client/react';
import {
  InviteToHomeDocument,
  JoinHomeByCodeDocument,
  ResolveShareLinkDocument,
  type GetHomesQuery,
} from '#operations/home/home.generated';
import { homeLink } from '#features/home/utils/shareLink';
import { ErrorCode, MembershipRole } from '#graphql/generated/schemaTypes';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { settleMutation } from '#apollo/utils/settleMutation';
import { createAddToParentConnectionUpdater } from '#apollo/utils/cacheUpdaters';
import { t } from '#i18n';
import { trackInviteShared, trackJoined } from '#domain/growthEvents';
import { errorService, localizedErrorMessage } from '#services/errorService';

const addInviteToHomeCache = createAddToParentConnectionUpdater(
  'Home',
  'invitesConnection',
  'HomeInvite',
);

type HomeNode = NonNullable<
  GetHomesQuery['me']
>['homesConnection']['edges'][number]['node'];

interface UseHomeInvitationsOptions {
  homes: HomeNode[] | null;
  refetch: () => Promise<void>;
  setSelectedHomeId: (homeId: string) => void;
}

export function useHomeInvitations({
  homes,
  refetch,
  setSelectedHomeId,
}: UseHomeInvitationsOptions) {
  const [inviteUserMutation] = useMutation(InviteToHomeDocument, {
    update: (cache, { data }, { variables }) => {
      const payload = appliedPayload(data);
      if (!payload || !variables) return;

      try {
        addInviteToHomeCache(
          cache,
          variables.input.homeId,
          payload.homeInvite,
          { position: 'end' },
        );
      } catch (cacheError) {
        errorService.reportError(cacheError, {
          operation: 'Cache update failed for inviteUser:',
        });
      }
    },
  });

  // No optimistic write: the payload carries only the Membership, not the
  // Home, so the homes list is refetched for the complete row.
  const [joinHomeByCodeMutation, { loading: joiningByCode }] = useMutation(
    JoinHomeByCodeDocument,
    {
      update: (_cache, { data }) => {
        if (!appliedPayload(data)) return;

        refetch().catch((refetchError: unknown) => {
          errorService.reportError(refetchError, {
            operation: 'Failed to refetch homes after join:',
          });
        });
      },
    },
  );

  // Preview home by join code query
  const [resolveShareLink, { loading: loadingPreview, data: previewData }] =
    useLazyQuery(ResolveShareLinkDocument, {
      // Every lookup asks the server; without `nextFetchPolicy` a repeat
      // lookup of the same code is answered from the cache.
      fetchPolicy: 'network-only',
      nextFetchPolicy: 'network-only',
      refetchOn: false,
    });

  /**
   * The localized reason the invite was not sent, or null once it was. A
   * refusal is returned rather than alerted so the invite modal shows it inline
   * and stays open.
   */
  const inviteUserToHome = async (
    homeId: string,
    email: string,
    role: MembershipRole = MembershipRole.Member,
  ): Promise<string | null> => {
    const settled = await settleMutation(
      () =>
        inviteUserMutation({
          variables: { input: { homeId, email: email.trim(), role } },
        }),
      {
        document: InviteToHomeDocument,
        fallback: t('errors.sendInviteFailed'),
        // The refusal is about the invitee, not the inviter the code table
        // speaks to: only someone who manages the home brings a member back.
        copy: {
          [ErrorCode.HomeMembershipRemoved]: {
            title: t('labels.error'),
            body: t('inviteUser.inviteeRemoved'),
          },
          [ErrorCode.HomeMembershipSuspended]: {
            title: t('labels.error'),
            body: t('inviteUser.inviteeSuspended'),
          },
          // Already a member, or declined within the last day; an invite still
          // pending is re-sent, not refused.
          [ErrorCode.Conflict]: {
            title: t('labels.error'),
            body: t('inviteUser.inviteeAlreadyIn'),
          },
        },
        present: 'none',
      },
    );
    if (settled.failure) return settled.failure.body;
    trackInviteShared('home', 'email');
    return null;
  };

  const joinHomeByCode = async (joinCode: string) => {
    const settled = await settleMutation(
      () =>
        joinHomeByCodeMutation({
          variables: { input: { joinCode: joinCode.trim() } },
        }),
      { document: JoinHomeByCodeDocument, fallback: t('joinHome.joinFailed') },
    );
    const payload = appliedPayload(settled.data);
    if (!payload) return false;
    trackJoined('home', 'code');

    // The PROP, not a cache read: the question is whether the user had zero
    // homes BEFORE this join, and the prop is that pre-join snapshot (a cache
    // read would race the un-awaited `refetch()`). No `MarkHomeAsDefault`: the
    // server makes a first joined home the default, and `useDefaultHome`
    // adopts its pantry once the homes list holds it.
    const { homeId } = payload.membership;
    if ((homes ?? []).length === 0) {
      setSelectedHomeId(homeId);
    }

    toastService.success(t('home.joinSuccessBody'));
    return payload.membership;
  };

  const previewHomeByCode = async (joinCode: string) => {
    if (!joinCode.trim()) {
      return null;
    }

    // Under `errorPolicy: 'all'` a failed read resolves with its error.
    const result = await resolveShareLink({
      variables: { code: joinCode.trim() },
    }).catch((error: unknown) => ({ data: undefined, error }));
    if (result.error) {
      errorService.reportError(result.error, { operation: 'Preview Home' });
      alertService.alert(
        t('labels.error'),
        localizedErrorMessage(result.error, t('errors.codes.genericRetry')),
      );
      return null;
    }

    return homeLink(result.data?.resolveShareLink);
  };

  const previewHome = homeLink(previewData?.resolveShareLink);

  return {
    inviteUserToHome,
    joinHomeByCode,
    previewHomeByCode,
    previewHome,
    joiningByCode,
    loadingPreview,
  };
}
