import { asc } from 'drizzle-orm';
import { useApolloClient } from '@apollo/client/react';
import { useDataState } from '#hooks/data/useDataState';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useTranslation } from '#i18n';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useAccountHeld } from '#entities/user/accountRow';
import {
  BRAND_LIST_ENTRY_TABLE,
  BRAND_LIST_TABLE,
  brandListEntryRows,
  brandListRows,
} from '#entities/user/accountRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { generateEntityId } from '#utils/generateEntityId';
import { heldBrandVersion } from '#features/profile/cache/brandLists';
import {
  addBrandToListWrite,
  createBrandListWrite,
  deleteBrandListWrite,
  removeBrandFromListWrite,
  updateBrandListWrite,
} from '#features/profile/offline/localWrites';

/** One of the user's lists, as the screens and the scan card show it. */
export interface BrandListView {
  id: string;
  name: string;
  enabled: boolean;
  brands: {
    entryId: string;
    brandId: string;
    name: string;
    reason: string | null;
  }[];
}

const NO_LISTS: BrandListView[] = [];

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name);

/** The lists and their brands, by name: neither row carries when it was made. */
const readLists = (store: RowStore): BrandListView[] => {
  const db = rowDb(store);
  const entries = db.select().from(brandListEntryRows).all();
  return db
    .select()
    .from(brandListRows)
    .orderBy(asc(brandListRows.name), asc(brandListRows.id))
    .all()
    .map(list => ({
      id: list.id,
      name: list.name,
      enabled: list.enabled,
      brands: entries
        .filter(entry => entry.brandListId === list.id)
        .map(entry => ({
          entryId: entry.id,
          brandId: entry.brand.id,
          name: entry.brand.name,
          reason: entry.reason,
        }))
        .sort(byName),
    }));
};

const catchUp = async () => {
  feedEngine.catchUp();
};

/**
 * The user's own brand lists and their writes. Every write shows on the
 * device's rows first and queues offline, so a list can be built in a store
 * with no signal.
 */
export function useBrandLists() {
  const { t } = useTranslation();
  const client = useApolloClient();
  const lists = useTableRead(
    heldReplica(),
    [BRAND_LIST_TABLE.name, BRAND_LIST_ENTRY_TABLE.name],
    'brand-lists',
    readLists,
    NO_LISTS,
  );
  const held = useAccountHeld();
  const offline = useIsApiUnavailable();
  const state = useDataState({
    loading: !held && !offline,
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
      { row: { id, name, enabled: true, version: 0 } },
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
      {
        row: {
          id,
          brandListId: listId,
          reason,
          version: 0,
          brand: {
            __typename: 'Brand',
            id: brand.id,
            name: brand.name,
            version: heldBrandVersion(client.cache, brand.id),
          },
        },
      },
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
