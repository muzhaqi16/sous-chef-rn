import type { InMemoryCache } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import type { DocumentNode } from 'graphql';
import { invitationRefusalCopy } from '#apollo/utils/invitationRefusal';
import { trackJoined } from '#services/telemetry/growthEvents';
import { createRemoveFromParentConnectionUpdater } from '#apollo/utils/cacheUpdaters';
import {
  settleMutation,
  type SettledFailure,
  type SettleOptions,
} from '#apollo/utils/settleMutation';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { useTranslation } from '#i18n';
import { useAccountUser } from '#store/useAppStore';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import type { InviteReference } from '#features/shoppingList/domain/invite';
import {
  AcceptShoppingListInviteDocument,
  DeclineShoppingListInviteDocument,
  type AcceptShoppingListInviteMutation,
  type DeclineShoppingListInviteMutation,
} from '#features/shoppingList/graphql/collaboration.generated';

const removePendingInvite = createRemoveFromParentConnectionUpdater(
  'User',
  'pendingShoppingListInvitesConnection',
  'ShoppingListInvite',
);

/** What an answer did. `listId` is the list an applied accept joined. */
export type ListInviteAnswer =
  | { status: 'done'; listId: string | null }
  | { status: 'failed'; failure: SettledFailure };

type AnswerResult =
  | AcceptShoppingListInviteMutation['acceptShoppingListInvite']
  | DeclineShoppingListInviteMutation['declineShoppingListInvite'];

/**
 * Named by id, the invite is gone for good: answered or revoked elsewhere
 * (`NotFoundError`), or past its expiry (a `ValidationError` on `id`). By
 * token neither is checked, so a notification keeps its invite.
 */
const isSpentById = (result: AnswerResult | undefined): boolean =>
  result?.__typename === 'NotFoundError' ||
  (result?.__typename === 'ValidationError' &&
    result.issues.some(issue => issue.path === 'id'));

/**
 * Accept or decline a shopping-list invite, by its token (a notification or a
 * link) or by its id (the pending list). The response names the invite: the
 * collaborator record a pending invite is, so it leaves the pending list.
 */
export function useAnswerListInvite() {
  const { t } = useTranslation('shoppingList');
  const userId = useAccountUser()?.id;

  const dropInvite = (
    cache: InMemoryCache,
    inviteId: string,
    evictItem: boolean,
  ) => {
    if (userId) removePendingInvite(cache, userId, inviteId, { evictItem });
  };

  const dropIfSpent = (
    cache: InMemoryCache,
    result: AnswerResult | undefined,
    inviteId: string | undefined,
  ) => {
    if (inviteId && isSpentById(result)) dropInvite(cache, inviteId, true);
  };

  const [accept] = useMutation(AcceptShoppingListInviteDocument, {
    update: (cache, { data }, { variables }) => {
      const payload = appliedPayload(data);
      if (!payload) {
        dropIfSpent(cache, data?.acceptShoppingListInvite, variables.input.id);
        return;
      }
      // Leaves the pending list: its entry is an active collaborator now.
      dropInvite(cache, payload.shoppingListCollaborator.id, false);
    },
  });

  const [decline] = useMutation(DeclineShoppingListInviteDocument, {
    update: (cache, { data }, { variables }) => {
      const payload = appliedPayload(data);
      if (payload) {
        dropInvite(cache, payload.shoppingListInvite.id, true);
        return;
      }
      dropIfSpent(cache, data?.declineShoppingListInvite, variables.input.id);
    },
  });

  const options = (
    reference: InviteReference,
    document: DocumentNode,
    fallback: string,
  ): SettleOptions => {
    const copy = invitationRefusalCopy();
    return {
      document,
      fallback,
      present: 'none',
      // By token a refused one names no invite or an expired one; by id the
      // invite exists, so only its expiry is left.
      copy: reference.id
        ? {
            ...copy,
            [ErrorCode.ValidationFailed]: {
              title: t('labels.error'),
              body: t('listInvites.expired'),
            },
          }
        : copy,
    };
  };

  const acceptListInvite = async (
    reference: InviteReference,
  ): Promise<ListInviteAnswer> => {
    const settled = await settleMutation(
      () => accept({ variables: { input: reference } }),
      options(
        reference,
        AcceptShoppingListInviteDocument,
        t('invitationAcceptance.acceptFailed'),
      ),
    );
    if (settled.failure) return { status: 'failed', failure: settled.failure };
    trackJoined('list', 'email');
    const accepted = appliedPayload(settled.data);
    return { status: 'done', listId: accepted?.shoppingList?.id ?? null };
  };

  const declineListInvite = async (
    reference: InviteReference,
  ): Promise<ListInviteAnswer> => {
    const settled = await settleMutation(
      () => decline({ variables: { input: reference } }),
      options(
        reference,
        DeclineShoppingListInviteDocument,
        t('invitationAcceptance.declineFailed'),
      ),
    );
    if (settled.failure) return { status: 'failed', failure: settled.failure };
    return { status: 'done', listId: null };
  };

  return { acceptListInvite, declineListInvite };
}
