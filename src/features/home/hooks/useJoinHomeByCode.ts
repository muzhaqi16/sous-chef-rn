import { skipToken, useMutation, useQuery } from '@apollo/client/react';
import {
  JoinHomeByCodeDocument,
  ShareLinkPreviewDocument,
} from '#operations/home/home.generated';
import { holdsHome } from '#entities/home/homeData';
import { readInShoppingList } from '#entities/shoppingList/shoppingListData';
import { homeLink } from '#features/home/domain/shareLink';
import { joinHomeRefusals } from './joinHomeRefusals';
import { useDataState } from '#hooks/app/useDataState';
import { settleMutation } from '#apollo/utils/settleMutation';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { useTranslation } from '#i18n';

interface UseJoinHomeByCodeArgs {
  code: string;
  skip: boolean;
}

/**
 * A home the person is in. `homeKnown` says its row is held, so selecting it
 * cannot read as a home the user has left; `landingListId` is the list the link
 * named, when they can read it.
 */
export interface HomeToOpen {
  homeId: string;
  homeKnown: boolean;
  landingListId: string | null;
}

/** A join's verdict; `body` is localized copy, never the server's own. */
export type JoinHomeOutcome =
  | ({ joined: true } & HomeToOpen)
  | { joined: false; body: string };

/** Preview the home a join code points at, then join it, or open it for its member. */
export function useJoinHomeByCode({ code, skip }: UseJoinHomeByCodeArgs) {
  const { t } = useTranslation('home');
  const asked = !!code && !skip;
  // The pre-join preview: `homeByJoinCode` serves a whole Home whose
  // connections a non-member may not read, so its answer nulls for them.
  const { data, loading, error, refetch } = useQuery(
    ShareLinkPreviewDocument,
    asked ? { variables: { code }, refetchOn: false } : skipToken,
  );
  // A null link is the server's "no match"; a failed read is `undefined`.
  const home = homeLink(data?.shareLinkPreview);
  const previewState = useDataState({
    loading,
    error,
    hasResult: data !== undefined,
    isEmpty: !home,
    skipped: !asked,
  });

  const [joinMutation] = useMutation(JoinHomeByCodeDocument);

  /**
   * The server answers the landing list only when it is a live list of the
   * joined home the new member can read; any other id still joins.
   */
  const joinHome = async (
    joinCode: string,
    landingShoppingListId?: string,
  ): Promise<JoinHomeOutcome> => {
    const input = landingShoppingListId
      ? { joinCode, landingShoppingListId }
      : { joinCode };
    const settled = await settleMutation(
      () => joinMutation({ variables: { input } }),
      {
        document: JoinHomeByCodeDocument,
        fallback: t('joinHome.joinFailed'),
        copy: joinHomeRefusals(t),
        present: 'none',
      },
    );
    const payload = appliedPayload(settled.data);
    if (payload) {
      const homeId = payload.membership.home.id;
      return {
        joined: true,
        homeId,
        homeKnown: await holdsHome(homeId),
        landingListId: payload.landingShoppingList?.id ?? null,
      };
    }
    return {
      joined: false,
      body: settled.failure?.body ?? t('joinHome.joinFailed'),
    };
  };

  /** Home `homeId`, and list `listId` a link names, as their member opens them. */
  const homeToOpen = async (
    homeId: string,
    listId?: string,
  ): Promise<HomeToOpen> => {
    const homeKnown = await holdsHome(homeId);
    const list = listId ? await readInShoppingList(listId) : null;
    return { homeId, homeKnown, landingListId: list?.id ?? null };
  };

  return {
    home,
    previewLoading: loading,
    previewState,
    retryPreview: () => {
      void refetch();
    },
    joinHome,
    homeToOpen,
  };
}
