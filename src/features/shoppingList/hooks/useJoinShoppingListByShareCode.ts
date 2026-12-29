import { useMutation } from '@apollo/client/react';
import { JoinShoppingListByShareCodeDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { settleMutation } from '#apollo/utils/settleMutation';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { readInShoppingList } from '#entities/shoppingList/shoppingListData';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';

const t = translateIn('shoppingList');

interface JoinOutcome {
  /**
   * The list joined, or null when the code did not open one; its name is empty
   * when the feed has not read it in.
   */
  shoppingList: { id: string; name: string } | null;
  /** What to tell the user; absent when the join worked. */
  body?: string;
}

/** Join a list by its share code. */
export function useJoinShoppingListByShareCode() {
  const [joinMutation] = useMutation(JoinShoppingListByShareCodeDocument);

  const joinByShareCode = async (
    shareCode: string,
    failureMessage: string,
  ): Promise<JoinOutcome> => {
    const settled = await settleMutation(
      () => joinMutation({ variables: { input: { shareCode } } }),
      {
        document: JoinShoppingListByShareCodeDocument,
        fallback: failureMessage,
        // A code no list answers to is the same news as any other refusal here:
        // the caller's copy already says the code may be invalid or expired.
        copy: {
          [ErrorCode.NotFound]: {
            title: t('labels.error'),
            body: failureMessage,
          },
          // An invitation to this list is waiting, and accepting it joins.
          [ErrorCode.Conflict]: {
            title: t('labels.error'),
            body: t('shoppingListScreens.joinInvitePending'),
          },
          [ErrorCode.Forbidden]: {
            title: t('labels.error'),
            body: t('shoppingListScreens.joinRemoved'),
          },
          // Refused on the code itself: a home's list is joined by its home.
          [ErrorCode.ValidationFailed]: {
            title: t('labels.error'),
            body: t('shoppingListScreens.joinHomeList'),
          },
        },
        present: 'none',
      },
    );
    if (settled.status === 'failed') {
      return {
        shoppingList: null,
        body: settled.failure?.body ?? failureMessage,
      };
    }
    const joined = appliedPayload(settled.data)?.shoppingList;
    // A queued join reaches no server, so there is no list to open yet.
    if (!joined) return { shoppingList: null, body: failureMessage };
    const list = await readInShoppingList(joined.id);
    return { shoppingList: { id: joined.id, name: list?.name ?? '' } };
  };

  return { joinByShareCode };
}
