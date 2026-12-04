import { skipToken, useMutation, useQuery } from '@apollo/client/react';
import {
  JoinHomeByCodeDocument,
  ResolveShareLinkDocument,
} from '#operations/home/home.generated';
import { homeLink } from '#features/home/utils/shareLink';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { useDataState } from '#hooks/data/useDataState';
import { settleMutation } from '#apollo/utils/settleMutation';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { useTranslation } from '#i18n';
import { feedEngine } from '#apollo/feed/feedEngine';
import { HOME_TABLE } from '#entities/home/homeRows.generated';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';

interface UseJoinHomeByCodeArgs {
  code: string;
  skip: boolean;
}

/**
 * A join's verdict. `homeKnown` says the joined home's row is held, so
 * selecting it cannot read as a home the user has left; `landingListId` is the
 * list the link named, when the server answered it. `body` is localized copy,
 * never the server's own.
 */
export type JoinHomeOutcome =
  | {
      joined: true;
      homeId: string;
      homeKnown: boolean;
      landingListId: string | null;
    }
  | { joined: false; body: string };

const holdsHome = (store: RowStore, homeId: string) =>
  store.read(`SELECT 1 AS held FROM ${HOME_TABLE.name} WHERE id = ?`, [homeId])
    .length > 0;

/**
 * The joined home is in what the person reaches: the feed reads it in. True
 * once its row is held, false when the pass ends without it (offline, or a
 * read that failed).
 */
function readIn(homeId: string): Promise<boolean> {
  const store = heldReplica();
  if (!store) return Promise.resolve(false);
  feedEngine.catchUp();
  if (holdsHome(store, homeId)) return Promise.resolve(true);
  return new Promise(resolve => {
    const stop = store.watch([HOME_TABLE.name], () => {
      if (!holdsHome(store, homeId)) return;
      stop();
      resolve(true);
    });
    void feedEngine.whenSettled().then(() => {
      stop();
      resolve(holdsHome(store, homeId));
    });
  });
}

/** Preview the home a join code points at, then join it. */
export function useJoinHomeByCode({ code, skip }: UseJoinHomeByCodeArgs) {
  const { t } = useTranslation();
  const asked = !!code && !skip;
  // The pre-join preview: `homeByJoinCode` serves a whole Home whose
  // connections a non-member may not read, so its answer nulls for them.
  const { data, loading, error, refetch } = useQuery(
    ResolveShareLinkDocument,
    asked ? { variables: { code }, refetchOn: false } : skipToken,
  );
  // A null link is the server's "no match"; a failed read is `undefined`.
  const held = usePreservedQueryData(data, undefined, code);
  const home = homeLink(held?.resolveShareLink);
  const previewState = useDataState({
    loading,
    error,
    hasResult: held !== undefined,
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
        present: 'none',
      },
    );
    const payload = appliedPayload(settled.data);
    if (payload) {
      const { homeId } = payload.membership;
      return {
        joined: true,
        homeId,
        homeKnown: await readIn(homeId),
        landingListId: payload.landingShoppingList?.id ?? null,
      };
    }
    return {
      joined: false,
      body: settled.failure?.body ?? t('joinHome.joinFailed'),
    };
  };

  return {
    home,
    previewLoading: loading,
    previewState,
    retryPreview: () => {
      void refetch();
    },
    joinHome,
  };
}
