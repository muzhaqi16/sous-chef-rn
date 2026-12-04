import { makeCache } from '#apollo/cache';
import { PendingWrites } from '#apollo/pendingWrites/pendingWrites';
import type { PendingWrite } from '#apollo/pendingWrites/types';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { completeSeed, seedQuery } from '#/test-utils/apolloMockProvider';
import { UsualStoreSource } from '#graphql/generated/schemaTypes';
import {
  readUsualStores,
  writeUsualStores,
  type UsualStoreEntry,
} from '#entities/store/usualStores';
import { UsualStoresDocument } from '#entities/store/usualStores.generated';
import { useReceiptDraftStore } from '../../store/receiptDraftStore';
import { seedDraft } from '../../__tests__/helpers/receiptFixtures';
import { CreateReceiptCheckInDocument } from '../../hooks/useReceiptCheckIn.generated';
import {
  createReceiptCheckInWrite,
  type CheckInInputs,
  type LocalCheckInLine,
} from '../localWrites';

const NOW = '2026-10-30T10:00:00.000Z';
const PANTRY_ID = 'pantry-1';

function setup() {
  const cache = makeCache();
  const table = { CreateReceiptCheckIn: createReceiptCheckInWrite.write };
  return { cache, writes: new PendingWrites(cache, table) };
}

type Setup = ReturnType<typeof setup>;

const line = (id: string, itemName = 'Milk'): LocalCheckInLine => ({
  stack: { id, row: { pantryId: PANTRY_ID, itemName, quantity: 1 } },
});

const recordOf = (
  { writes }: Setup,
  lines: LocalCheckInLine[],
  id = 'check-in-1',
  extra: Partial<CheckInInputs> = {},
) => {
  const inputs: CheckInInputs = {
    pantryId: PANTRY_ID,
    lines,
    now: NOW,
    ...extra,
  };
  return writes.begin(
    CreateReceiptCheckInDocument,
    {
      input: {
        id,
        pantryId: PANTRY_ID,
        lines: lines.map(({ stack }, index) => ({
          clientId: String(index),
          pantryItemId: stack?.id,
        })),
      },
    },
    inputs,
  );
};

/** The server answers: Apollo writes it to the root, then the write commits. */
function answered(
  { cache, writes }: Setup,
  { id, document, variables }: PendingWrite,
  results: Record<string, unknown>[],
): void {
  const stated = completeSeed(document, variables, {
    createReceiptCheckIn: {
      __typename: 'CreateReceiptCheckInPayload',
      receiptCheckIn: { __typename: 'ReceiptCheckIn', id: 'check-in-1' },
      pantry: { __typename: 'Pantry', id: PANTRY_ID },
      results,
    },
  });
  seedQuery(cache, {
    id: 'ROOT_MUTATION',
    query: document,
    variables,
    data: stated,
  });
  writes.confirm(id, stated);
  writes.rebuild();
}

const recorded = (index: number, id: string, quantity: number) => ({
  __typename: 'ReceiptCheckInLineOutcome',
  index,
  clientId: String(index),
  success: true,
  pantryItem: { __typename: 'PantryItem', id, quantity },
});

describe('a check-in', () => {
  // It adds its store to the usual ones, and a removal names that store.
  it('keeps the order of the store it was sent with', () => {
    const sent = (input: Record<string, unknown>) =>
      createReceiptCheckInWrite.write.orderedBy?.({
        id: 'write-1',
        operationName: operationNameOf(CreateReceiptCheckInDocument),
        document: CreateReceiptCheckInDocument,
        variables: { input },
        inputs: { pantryId: PANTRY_ID, lines: [], now: NOW },
      });

    expect(sent({ storeId: 'store-1' })).toBe('store-1');
    expect(sent({})).toBeUndefined();
  });
});

describe('the store a check-in adds to the household', () => {
  const HOME_ID = 'home-1';
  const ALDI = { store: { id: 'store-aldi', name: 'ALDI' } };
  const held = (id: string): UsualStoreEntry => ({
    __typename: 'UsualStore',
    id: `${HOME_ID}:${id}`,
    addedVia: UsualStoreSource.Picked,
    pinned: false,
    lastUsedAt: NOW,
    store: { __typename: 'Store', id, name: id, address: null, chain: null },
    chain: null,
  });
  const withStores = (...ids: string[]) => {
    const set = setup();
    writeUsualStores(set.cache, HOME_ID, ids.map(held));
    return set;
  };
  const adding = (set: Setup) =>
    recordOf(set, [line('new-1')], 'check-in-1', {
      newStore: { homeId: HOME_ID, choice: ALDI },
    });
  const stores = ({ cache }: Setup) =>
    readUsualStores(cache, HOME_ID)?.map(entry => entry.store?.id);
  const serverStores = ({ cache }: Setup) =>
    cache
      .readQuery({
        query: UsualStoresDocument,
        variables: { homeId: HOME_ID },
        optimistic: false,
      })
      ?.usualStores.map(entry => entry.store?.id);

  it('shows from the layer, with the root as the server said it', () => {
    const set = withStores('store-ge');

    adding(set);

    expect(stores(set)).toEqual(['store-ge', 'store-aldi']);
    expect(serverStores(set)).toEqual(['store-ge']);
  });

  it('shows again after a restart, carried by the queued write', () => {
    const before = withStores('store-ge');
    const write = adding(before);

    // The queue hands the write to a new cache, which holds only the root.
    const after = withStores('store-ge');
    after.writes.restore([write]);

    expect(stores(after)).toEqual(['store-ge', 'store-aldi']);
  });

  it('leaves nothing when the check-in is refused', () => {
    const set = withStores('store-ge');
    const { id } = adding(set);

    set.writes.refuse(id);

    expect(stores(set)).toEqual(['store-ge']);
  });

  it('is listed once the server has answered, as from a receipt', () => {
    const set = withStores('store-ge');

    answered(set, adding(set), [recorded(0, 'new-1', 1)]);

    expect(serverStores(set)).toEqual(['store-ge', 'store-aldi']);
    expect(readUsualStores(set.cache, HOME_ID)?.[1]).toMatchObject({
      addedVia: UsualStoreSource.Receipt,
    });
  });

  it('keeps the entry of a store the list already names', () => {
    const set = withStores('store-aldi');

    answered(set, adding(set), [recorded(0, 'new-1', 1)]);

    expect(readUsualStores(set.cache, HOME_ID)).toEqual([held('store-aldi')]);
  });

  it('writes nothing to a list never read, which would claim to be whole', () => {
    const set = setup();

    answered(set, adding(set), [recorded(0, 'new-1', 1)]);

    expect(readUsualStores(set.cache, HOME_ID)).toBeNull();
  });
});

describe('a queued check-in refused for good', () => {
  beforeEach(() => {
    useReceiptDraftStore.setState({ draft: null });
    seedDraft();
    useReceiptDraftStore.getState().ensureCheckInIds([0], 1);
    useReceiptDraftStore.getState().markAdded([0]);
    useReceiptDraftStore.getState().setCheckInState('queued');
  });

  it('puts its lines back to send on the receipt', () => {
    const screen = setup();
    const checkInId = useReceiptDraftStore.getState().draft?.checkIn?.ids[0];

    screen.writes.refuse(recordOf(screen, [line('line-a')], checkInId).id);

    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.added).toEqual([]);
    expect(draft?.failed).toEqual({ 0: null });
  });
});
