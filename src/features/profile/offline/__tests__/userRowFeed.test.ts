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
} from '#entities/account/accountRows.generated';
import { onNotificationsArrived } from '#entities/account/notificationArrivals';
import {
  reviewHelpfulRows,
  savedRecipeRows,
} from '#entities/recipe/savedRecipeRows.generated';
import { dismissedSuggestionRows } from '#entities/dismissedSuggestion/dismissalRows.generated';
import { dislikedFoodRows } from '#entities/dislikedFood/dislikedFoodRows.generated';
import { storeRows, usualStoreRows } from '#entities/store/storeRows.generated';
import {
  NotificationStatus,
  RestrictionSeverity,
  SuggestionSurface,
  UnitSystem,
} from '#graphql/generated/schemaTypes';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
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
  isEnabled: true,
};

const notification = (
  id: string,
  status: NotificationStatus = NotificationStatus.Sent,
) => ({
  __typename: 'Notification',
  id,
  status,
});

const entry = (id: string) => ({
  __typename: 'BrandListEntry',
  id,
  version: 1,
  brandListId: 'brand-list-1',
  brand: { __typename: 'Brand', id: 'brand-1', version: 1, name: 'Acme' },
});

const saved = {
  __typename: 'SavedRecipe',
  id: 'saved-1',
  recipeId: 'recipe-1',
  folder: 'Weeknights',
};

const dismissal = {
  __typename: 'DismissedSuggestion',
  id: `user:${ME}:item-1:${SuggestionSurface.Shopping}`,
  itemId: 'item-1',
  surface: SuggestionSurface.Shopping,
};

const vote = {
  __typename: 'ReviewHelpful',
  id: `user:${ME}:review-1`,
  reviewId: 'review-1',
  isHelpful: true,
};

const dislike = {
  __typename: 'DislikedFood',
  id: `user:${ME}:mushrooms`,
  itemId: 'mushrooms',
  food: { __typename: 'Item', id: 'mushrooms', name: 'Mushrooms' },
};

/** The person's own label, and the usual store naming it. */
const ownStore = {
  __typename: 'Store',
  id: 'store-own',
  name: 'Corner Grocer',
  ownerHomeId: null,
  ownerUserId: ME,
};

const ownUsual = (storeId: string) => ({
  __typename: 'UsualStore',
  id: `user:${ME}:${storeId}`,
  ownerHomeId: null,
  ownerUserId: ME,
  store: { __typename: 'Store', id: storeId, name: 'Corner Grocer' },
  chain: null,
});

const usualIds = () =>
  db()
    .select({ id: usualStoreRows.id })
    .from(usualStoreRows)
    .all()
    .map(({ id }) => id)
    .sort();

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

    (await userFeedOnStore.snapshots(client, [ME])).data?.[0]?.replace();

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
    (await userFeedOnStore.snapshots(client, [ME])).data?.[0]?.replace();

    const answer = await userFeedOnStore.pull(client, [
      { id: ME, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(unitSystem()).toBe(UnitSystem.Imperial);
    expect(entryIds()).toEqual([]);
  });

  it('lands a save, a dismissal, a vote and a dislike, and drops each the feed removes', async () => {
    const client = openWith({
      accountSnapshot: () =>
        wholeList([
          account(UnitSystem.Metric),
          saved,
          dismissal,
          vote,
          dislike,
        ]),
      accountPull: () =>
        pulled([
          page(ME, {
            removed: [
              { entityType: 'SavedRecipe', id: saved.id },
              { entityType: 'DismissedSuggestion', id: dismissal.id },
              { entityType: 'ReviewHelpful', id: vote.id },
              { entityType: 'DislikedFood', id: dislike.id },
            ],
          }),
        ]),
    });
    (await userFeedOnStore.snapshots(client, [ME])).data?.[0]?.replace();

    expect(db().select().from(savedRecipeRows).get()).toMatchObject({
      recipeId: 'recipe-1',
      folder: 'Weeknights',
    });
    expect(db().select().from(dismissedSuggestionRows).get()).toMatchObject({
      surface: SuggestionSurface.Shopping,
      itemId: 'item-1',
    });
    expect(db().select().from(reviewHelpfulRows).get()?.reviewId).toBe(
      'review-1',
    );
    expect(db().select().from(dislikedFoodRows).get()).toMatchObject({
      itemId: 'mushrooms',
      food: { name: 'Mushrooms' },
    });

    const answer = await userFeedOnStore.pull(client, [
      { id: ME, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(db().select().from(dismissedSuggestionRows).all()).toEqual([]);
    expect(db().select().from(reviewHelpfulRows).all()).toEqual([]);
    expect(db().select().from(savedRecipeRows).all()).toEqual([]);
    expect(db().select().from(dislikedFoodRows).all()).toEqual([]);
  });

  it("lands the person's own stores, and drops a usual store the feed removes", async () => {
    const client = openWith({
      accountSnapshot: () =>
        wholeList([
          account(UnitSystem.Metric),
          ownStore,
          ownUsual('store-own'),
          ownUsual('store-public'),
        ]),
      accountPull: () =>
        pulled([
          page(ME, {
            removed: [
              { entityType: 'UsualStore', id: `user:${ME}:store-public` },
            ],
          }),
        ]),
    });
    (await userFeedOnStore.snapshots(client, [ME])).data?.[0]?.replace();

    expect(db().select().from(storeRows).get()).toMatchObject({
      id: 'store-own',
      ownerUserId: ME,
    });
    expect(usualIds()).toEqual([
      `user:${ME}:store-own`,
      `user:${ME}:store-public`,
    ]);

    const answer = await userFeedOnStore.pull(client, [
      { id: ME, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(usualIds()).toEqual([`user:${ME}:store-own`]);
  });

  it("leaves a household's usual stores when the account is read in full", async () => {
    const client = openWith({
      accountSnapshot: () => wholeList([account(UnitSystem.Metric)]),
    });
    heldReplicaWrites()?.applyServer({
      rows: [
        {
          table: 'usual_store',
          row: {
            ...ownUsual('store-home'),
            id: 'home-1:store-home',
            ownerHomeId: 'home-1',
            ownerUserId: null,
          },
        },
        { table: 'usual_store', row: ownUsual('store-gone') },
      ],
    });

    (await userFeedOnStore.snapshots(client, [ME])).data?.[0]?.replace();

    expect(usualIds()).toEqual(['home-1:store-home']);
  });

  it('leaves no account row after a sign-out', async () => {
    const client = openWith({
      accountSnapshot: () =>
        wholeList([
          account(UnitSystem.Metric),
          restriction,
          brandList,
          ownStore,
          ownUsual('store-own'),
        ]),
    });
    (await userFeedOnStore.snapshots(client, [ME])).data?.[0]?.replace();

    resetSessionScopedStores();

    expect(db().select().from(storeRows).all()).toEqual([]);
    expect(usualIds()).toEqual([]);

    expect(db().select().from(accountRows).all()).toEqual([]);
    expect(db().select().from(dietaryRestrictionRows).all()).toEqual([]);
    expect(db().select().from(brandListRows).all()).toEqual([]);
  });
});

describe('a notification the account feed brings', () => {
  const heard = jest.fn();
  let stopHearing: () => void = () => undefined;

  beforeEach(() => {
    heard.mockClear();
    stopHearing = onNotificationsArrived(arrived =>
      heard(arrived.map(({ id }) => id)),
    );
  });

  afterEach(() => stopHearing());

  async function openHolding(changed: unknown[]) {
    const client = openWith({
      accountSnapshot: () =>
        wholeList([account(UnitSystem.Metric), notification('held')]),
      accountPull: () => pulled([page(ME, { changed })]),
    });
    (await userFeedOnStore.snapshots(client, [ME])).data?.[0]?.replace();
    return client;
  }

  it('is reported as arrived when a pull a poke asked for adds it', async () => {
    const client = await openHolding([notification('new')]);

    const answer = await userFeedOnStore.pull(client, [
      { id: ME, cursor: 'c0', poked: true },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(heard).toHaveBeenCalledWith(['new']);
  });

  it('is not reported when it lands from a catch-up', async () => {
    const client = await openHolding([notification('new')]);

    const answer = await userFeedOnStore.pull(client, [
      { id: ME, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(heard).not.toHaveBeenCalled();
  });

  it('is not reported when a full read lands it', async () => {
    await openHolding([]);

    expect(heard).not.toHaveBeenCalled();
  });

  it('is not reported again when a poke brings a change to it', async () => {
    const client = await openHolding([
      notification('held', NotificationStatus.Read),
    ]);

    const answer = await userFeedOnStore.pull(client, [
      { id: ME, cursor: 'c0', poked: true },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(heard).not.toHaveBeenCalled();
  });
});
