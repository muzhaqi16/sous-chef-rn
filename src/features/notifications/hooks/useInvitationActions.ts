import type { SettledFailure } from '#apollo/utils/settleMutation';
import { firstNonBlank } from '#domain/firstNonBlank';
import {
  useAnswerHomeInvite,
  type HomeInviteAnswer,
} from '#features/home/hooks/useAnswerHomeInvite';
import type { InvitationData } from '#features/notifications/types';
import {
  useAnswerListInvite,
  type ListInviteAnswer,
} from '#features/shoppingList/hooks/useAnswerListInvite';
import { ErrorCode } from '#graphql/generated/schemaTypes';

export interface InvitationFailure extends SettledFailure {
  /**
   * The invite names another account: it stays pending for whoever it names,
   * and no retry by this one fixes it.
   */
  forAnotherAccount: boolean;
}

/** What a write did. `acceptedHomeId` is set only by an applied `acceptHome`. */
type InvitationWriteResult =
  | { status: 'done'; acceptedHomeId?: string }
  | { status: 'failed'; failure: InvitationFailure };

const resultOf = (
  answer: HomeInviteAnswer | ListInviteAnswer,
): InvitationWriteResult => {
  if (answer.status === 'failed') {
    return {
      status: 'failed',
      failure: {
        ...answer.failure,
        forAnotherAccount: answer.failure.code === ErrorCode.Forbidden,
      },
    };
  }
  return 'homeId' in answer && answer.homeId
    ? { status: 'done', acceptedHomeId: answer.homeId }
    : { status: 'done' };
};

/**
 * Answers the invite a notification carries. A home invite prefers the
 * notification's `inviteId`, else `invitation.id` (the server's `sourceId`),
 * so a notification carrying only a sourceId still drops its pending record.
 */
export function useInvitationActions(invitation: InvitationData) {
  const { acceptHomeInvite, declineHomeInvite } = useAnswerHomeInvite(
    firstNonBlank(invitation.inviteId, invitation.id),
  );
  const { acceptListInvite, declineListInvite } = useAnswerListInvite();

  return {
    /**
     * The bearer token rides only in the notification that delivered it: the
     * API stores a digest, so no lookup can hand one back. Read at render so a
     * surface holding none can decline to offer the action.
     */
    token: invitation.token,
    acceptHome: async (token: string) =>
      resultOf(await acceptHomeInvite(token)),
    acceptList: async (token: string) =>
      resultOf(await acceptListInvite({ token })),
    declineHome: async (token: string) =>
      resultOf(await declineHomeInvite(token)),
    declineList: async (token: string) =>
      resultOf(await declineListInvite({ token })),
  };
}
