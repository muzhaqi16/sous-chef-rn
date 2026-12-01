import { appConfig } from '#config/appConfig';
import { resolveFeatureFlags } from '#config/featureFlags';
import type { ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';

type ListRowStoreModule =
  typeof import('#features/shoppingList/offline/listRowStore');
type ListRowsModule =
  typeof import('#features/shoppingList/offline/listRows.generated');

/**
 * Whether the suite runs as the spike build, which holds lists in the row
 * store: `FEATURE_FLAGS=listRowStore=on npx jest …`.
 */
export const LIST_ROW_STORE_ON = resolveFeatureFlags(
  appConfig.featureFlags,
  process.env.FEATURE_FLAGS,
).listRowStore;

// Loaded only in the spike build, so other runs never load the row store.
const listRowStore = () =>
  jest.requireActual<ListRowStoreModule>(
    '#features/shoppingList/offline/listRowStore',
  );

/** In the spike build, opens the row store a seed lands list rows in. */
export function openListRowStoreForSeeds(): void {
  if (LIST_ROW_STORE_ON) listRowStore().openListRowStore();
}

/**
 * In the spike build, the list rows a cache seed holds land in the row store
 * too, as the device holds them there, once the suite has opened it. Each is
 * completed for the feed's selection (`complete`), as the feed answers it.
 */
export function landSeededListRows(
  data: unknown,
  complete: (row: Record<string, unknown>) => Record<string, unknown>,
): void {
  if (!LIST_ROW_STORE_ON) return;
  const { LIST_ROW_TABLES } = jest.requireActual<ListRowsModule>(
    '#features/shoppingList/offline/listRows.generated',
  );
  const tableOf = new Map(
    LIST_ROW_TABLES.map(table => [table.typename, table.name]),
  );
  const rows: ServerRow[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isRecord(value)) return;
    const { __typename: typename, id } = value;
    const table = typeof typename === 'string' ? tableOf.get(typename) : null;
    if (table && typeof id === 'string') {
      rows.push({ table, row: { ...complete(value), id } });
    }
    Object.values(value).forEach(visit);
  };
  visit(data);
  // Only where the suite opened the store: elsewhere the code under test
  // reads Apollo's cache in either build.
  if (rows.length > 0)
    listRowStore().heldListRowWrites()?.applyServer({ rows });
}

/** In the spike build, the row store goes after each test, as the process does. */
export function dropListRowStoreForSeeds(): void {
  if (!LIST_ROW_STORE_ON) return;
  jest
    .requireActual<typeof import('#store/sessionScopedStores')>(
      '#store/sessionScopedStores',
    )
    .resetSessionScopedStores();
  listRowStore().endListRowStoreProcess();
}
