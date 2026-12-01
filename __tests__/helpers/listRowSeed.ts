import type { ApolloCache } from '@apollo/client';
import { appConfig } from '#config/appConfig';
import { resolveFeatureFlags } from '#config/featureFlags';
import type { ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';

type ReplicaModule = typeof import('#replica/localReplica');
type FeedRegistryModule = typeof import('#apollo/feed/feedRegistry');
type WriteRegistryModule =
  typeof import('#apollo/pendingWrites/localWriteRegistry');
type ListRowsModule =
  typeof import('#features/shoppingList/offline/listRows.generated');

/**
 * Whether the suite runs as the build that holds lists in the local replica:
 * `FEATURE_FLAGS=localReplica=on npx jest …`.
 */
export const LOCAL_REPLICA_ON = resolveFeatureFlags(
  appConfig.featureFlags,
  process.env.FEATURE_FLAGS,
).localReplica;

// Loaded only in the replica build, so other runs never load the replica.
const replica = () =>
  jest.requireActual<ReplicaModule>('#replica/localReplica');
const handle = () =>
  jest.requireActual<typeof import('#replica/heldReplica')>(
    '#replica/heldReplica',
  );

/** In the replica build, opens the replica a seed lands list rows in. */
export function openReplicaForSeeds(): void {
  if (!LOCAL_REPLICA_ON) return;
  const { REPLICA_SCOPES } = jest.requireActual<FeedRegistryModule>(
    '#apollo/feed/feedRegistry',
  );
  const { ROW_MUTATORS } = jest.requireActual<WriteRegistryModule>(
    '#apollo/pendingWrites/localWriteRegistry',
  );
  replica().openReplica(REPLICA_SCOPES, ROW_MUTATORS);
}

/**
 * In the replica build, the list rows a cache seed holds land in the replica
 * too, as the device holds them there, once the suite has opened it. A new row
 * is completed for the feed's selection (`complete`), as the feed answers it;
 * a row already held takes only what the seed's own selection states, as a
 * second write to Apollo's cache changes only its fields.
 */
export function landSeededListRows(
  data: unknown,
  complete: (row: Record<string, unknown>) => Record<string, unknown>,
): void {
  if (!LOCAL_REPLICA_ON) return;
  const { LIST_ROW_TABLES, SHOPPING_LIST_TABLE } =
    jest.requireActual<ListRowsModule>(
      '#features/shoppingList/offline/listRows.generated',
    );
  const tableOf = new Map(
    LIST_ROW_TABLES.map(table => [table.typename, table.name]),
  );
  const rows: ServerRow[] = [];
  // A line or collaborator under a list is that list's, as the feed states it.
  const visit = (value: unknown, listId?: string): void => {
    if (Array.isArray(value)) {
      value.forEach(entry => visit(entry, listId));
      return;
    }
    if (!isRecord(value)) return;
    const { __typename: typename, id } = value;
    const table = typeof typename === 'string' ? tableOf.get(typename) : null;
    const isList = table === SHOPPING_LIST_TABLE.name;
    const entity =
      listId && !isList && !('shoppingList' in value)
        ? { ...value, shoppingList: { __typename: 'ShoppingList', id: listId } }
        : value;
    if (table && typeof id === 'string') {
      const held =
        (handle()
          .heldReplica()
          ?.read(`SELECT 1 AS held FROM ${table} WHERE id = ?`, [id]).length ??
          0) > 0;
      rows.push({ table, row: { ...(held ? entity : complete(entity)), id } });
    }
    const under = isList && typeof id === 'string' ? id : listId;
    Object.values(value).forEach(entry => visit(entry, under));
  };
  visit(data);
  // Only where the suite opened the store: elsewhere the code under test
  // reads Apollo's cache in either build.
  if (rows.length > 0) handle().heldReplicaWrites()?.applyServer({ rows });
}

/** In the replica build, the replica goes after each test, as the process does. */
export function dropReplicaForSeeds(): void {
  if (!LOCAL_REPLICA_ON) return;
  jest
    .requireActual<typeof import('#store/sessionScopedStores')>(
      '#store/sessionScopedStores',
    )
    .resetSessionScopedStores();
  replica().endReplicaProcess();
}

/**
 * In the replica build, rows land as the feed lands them, over what a seed
 * completed: a seed's unstated fields are completed from the SDL (a boolean
 * reads true), so a fixture states here what its subject turns on.
 */
export function landListRows(rows: readonly ServerRow[]): void {
  if (!LOCAL_REPLICA_ON) return;
  handle().heldReplicaWrites()?.applyServer({ rows });
}

/**
 * In the replica build, a suite's client shows the scopes' writes through the
 * replica the suite opened, as launch's restore step attaches it.
 */
export function attachReplicaForSeeds(cache: ApolloCache): void {
  if (!LOCAL_REPLICA_ON) return;
  const writes = handle().heldReplicaWrites();
  if (!writes) return;
  jest
    .requireActual<typeof import('#apollo/pendingWrites/pendingWrites')>(
      '#apollo/pendingWrites/pendingWrites',
    )
    .pendingWritesOf(cache)
    .setReplica(writes);
}

/** A line not yet bought, priced by an estimate, a suggestion, or neither. */
export interface UnboughtLine {
  id: string;
  estimated?: number;
  suggested?: number;
  quantity?: number;
}

/**
 * In the replica build, lines not yet bought land on `listId`, as the feed
 * lands them, for the figures the device sums from them (the cost to go).
 */
export function landUnboughtLines(
  listId: string,
  lines: readonly UnboughtLine[],
): void {
  landListRows(
    lines.map(({ id, estimated, suggested, quantity = 1 }) => ({
      table: 'shopping_list_item',
      row: {
        __typename: 'ShoppingListItem',
        id,
        version: 1,
        quantity,
        shoppingList: { __typename: 'ShoppingList', id: listId },
        priceEstimate: {
          __typename: 'PriceEstimate',
          estimated: estimated ?? null,
        },
        suggestedPrice:
          suggested === undefined
            ? null
            : {
                __typename: 'PriceSuggestion',
                amount: suggested,
                currency: {
                  __typename: 'Currency',
                  id: 'USD',
                  code: 'USD',
                  decimalPlaces: 2,
                },
              },
        purchaseInfo: {
          __typename: 'ShoppingListItemPurchaseInfo',
          isPurchased: false,
          movedToPantryAt: null,
        },
      },
    })),
  );
}
