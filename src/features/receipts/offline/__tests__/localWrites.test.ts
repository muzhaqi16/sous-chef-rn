import { makeCache } from '#apollo/cache';
import { PendingWrites } from '#apollo/pendingWrites/pendingWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { UsualStoreSource } from '#graphql/generated/schemaTypes';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { usualStoreRows } from '#entities/store/storeRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import {
  attachReplicaForSeeds,
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  landStores,
  namedStore,
  usualStoreRow,
} from '#/test-utils/fixtures/storeFixtures';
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
  const { refused } = createReceiptCheckInWrite.replay;
  const refusals = Object.fromEntries(
    refused ? [['CreateReceiptCheckIn', refused]] : [],
  );
  return { cache, writes: new PendingWrites(cache, table, refusals) };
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
  const ALDI = { store: { id: 'store-aldi', name: 'ALDI' } };
  const receiptRow = (over: Parameters<typeof usualStoreRow>[1] = {}) =>
    usualStoreRow(namedStore('store-aldi', 'ALDI'), {
      addedVia: UsualStoreSource.Receipt,
      lastUsedAt: NOW,
      ...over,
    });
  const homeRow = receiptRow();
  const shopperRow = receiptRow({ ownerHomeId: null, ownerUserId: 'user-1' });

  let writes: ReturnType<typeof pendingWritesOf>;

  beforeEach(() => {
    openReplicaForSeeds();
    const cache = makeCache();
    attachReplicaForSeeds(cache);
    writes = pendingWritesOf(cache);
  });

  afterEach(dropReplicaForSeeds);

  const adding = () =>
    writes.begin(
      CreateReceiptCheckInDocument,
      {
        input: {
          id: 'check-in-1',
          pantryId: PANTRY_ID,
          storeId: 'store-aldi',
          lines: [{ clientId: '0', pantryItemId: 'new-1' }],
        },
      },
      {
        pantryId: PANTRY_ID,
        lines: [line('new-1')],
        now: NOW,
        newStore: { choice: ALDI, rows: [homeRow, shopperRow] },
      } satisfies CheckInInputs,
    );

  /** The usual stores the device holds, by id. */
  const held = () => {
    const store = heldReplica();
    return new Map(
      (store ? rowDb(store).select().from(usualStoreRows).all() : []).map(
        row => [row.id, row],
      ),
    );
  };

  /** The answer, which states the stacks and no usual store. */
  const answer = {
    createReceiptCheckIn: {
      __typename: 'CreateReceiptCheckInPayload',
      receiptCheckIn: { __typename: 'ReceiptCheckIn', id: 'check-in-1' },
      pantry: { __typename: 'Pantry', id: PANTRY_ID },
      results: [recorded(0, 'new-1', 1)],
    },
  };

  it("shows at once, for the household and the shopper, as a receipt's", () => {
    adding();

    expect(held().get(homeRow.id)).toMatchObject({
      addedVia: UsualStoreSource.Receipt,
      ownerHomeId: 'home-1',
    });
    expect(held().get(shopperRow.id)).toMatchObject({
      ownerUserId: 'user-1',
    });
  });

  it('leaves nothing when the check-in is refused', () => {
    const { id } = adding();

    writes.refuse(id);

    expect([...held().keys()]).toEqual([]);
  });

  it('stays once the server has answered, though the answer names none', () => {
    const { id } = adding();

    writes.confirm(id, answer);

    expect([...held().keys()].sort()).toEqual(
      [homeRow.id, shopperRow.id].sort(),
    );
  });

  it('records a use on a store held already, a picked one staying picked', () => {
    landStores({
      usualStores: [
        receiptRow({
          addedVia: UsualStoreSource.Picked,
          lastUsedAt: '2026-10-01T10:00:00.000Z',
        }),
      ],
    });
    const { id } = adding();

    writes.confirm(id, answer);

    expect(held().get(homeRow.id)).toMatchObject({
      addedVia: UsualStoreSource.Picked,
      lastUsedAt: NOW,
    });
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
