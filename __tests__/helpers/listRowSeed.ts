import type { ApolloCache } from '@apollo/client';
import { clearPositions } from '#replica/feedPositions';
import type { RowTable } from '#replica/rowTables';
import type { ServerRow } from '#replica/rowWrites';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
import { money } from './fixtures/money';

type ReplicaModule = typeof import('#replica/localReplica');
type FeedRegistryModule = typeof import('#apollo/feed/feedRegistry');
type WriteRegistryModule =
  typeof import('#apollo/pendingWrites/localWriteRegistry');
type ListRowsModule =
  typeof import('#entities/shoppingList/listRows.generated');
type PantryRowsModule =
  typeof import('#entities/pantryItem/pantryRows.generated');
type HomeRowsModule = typeof import('#entities/home/homeRows.generated');
type UnitRowsModule = typeof import('#entities/unit/unitRows.generated');
type CategoryRowsModule =
  typeof import('#entities/category/categoryRows.generated');
type CurrencyRowsModule =
  typeof import('#entities/currency/currencyRows.generated');
type StoreChainRowsModule =
  typeof import('#entities/storeChain/storeChainRows.generated');
type OfflineLimitsRowsModule =
  typeof import('#entities/offlineLimits/offlineLimitsRows.generated');
type ScopeRowSeedModule = typeof import('./scopeRowSeed');
type AccountRowsModule =
  typeof import('#entities/account/accountRows.generated');

// Loaded at first use, so a suite that seeds no list never loads the replica,
// and past any mock the suite makes of these modules.
const replica = () =>
  jest.requireActual<ReplicaModule>('#replica/localReplica');
const rowTables = () =>
  jest.requireActual<typeof import('#replica/rowTables')>('#replica/rowTables');
const handle = () =>
  jest.requireActual<typeof import('#replica/heldReplica')>(
    '#replica/heldReplica',
  );

/** Opens the replica a seed lands list rows in. */
export function openReplicaForSeeds(): void {
  const { REPLICA_SCOPES } = jest.requireActual<FeedRegistryModule>(
    '#apollo/feed/feedRegistry',
  );
  const { ROW_MUTATORS } = jest.requireActual<WriteRegistryModule>(
    '#apollo/pendingWrites/localWriteRegistry',
  );
  replica().openReplica(REPLICA_SCOPES, ROW_MUTATORS);
}

/** The scope a row type belongs to, for the feed document that completes it. */
export type SeedScope = 'list' | 'pantry' | 'home' | 'account' | 'reference';

/** The reference data's one scope, as the API names it. */
export const REFERENCE_SCOPE = 'reference000000000000000000';

/** Completes one row of `scope` as one row of that scope's feed page. */
export type CompleteRow = (
  scope: SeedScope,
  row: Record<string, unknown>,
) => Record<string, unknown>;

// The parent a child row names, filled from the row it sits under in a seed.
const PARENT_OF: Record<string, { field: string; under: string } | undefined> =
  {
    PantryItem: { field: 'pantryId', under: 'Pantry' },
    PantryItemBatch: { field: 'pantryItemId', under: 'PantryItem' },
    Pantry: { field: 'homeId', under: 'Home' },
    Membership: { field: 'homeId', under: 'Home' },
    StorageLocation: { field: 'homeId', under: 'Home' },
    BrandListEntry: { field: 'brandListId', under: 'BrandList' },
  };

/**
 * The scope rows a cache seed holds land in the replica too, as the device
 * holds them there, once the suite has opened it. A new row is completed for
 * its feed's selection (`complete`), as the feed answers it; a row already
 * held takes only what the seed's own selection states, as a second write to
 * Apollo's cache changes only its fields.
 */
export function landSeededRows(data: unknown, complete: CompleteRow): void {
  const store = handle().heldReplica();
  if (!store) return;
  landNamedReference(data);
  const tables = new Map<
    string,
    { table: RowTable<unknown, unknown>; scope: SeedScope }
  >();
  const add = (scope: SeedScope, list: readonly RowTable<unknown, unknown>[]) =>
    list.forEach(table => tables.set(table.typename, { table, scope }));
  const { LIST_ROW_TABLES, SHOPPING_LIST_TABLE } =
    jest.requireActual<ListRowsModule>(
      '#entities/shoppingList/listRows.generated',
    );
  add('list', LIST_ROW_TABLES);
  add(
    'pantry',
    jest.requireActual<PantryRowsModule>(
      '#entities/pantryItem/pantryRows.generated',
    ).PANTRY_ROW_TABLES,
  );
  add(
    'home',
    jest.requireActual<HomeRowsModule>('#entities/home/homeRows.generated')
      .HOME_ROW_TABLES,
  );
  add(
    'account',
    jest.requireActual<AccountRowsModule>(
      '#entities/account/accountRows.generated',
    ).ACCOUNT_ROW_TABLES,
  );
  const rows: ServerRow[] = [];
  const visit = (
    value: unknown,
    under: Readonly<Record<string, string>>,
  ): void => {
    if (Array.isArray(value)) {
      value.forEach(entry => visit(entry, under));
      return;
    }
    if (!isRecord(value)) return;
    const { __typename: typename, id } = value;
    const found =
      typeof typename === 'string' ? tables.get(typename) : undefined;
    let entity: Record<string, unknown> = value;
    // A line or collaborator under a list is that list's, as the feed states it.
    const listId = under.ShoppingList;
    if (
      found?.scope === 'list' &&
      found.table.name !== SHOPPING_LIST_TABLE.name &&
      listId &&
      !('shoppingList' in value)
    ) {
      entity = {
        ...entity,
        shoppingList: { __typename: 'ShoppingList', id: listId },
      };
    }
    const parent =
      typeof typename === 'string' ? PARENT_OF[typename] : undefined;
    const parentId = parent ? under[parent.under] : undefined;
    if (parent && parentId && !(parent.field in value)) {
      entity = { ...entity, [parent.field]: parentId };
    }
    if (found && typeof id === 'string') {
      const [heldRow] = store.read(
        `SELECT * FROM ${found.table.name} WHERE id = ?`,
        [id],
      );
      rows.push({
        table: found.table.name,
        row: {
          ...(heldRow
            ? restated(rowTables().decodeRow(found.table, heldRow), entity)
            : complete(found.scope, entity)),
          id,
        },
      });
    }
    const next =
      typeof typename === 'string' && typeof id === 'string'
        ? { ...under, [typename]: id }
        : under;
    Object.values(value).forEach(entry => visit(entry, next));
  };
  visit(data, {});
  if (rows.length > 0) handle().heldReplicaWrites()?.applyServer({ rows });
}

/**
 * What a held row takes of a seed: each field it states, an object over the
 * entity it holds there merged into that one, as a second write to Apollo's
 * cache merges a normalized entity.
 */
function restated(
  held: unknown,
  stated: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(stated).map(([field, value]) => {
      const before = isRecord(held) ? held[field] : undefined;
      return [
        field,
        isRecord(value) && isRecord(before) && sameEntity(before, value)
          ? { ...before, ...restated(before, value) }
          : value,
      ];
    }),
  );
}

const sameEntity = (
  held: Record<string, unknown>,
  stated: Record<string, unknown>,
) =>
  !Array.isArray(stated) &&
  typeof stated.__typename === 'string' &&
  held.__typename === stated.__typename &&
  (!('id' in stated) || held.id === stated.id);

/** The position a seed holds a scope at. */
export const HELD_CURSOR = 'c1';

/**
 * The feed has read every scope of `kind` the person reaches, `ids`, each in
 * full: what the replica holds of the kind is the whole of it.
 */
export function holdScopes(kind: string, ids: readonly string[]): void {
  const { writePosition, writeReach } = replica();
  handle()
    .heldReplica()
    ?.transaction(tx => {
      writeReach(tx, kind, ids);
      for (const id of ids) writePosition(tx, kind, id, HELD_CURSOR, 0);
    });
}

/** The person reaches `ids` of `kind`, which the feed has not read yet. */
export function reachScopes(kind: string, ids: readonly string[]): void {
  const { writeReach } = replica();
  handle()
    .heldReplica()
    ?.transaction(tx => writeReach(tx, kind, ids));
}

/**
 * The scope as an app update leaves it until it is read again: whole in the
 * tables the update `kept`, and unread in the rest of its kind's.
 */
export function leaveScopeUpdated(
  kind: string,
  id: string,
  kept: readonly string[],
): void {
  const { deletePosition } = replica();
  handle()
    .heldReplica()
    ?.transaction(tx => {
      deletePosition(tx, id);
      for (const table of kept) {
        tx.read(
          'INSERT INTO kept_table (scope_id, kind, table_name) VALUES (?, ?, ?)',
          [id, kind, table],
        );
      }
    });
}

/** A scope the replica holds, at the position it keeps for it. */
export interface KeptPosition {
  id: string;
  kind: string;
  cursor: string;
  snapshotAt: number;
}

/** The scopes the replica holds, each at the position it keeps. */
export function keptPositions(): KeptPosition[] {
  const kept =
    handle()
      .heldReplica()
      ?.read('SELECT scope_id, kind, cursor, snapshot_at FROM sync_cursor') ??
    [];
  return kept.flatMap(({ scope_id: id, kind, cursor, snapshot_at: at }) =>
    typeof kind === 'string' && typeof cursor === 'string'
      ? [
          {
            id: String(id),
            kind,
            cursor,
            snapshotAt: typeof at === 'number' ? at : 0,
          },
        ]
      : [],
  );
}

/**
 * Holds each position the replica keeps, through the step a launch's open
 * runs, so what a seed wrote reads as read and a scope it keeps none for
 * reads in full.
 */
function holdKeptPositions(): void {
  const store = handle().heldReplica();
  if (!store) return;
  const { REPLICA_SCOPES } = jest.requireActual<FeedRegistryModule>(
    '#apollo/feed/feedRegistry',
  );
  replica().holdKeptPositions(store, REPLICA_SCOPES);
}

const pendingWritesModule = () =>
  jest.requireActual<typeof import('#apollo/pendingWrites/pendingWrites')>(
    '#apollo/pendingWrites/pendingWrites',
  );

/** The clients a suite attached the replica to, let go before it closes. */
const attached = new Set<ApolloCache>();

/**
 * The replica goes after each test with its file, so the next test starts on
 * a new device: a session end keeps the reference data.
 */
export function dropReplicaForSeeds(): void {
  // A describe's hooks run before the file's, so a write left pending is let
  // go here, while the replica it is held in is still open.
  for (const cache of attached) {
    pendingWritesModule().pendingWritesOf(cache).setReplica(null);
  }
  attached.clear();
  clearPositions();
  jest
    .requireActual<typeof import('#store/sessionScopedStores')>(
      '#store/sessionScopedStores',
    )
    .resetSessionScopedStores();
  replica().endReplicaProcess();
  jest
    .requireActual<typeof import('#platform/install')>('#platform/install')
    .requirePlatform('rowDatabase')
    .remove(replica().REPLICA_DATABASE);
}

/**
 * Rows land as the feed lands them, over what a seed completed: a seed's
 * unstated fields are completed from the SDL (a boolean reads true), so a
 * fixture states here what its subject turns on.
 */
export function landListRows(rows: readonly ServerRow[]): void {
  const references = new Set(referenceRowTables().map(table => table.name));
  landNamedReference(
    rows.flatMap(({ table, row }) => (references.has(table) ? [] : [row])),
  );
  handle().heldReplicaWrites()?.applyServer({ rows });
}

/** The REFERENCE scope's tables: its root, then each entity it holds. */
export const referenceRowTables = () => [
  ...jest.requireActual<OfflineLimitsRowsModule>(
    '#entities/offlineLimits/offlineLimitsRows.generated',
  ).OFFLINE_LIMITS_ROW_TABLES,
  ...jest.requireActual<UnitRowsModule>('#entities/unit/unitRows.generated')
    .UNIT_ROW_TABLES,
  ...jest.requireActual<CurrencyRowsModule>(
    '#entities/currency/currencyRows.generated',
  ).CURRENCY_ROW_TABLES,
  ...jest.requireActual<CategoryRowsModule>(
    '#entities/category/categoryRows.generated',
  ).CATEGORY_ROW_TABLES,
  ...jest.requireActual<StoreChainRowsModule>(
    '#entities/storeChain/storeChainRows.generated',
  ).STORE_CHAIN_ROW_TABLES,
];

/** The containers tests hold stock in, by symbol. */
const CONTAINERS: ReadonlySet<string> = new Set([
  'bag',
  'bottle',
  'box',
  'btl',
  'can',
  'carton',
  'case',
  'jar',
  'pack',
  'tub',
]);

/** What an amount in a unit is rounded to, as the API states it; 0.01 for any other. */
const PRECISIONS: ReadonlyMap<string, number> = new Map([
  ['g', 1],
  ['mL', 1],
  ['oz', 0.1],
  ['fl oz', 0.5],
  ['tbsp', 0.5],
  ['tsp', 0.25],
  ['cup', 0.125],
]);

/**
 * A reference row as a test states it: a unit is shown in decimals, is no
 * count of another, and is a container and rounded only by its symbol, unless
 * it says; a category's type is held under the feed's alias.
 */
export const statedReference = (
  stated: Record<string, unknown>,
): Record<string, unknown> => {
  const { UNIT_TABLE } = jest.requireActual<UnitRowsModule>(
    '#entities/unit/unitRows.generated',
  );
  const { CATEGORY_TABLE } = jest.requireActual<CategoryRowsModule>(
    '#entities/category/categoryRows.generated',
  );
  if (stated.__typename === UNIT_TABLE.typename) {
    return {
      isDisplayedAsFraction: false,
      hasStandardCountFactor: false,
      baseUnitId: null,
      unitRole: CONTAINERS.has(String(stated.symbol))
        ? 'CONTAINER'
        : 'MEASUREMENT',
      minPrecision: PRECISIONS.get(String(stated.symbol)) ?? 0.01,
      ...stated,
    };
  }
  if (stated.__typename === CATEGORY_TABLE.typename) {
    const { type, ...row } = stated;
    return type === undefined ? row : { categoryType: type, ...row };
  }
  return stated;
};

/** Set while seeds land ahead of the reference data (`withoutNamedReference`). */
let referenceArrivesLater = false;

/**
 * Lands what `land` lands without the units, categories and chains its rows
 * name, as when the feed lands a kind before the reference data answers.
 */
export function withoutNamedReference(land: () => void): void {
  referenceArrivesLater = true;
  try {
    land();
  } finally {
    referenceArrivesLater = false;
  }
}

/**
 * Each unit, category and chain `data` names lands as the reference feed
 * lands it, unless the device holds that id, so a test states one only where
 * it reads it; a seed landing ahead of the reference data lands none.
 */
export function landNamedReference(data: unknown): void {
  if (referenceArrivesLater) return;
  const store = handle().heldReplica();
  if (!store) return;
  const tables = new Map(
    referenceRowTables().map(table => [table.typename, table]),
  );
  const named = new Map<
    string,
    { table: string; id: string; entity: Record<string, unknown> }
  >();
  const unitTable = tables.get('Unit');
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isRecord(value)) return;
    // A figure or reading names its unit by id alone: a test's unit goes by
    // its symbol's id (`unitIdOf`), and a unit stated in full wins.
    const { unitId } = value;
    if (unitTable && typeof unitId === 'string' && unitId.startsWith('unit-')) {
      const key = `${unitTable.name}:${unitId}`;
      named.set(key, {
        table: unitTable.name,
        id: unitId,
        entity: {
          __typename: 'Unit',
          symbol: unitId.slice('unit-'.length),
          name: unitId.slice('unit-'.length),
          ...named.get(key)?.entity,
        },
      });
    }
    const { __typename: typename, id } = value;
    const table = typeof typename === 'string' ? tables.get(typename) : null;
    if (table && typeof id === 'string') {
      const key = `${table.name}:${id}`;
      named.set(key, {
        table: table.name,
        id,
        entity: { ...named.get(key)?.entity, ...value },
      });
    }
    Object.values(value).forEach(visit);
  };
  visit(data);
  const { completeRow } = scopeRowSeed;
  const rows: ServerRow[] = [...named.values()].flatMap(
    ({ table, id, entity }) =>
      store.read(`SELECT id FROM ${table} WHERE id = ?`, [id]).length > 0
        ? []
        : [
            {
              table,
              row: {
                ...completeRow('reference', statedReference(entity)),
                id,
              },
            },
          ],
  );
  if (rows.length === 0) return;
  holdScopes(SyncScopeKind.Reference, [REFERENCE_SCOPE]);
  handle().heldReplicaWrites()?.applyServer({ rows });
}

/**
 * A suite's client shows the scopes' writes through the replica the suite
 * opened, as launch's restore step attaches it.
 */
export function attachReplicaForSeeds(cache: ApolloCache): void {
  const writes = handle().heldReplicaWrites();
  if (!writes) return;
  holdKeptPositions();
  pendingWritesModule().pendingWritesOf(cache).setReplica(writes);
  attached.add(cache);
}

/** What seeds landed in the replica, held as a launch holds it. */
export function seedsLanded(): void {
  holdKeptPositions();
}

/** A line not yet bought, priced by an estimate, a suggestion, or neither. */
export interface UnboughtLine {
  id: string;
  estimated?: number;
  suggested?: number;
  quantity?: number;
}

/**
 * Lines not yet bought land on `listId`, as the feed lands them, for the
 * figures the device sums from them (the cost to go).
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
          estimated: estimated === undefined ? null : money(estimated),
        },
        suggestedPrice:
          suggested === undefined
            ? null
            : {
                __typename: 'PriceSuggestion',
                price: money(suggested),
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

// Loaded with this module, never first inside a test: the SDL completer it
// loads registers its hooks as it loads.
const scopeRowSeed = jest.requireActual<ScopeRowSeedModule>('./scopeRowSeed');
