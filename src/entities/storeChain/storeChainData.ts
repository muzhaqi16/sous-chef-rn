import { asc } from 'drizzle-orm';
import type { StoreChain } from '#domain/reference';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldIndex, kindRead, NOTHING_HELD } from '#replica/heldIndex';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { STORE_CHAIN_TABLE, storeChainRows } from './storeChainRows.generated';

/** The reference data's store chains by id; empty until it is held. */
export type ChainIndex = ReadonlyMap<string, StoreChain>;

const CHAIN_FIELDS = { id: storeChainRows.id, name: storeChainRows.name };

/** The store chains by id, inside a read already open on the replica or with none. */
export const chainIndexIn = heldIndex(
  SyncScopeKind.Reference,
  STORE_CHAIN_TABLE.name,
  store => rowDb(store).select(CHAIN_FIELDS).from(storeChainRows).all(),
);

const chainsIn = (store: RowStore): readonly StoreChain[] | null =>
  kindRead(store, SyncScopeKind.Reference)
    ? rowDb(store)
        .select(CHAIN_FIELDS)
        .from(storeChainRows)
        .orderBy(asc(storeChainRows.name))
        .all()
    : null;

/** The store chains by id, live; empty until the reference data is held. */
export const useChainIndex = (): ChainIndex =>
  useTableRead(
    heldReplica(),
    STORE_CHAIN_TABLE.name,
    'chainIndex',
    chainIndexIn,
    NOTHING_HELD,
  );

/** Every store chain; null until the reference data is held. */
export const useStoreChains = (): readonly StoreChain[] | null =>
  useTableRead(heldReplica(), STORE_CHAIN_TABLE.name, 'chains', chainsIn, null);
