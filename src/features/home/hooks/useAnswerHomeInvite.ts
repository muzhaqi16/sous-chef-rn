import type { InMemoryCache } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import type { DocumentNode } from 'graphql';
import {
  createRemoveFromParentConnectionUpdater,
  safeEvict,
} from '#apollo/utils/cacheUpdaters';
import { invitationRefusalCopy } from '#apollo/utils/invitationRefusal';
import {
  appliedPayload,
  extractMutationPayload,
} from '#apollo/utils/mutationPayload';
import {
  settleMutation,
  type SettledFailure,
  type SettleOptions,
} from '#apollo/utils/settleMutation';
import type { InviteReference } from '#domain/inviteReference';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { useTranslation } from '#i18n';
import {
  AcceptHomeInviteDocument,
  DeclineHomeInviteDocument,
} from '#operations/home/home.generated';
import { trackJoined } from '#services/telemetry/growthEvents';
import { useAccountUser } from '#store/useAppStore';

const removePendingInvite = createRemoveFromParentConnectionUpdater(
  'User',
  'pendingHomeInvitesConnection',
  'HomeInvite',
);

/** What an answer did. `homeId` is the home an applied accept joined. */
export type HomeInviteAnswer =
  | { status: 'done'; homeId: string | null }
  | { status: 'failed'; failure: SettledFailure };

/**
 * The invite is not pending any more: the server refused the write as a plain
 * conflict. A full home is a `ConflictError` too, under its own code, and its
 * invite stays pending until a seat frees.
 */
const isSpent = (data: unknown): boolean => {
  const payload = extractMutationPayload(data);
  return (
    payload?.__typename === 'ConflictError' &&
    payload.code === ErrorCode.Conflict
  );
};

const refusalOptions = (
  document: DocumentNode,
  fallback: string,
): SettleOptions => ({
  document,
  fallback,
  copy: invitationRefusalCopy(),
  present: 'none',
});

/**
 * Accept or decline a home invite, by its token (a notification or a link) or
 * by its id (the pending invites). `inviteId` is the pending record a
 * notification's token stands for, dropped once the invite is answered or
 * found spent; a link names none.
 */
export function useAnswerHomeInvite(inviteId?: string) {
  const { t } = useTranslation('home');
  const userId = useAccountUser()?.id;

  const dropInvite = (cache: InMemoryCache, id: string | undefined) => {
    if (id && userId) {
      removePendingInvite(cache, userId, id, { evictItem: true });
    }
  };

  const [accept] = useMutation(AcceptHomeInviteDocument, {
    // Runs for a refusal too: any but a spent one leaves the invite pending.
    update: (cache, { data }, { variables }) => {
      if (appliedPayload(data) || isSpent(data)) {
        dropInvite(cache, variables.input.id ?? inviteId);
      }
    },
  });

  const [decline] = useMutation(DeclineHomeInviteDocument, {
    update: (cache, { data }, { variables }) => {
      const payload = appliedPayload(data);
      if (!payload) {
        if (isSpent(data)) dropInvite(cache, variables.input.id ?? inviteId);
        return;
      }
      const { id } = payload.homeInvite;
      if (userId) dropInvite(cache, id);
      else safeEvict(cache, 'HomeInvite', id);
    },
  });

  const acceptHomeInvite = async (
    reference: InviteReference,
  ): Promise<HomeInviteAnswer> => {
    const settled = await settleMutation(
      () => accept({ variables: { input: reference } }),
      refusalOptions(
        AcceptHomeInviteDocument,
        t('invitationAcceptance.acceptFailed'),
      ),
    );
    if (settled.failure) return { status: 'failed', failure: settled.failure };
    trackJoined('home', 'email');
    const accepted = appliedPayload(settled.data);
    return { status: 'done', homeId: accepted?.membership.home.id ?? null };
  };

  const declineHomeInvite = async (
    reference: InviteReference,
  ): Promise<HomeInviteAnswer> => {
    const settled = await settleMutation(
      () => decline({ variables: { input: reference } }),
      refusalOptions(
        DeclineHomeInviteDocument,
        t('invitationAcceptance.declineFailed'),
      ),
    );
    if (settled.failure) return { status: 'failed', failure: settled.failure };
    return { status: 'done', homeId: null };
  };

  return { acceptHomeInvite, declineHomeInvite };
}
