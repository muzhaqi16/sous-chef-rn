import { registerApolloClient } from '#apollo/clientRegistry';
import { clearPositions } from '#replica/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
import { categoryRows } from '#entities/category/categoryRows.generated';
import { currencyRows } from '#entities/currency/currencyRows.generated';
import { offlineLimitsRows } from '#entities/offlineLimits/offlineLimitsRows.generated';
import { storeChainRows } from '#entities/storeChain/storeChainRows.generated';
import { unitRows } from '#entities/unit/unitRows.generated';
import { CategoryType, UnitType } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { endReplicaProcess, restoreReplica } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import {
  clientOver,
  page,
  pulled,
  wholeList,
  type Server,
} from '#/test-utils/feedServer';
import { referenceFeedOnStore } from '../referenceRowFeed';

const REFERENCE = 'reference000000000000000000';

const limits = {
  __typename: 'OfflineLimits',
  id: REFERENCE,
  historyWindowDays: 90,
  replayWindowDays: 7,
};

const unit = (name: string) => ({
  __typename: 'Unit',
  id: 'unit-lb',
  name,
  symbol: 'lb',
  type: UnitType.Weight,
});

const currency = {
  __typename: 'Currency',
  id: 'currency-all',
  currencyCode: 'ALL',
  decimalPlaces: 0,
  isActive: false,
};

const category = {
  __typename: 'Category',
  id: 'category-dairy',
  version: 1,
  name: 'Dairy',
  categoryType: CategoryType.General,
};

const chain = { __typename: 'StoreChain', id: 'chain-1', name: 'Conad' };

function db() {
  const store = heldReplica();
  if (!store) throw new Error('The replica is not open');
  return rowDb(store);
}

function openWith(server: Partial<Server>) {
  const client = clientOver(server);
  registerApolloClient(client);
  restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(client.cache));
  return client;
}

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  clearPositions();
});

describe('the reference feed over the replica', () => {
  it('lands the limits, the units, the currencies, the categories and the chains from a full read', async () => {
    const client = openWith({
      referenceSnapshot: () =>
        wholeList([limits, unit('pound'), currency, category, chain]),
    });

    (
      await referenceFeedOnStore.snapshots(client, [REFERENCE])
    ).data?.[0]?.replace();

    expect(db().select().from(offlineLimitsRows).get()).toEqual({
      id: REFERENCE,
      historyWindowDays: 90,
      replayWindowDays: 7,
    });
    expect(db().select().from(unitRows).get()?.symbol).toBe('lb');
    expect(db().select().from(currencyRows).get()).toMatchObject({
      currencyCode: 'ALL',
      decimalPlaces: 0,
      isActive: false,
    });
    expect(db().select().from(categoryRows).get()).toMatchObject({
      name: 'Dairy',
      categoryType: CategoryType.General,
    });
    expect(db().select().from(storeChainRows).get()?.name).toBe('Conad');
  });

  it('lands a unit renamed since, and drops a chain the server removed', async () => {
    const client = openWith({
      referenceSnapshot: () => wholeList([limits, unit('pound'), chain]),
      referencePull: () =>
        pulled([
          page(REFERENCE, {
            changed: [limits, unit('pounds')],
            removed: [{ entityType: 'StoreChain', id: 'chain-1' }],
          }),
        ]),
    });
    (
      await referenceFeedOnStore.snapshots(client, [REFERENCE])
    ).data?.[0]?.replace();

    const { data } = await referenceFeedOnStore.pull(client, [
      { id: REFERENCE, cursor: 'c1', poked: false },
    ]);
    data?.[0]?.apply();

    expect(db().select().from(unitRows).get()?.name).toBe('pounds');
    expect(db().select().from(storeChainRows).all()).toEqual([]);
  });
});
