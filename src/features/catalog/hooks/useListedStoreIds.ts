import { SHOPPING_LIST_TABLE } from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { useUser } from '#store/useAppStore';

const NONE: ReadonlySet<string> = new Set();

const HOUSEHOLD = `SELECT DISTINCT json_extract(targetStore, '$.id') AS id FROM ${SHOPPING_LIST_TABLE.name}
  WHERE homeId = ? AND json_extract(targetStore, '$.id') IS NOT NULL`;

const OWN = `SELECT DISTINCT json_extract(list.targetStore, '$.id') AS id
  FROM ${SHOPPING_LIST_TABLE.name} AS list, json_each(list.ownerships) AS ownership
  WHERE json_extract(ownership.value, '$.user.id') = ?
    AND json_extract(list.targetStore, '$.id') IS NOT NULL`;

const idsOf = (store: RowStore, sql: string, owner: string) =>
  new Set(
    store
      .read(sql, [owner])
      .flatMap(row => (typeof row.id === 'string' ? [row.id] : [])),
  );

/**
 * The stores the lists of a usual store's owner target: every list of a
 * household (`homeId`), or the lists the person owns (`null`). A deleted list
 * is not held, and a template or completed list counts, as the API counts it.
 */
export function useListedStoreIds(homeId: string | null): ReadonlySet<string> {
  const user = useUser();
  const owner = homeId ?? user?.id ?? null;
  return useTableRead(
    owner ? heldReplica() : null,
    SHOPPING_LIST_TABLE.name,
    `listed:${homeId ? 'home' : 'own'}:${owner ?? ''}`,
    store => (owner ? idsOf(store, homeId ? HOUSEHOLD : OWN, owner) : NONE),
    NONE,
  );
}
