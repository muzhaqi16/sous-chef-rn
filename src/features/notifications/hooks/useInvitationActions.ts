import type { InMemoryCache } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import type { DocumentNode } from 'graphql';
import { invitationRefusalCopy } from '#apollo/utils/invitationRefusal';
import { trackJoined } from '#services/telemetry/growthEvents';
import {
  AcceptHomeInviteDocument,
  DeclineHomeInviteDocument,
} from '#operations/home/home.generated';
import {
  useAnswerListInvite,
  type ListInviteAnswer,
} from '#features/shoppingList/hooks/useAnswerListInvite';
import type { InvitationData } from '#features/notifications/types';
import {
  createRemoveFromParentConnectionUpdater,
  safeEvict,
} from '#apollo/utils/cacheUpdaters';
import {
  settleMutation,
  type Settled,
  type SettledFailure,
  type SettleOptions,
} from '#apollo/utils/settleMutation';
import {
  appliedPayload,
  extractMutationPayload,
} from '#apollo/utils/mutationPayload';
import { firstNonBlank } from '#domain/firstNonBlank';
import { useTranslation } from '#i18n';
import { ErrorCode } from '#graphql/generated/schemaTypes';

const removePendingHomeInvite = createRemoveFromParentConnectionUpdater(
  'User',
  'pendingHomeInvitesConnection',
  'HomeInvite',
);

export interface InvitationFailure extends SettledFailure {
  /**
   * The invite names another account: it stays pending for whoever it names,
   * and no retry by this one fixes it.
   */
  forAnotherAccount: boolean;
}

/** What a write did. `acceptedHomeId` is set only by an applied `acceptHome`. */
export type InvitationWriteResult =
  | { status: 'done'; acceptedHomeId?: string }
  | { status: 'failed'; failure: InvitationFailure };

const failed = (failure: SettledFailure): InvitationWriteResult => ({
  status: 'failed',
  failure: {
    ...failure,
    forAnotherAccount: failure.code === ErrorCode.Forbidden,
  },
});

const writeResult = ({
  failure,
}: Pick<Settled<unknown>, 'failure'>): InvitationWriteResult =>
  failure ? failed(failure) : { status: 'done' };

const fromListAnswer = (answer: ListInviteAnswer): InvitationWriteResult =>
  answer.status === 'failed' ? failed(answer.failure) : { status: 'done' };

/**
 * The invite is not pending any more: the server refused the write as a plain
 * conflict. A full home is a `ConflictError` too, under its own code, and its
 * invite stays pending until a seat frees.
 */
const isSpentInvite = (data: unknown): boolean => {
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
 * Each home `update` prefers the notification's `inviteId`, else
 * `invitation.id` (the server's `sourceId`), so a notification carrying only a
 * sourceId still evicts its pending record. A list invite is answered by
 * `useAnswerListInvite`.
 */
export function useInvitationActions(
  invitation: InvitationData | null,
  userId: string | null,
) {
  const { t } = useTranslation('notifications');
  const inviteId = firstNonBlank(invitation?.inviteId, invitation?.id);

  /**
   * `update` runs for a refusal too. Only a CONFLICT means spent (accepted,
   * declined or revoked); any other refusal leaves the invite PENDING, so
   * evicting it would leave nothing to accept later.
   */
  const dropSpentHomeInvite = (cache: InMemoryCache, data: unknown) => {
    if (isSpentInvite(data) && inviteId && userId) {
      removePendingHomeInvite(cache, userId, inviteId, { evictItem: true });
    }
  };

  const [acceptHomeInvite] = useMutation(AcceptHomeInviteDocument, {
    update: (cache, { data }) => {
      const payload = appliedPayload(data);
      if (!payload) {
        dropSpentHomeInvite(cache, data);
        return;
      }
      if (inviteId && userId) {
        removePendingHomeInvite(cache, userId, inviteId, { evictItem: true });
      }
    },
  });

  const [declineHomeInvite] = useMutation(DeclineHomeInviteDocument, {
    update: (cache, { data }) => {
      const payload = appliedPayload(data);
      if (!payload) {
        dropSpentHomeInvite(cache, data);
        return;
      }
      const id = payload.homeInvite.id;
      if (id && userId) {
        removePendingHomeInvite(cache, userId, id, { evictItem: true });
      } else if (id) {
        safeEvict(cache, 'HomeInvite', id);
      }
    },
  });

  const { acceptListInvite, declineListInvite } = useAnswerListInvite();

  /**
   * The bearer token rides only in the notification that delivered it: the API
   * stores a digest, so no lookup can hand one back. Read at render so a
   * surface holding none can decline to offer the action.
   */
  const token = invitation?.token;

  const acceptHome = async (
    inviteToken: string,
  ): Promise<InvitationWriteResult> => {
    const settled = await settleMutation(
      () => acceptHomeInvite({ variables: { input: { token: inviteToken } } }),
      refusalOptions(
        AcceptHomeInviteDocument,
        t('invitationAcceptance.acceptFailed'),
      ),
    );
    if (settled.failure) return failed(settled.failure);
    trackJoined('home', 'email');
    const accepted = appliedPayload(settled.data);
    return { status: 'done', acceptedHomeId: accepted?.membership.home.id };
  };

  const acceptList = async (
    inviteToken: string,
  ): Promise<InvitationWriteResult> =>
    fromListAnswer(await acceptListInvite({ token: inviteToken }));

  const declineHome = async (
    inviteToken: string,
  ): Promise<InvitationWriteResult> => {
    const settled = await settleMutation(
      () => declineHomeInvite({ variables: { input: { token: inviteToken } } }),
      refusalOptions(
        DeclineHomeInviteDocument,
        t('invitationAcceptance.declineFailed'),
      ),
    );
    return writeResult(settled);
  };

  const declineList = async (
    inviteToken: string,
  ): Promise<InvitationWriteResult> =>
    fromListAnswer(await declineListInvite({ token: inviteToken }));

  return { token, acceptHome, acceptList, declineHome, declineList };
}
