import { registerApolloClient } from '#apollo/clientRegistry';
import { clearPositions } from '#replica/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
import {
  accountRows,
  brandListEntryRows,
  brandListRows,
  dietaryRestrictionRows,
} from '#entities/user/accountRows.generated';
import {
  RestrictionSeverity,
  UnitSystem,
} from '#graphql/generated/schemaTypes';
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
import { userFeedOnStore } from '../userRowFeed';

/**
 * The account feed over the replica: a full read lands the account, its
 * restriction and its brand list; a change from another device lands on the
 * row; a sign-out leaves none of it.
 */

const ME = 'user-1';

const account = (preferredUnitSystem: UnitSystem) => ({
  __typename: 'User',
  id: ME,
  displayName: 'Sam',
  settings: { id: 'settings-1', preferredUnitSystem },
});

const restriction = {
  __typename: 'DietaryRestriction',
  id: 'restriction-1',
  severity: RestrictionSeverity.Allergy,
  item: null,
};

const brandList = {
  __typename: 'BrandList',
  id: 'brand-list-1',
  version: 1,
  name: 'Avoid',
  enabled: true,
};

const entry = (id: string) => ({
  __typename: 'BrandListEntry',
  id,
  version: 1,
  brandListId: 'brand-list-1',
  brand: { __typename: 'Brand', id: 'brand-1', version: 1, name: 'Acme' },
});

function db() {
  const store = heldReplica();
  if (!store) throw new Error('The replica is not open');
  return rowDb(store);
}

const unitSystem = () =>
  db().select().from(accountRows).get()?.settings?.preferredUnitSystem;

const entryIds = () =>
  db()
    .select({ id: brandListEntryRows.id })
    .from(brandListEntryRows)
    .all()
    .map(({ id }) => id);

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

describe('the account feed over the replica', () => {
  it('lands the account, its restriction and its brand list from a full read', async () => {
    const client = openWith({
      accountSnapshot: () =>
        wholeList([
          account(UnitSystem.Metric),
          restriction,
          brandList,
          entry('entry-1'),
        ]),
    });

    (await userFeedOnStore.snapshot(client, ME)).data?.replace();

    expect(unitSystem()).toBe(UnitSystem.Metric);
    expect(db().select().from(dietaryRestrictionRows).all()).toHaveLength(1);
    expect(db().select().from(brandListRows).get()?.name).toBe('Avoid');
    expect(entryIds()).toEqual(['entry-1']);
  });

  it('lands a change made on another device, and a brand taken off a list', async () => {
    const client = openWith({
      accountSnapshot: () =>
        wholeList([account(UnitSystem.Metric), brandList, entry('entry-1')]),
      accountPull: () =>
        pulled([
          page(ME, {
            changed: [account(UnitSystem.Imperial)],
            removed: [{ entityType: 'BrandListEntry', id: 'entry-1' }],
          }),
        ]),
    });
    (await userFeedOnStore.snapshot(client, ME)).data?.replace();

    const answer = await userFeedOnStore.pull(client, [
      { id: ME, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(unitSystem()).toBe(UnitSystem.Imperial);
    expect(entryIds()).toEqual([]);
  });

  it('leaves no account row after a sign-out', async () => {
    const client = openWith({
      accountSnapshot: () =>
        wholeList([account(UnitSystem.Metric), restriction, brandList]),
    });
    (await userFeedOnStore.snapshot(client, ME)).data?.replace();

    resetSessionScopedStores();

    expect(db().select().from(accountRows).all()).toEqual([]);
    expect(db().select().from(dietaryRestrictionRows).all()).toEqual([]);
    expect(db().select().from(brandListRows).all()).toEqual([]);
  });
});
