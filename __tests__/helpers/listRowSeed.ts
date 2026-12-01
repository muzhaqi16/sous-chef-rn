import { appConfig } from '#config/appConfig';
import { resolveFeatureFlags } from '#config/featureFlags';
import type { ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';

type ReplicaModule = typeof import('#replica/localReplica');
type FeedRegistryModule = typeof import('#apollo/feed/feedRegistry');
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

/** In the replica build, opens the replica a seed lands list rows in. */
export function openReplicaForSeeds(): void {
  if (!LOCAL_REPLICA_ON) return;
  const { REPLICA_SCOPES } = jest.requireActual<FeedRegistryModule>(
    '#apollo/feed/feedRegistry',
  );
  replica().openReplica(REPLICA_SCOPES);
}

/**
 * In the replica build, the list rows a cache seed holds land in the replica
 * too, as the device holds them there, once the suite has opened it. Each is
 * completed for the feed's selection (`complete`), as the feed answers it.
 */
export function landSeededListRows(
  data: unknown,
  complete: (row: Record<string, unknown>) => Record<string, unknown>,
): void {
  if (!LOCAL_REPLICA_ON) return;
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
    replica().heldReplicaWrites()?.applyServer({ rows });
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
