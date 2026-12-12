import { useApolloClient } from '@apollo/client/react';
import { useDataState } from '#hooks/app/useDataState';
import { useIsApiUnavailable } from '#store/useAppStore';
import { useTranslation } from '#i18n';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useHeldBrandLists } from '#entities/account/accountData';
import type { BrandList } from '#entities/account/domain/brandList';
import { generateEntityId } from '#utils/generateEntityId';
import {
  newBrandEntryRow,
  newBrandListRow,
} from '#features/profile/offline/brandListRows';
import {
  addBrandToListWrite,
  createBrandListWrite,
  deleteBrandListWrite,
  removeBrandFromListWrite,
  updateBrandListWrite,
} from '#features/profile/offline/localWrites';
import { useFeedStalled } from '#hooks/data/feedState';

/** One of the user's lists, as the screens and the scan card show it. */
export type BrandListView = BrandList;

const catchUp = async () => {
  feedEngine.retry();
};

/**
 * The user's own brand lists and their writes. Every write shows on the
 * device's rows first and queues offline, so a list can be built in a store
 * with no signal.
 */
export function useBrandLists() {
  const { t } = useTranslation();
  const client = useApolloClient();
  const { lists, held } = useHeldBrandLists();
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const state = useDataState({
    loading: !held && !offline && !stalled,
    hasResult: held,
    isEmpty: lists.length === 0,
  });
  const createWrite = useLocalWrite(createBrandListWrite, {
    fallback: t('brandLists.errors.createFailed'),
  });
  const updateWrite = useLocalWrite(updateBrandListWrite, {
    fallback: t('brandLists.errors.updateFailed'),
  });
  const deleteWrite = useLocalWrite(deleteBrandListWrite, {
    fallback: t('brandLists.errors.deleteFailed'),
  });
  const addWrite = useLocalWrite(addBrandToListWrite, {
    fallback: t('brandLists.errors.addFailed'),
  });
  const removeWrite = useLocalWrite(removeBrandFromListWrite, {
    fallback: t('brandLists.errors.removeFailed'),
  });
  const listNamed = (id: string) => lists.find(list => list.id === id);

  /** Makes a list, switched on; resolves its id, or null when refused. */
  const createList = async (name: string): Promise<string | null> => {
    const id = generateEntityId();
    const settled = await createWrite.send(
      { input: { id, name, enabled: true } },
      { row: newBrandListRow(id, name) },
    );
    return settled.status === 'failed' ? null : id;
  };

  /**
   * Renames or switches a list. No `version`: one person's own list, replayed
   * in order, ends where they left it, and two offline toggles would otherwise
   * share one stale version and the second be refused.
   */
  const updateList = async (
    id: string,
    fields: { name?: string; enabled?: boolean },
  ): Promise<boolean> => {
    if (!listNamed(id)) return false;
    const settled = await updateWrite.send(
      { input: { id, ...fields } },
      { entity: { __typename: 'BrandList', id }, fields: fields },
    );
    return settled.status !== 'failed';
  };

  const deleteList = async (id: string): Promise<boolean> => {
    const settled = await deleteWrite.send({ input: { id } });
    return settled.status !== 'failed';
  };

  /**
   * Adds a catalog brand to a list under a client-minted entry id. A brand the
   * list already holds is left as it is; the payload's list settles which
   * entry the server kept.
   */
  const addBrand = async (
    listId: string,
    brand: { id: string; name: string },
    reason: string | null,
  ): Promise<boolean> => {
    const list = listNamed(listId);
    if (!list) return false;
    if (list.brands.some(entry => entry.brandId === brand.id)) return true;
    const id = generateEntityId();
    const settled = await addWrite.send(
      { input: { id, brandListId: listId, brandId: brand.id, reason } },
      { row: newBrandEntryRow(client.cache, { id, listId, brand, reason }) },
    );
    return settled.status !== 'failed';
  };

  const removeBrand = async (
    listId: string,
    entryId: string,
  ): Promise<boolean> => {
    if (!listNamed(listId)) return false;
    const settled = await removeWrite.send({ input: { id: entryId } });
    return settled.status !== 'failed';
  };

  return {
    lists,
    /** True once the account's lists are held. */
    loaded: held,
    state,
    refetch: catchUp,
    createList,
    renameList: (id: string, name: string) => updateList(id, { name }),
    setEnabled: (id: string, enabled: boolean) => updateList(id, { enabled }),
    deleteList,
    addBrand,
    removeBrand,
  };
}
