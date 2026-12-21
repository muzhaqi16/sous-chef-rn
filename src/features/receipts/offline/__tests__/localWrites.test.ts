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
import type { CheckInLineToSend } from '../checkInLine';
import {
  createReceiptCheckInWrite,
  localCheckInLines,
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
          purchaseId:
            useReceiptDraftStore.getState().draft?.checkIn?.lines[index]
              ?.purchaseId,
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

describe("a check-in's lines on the device", () => {
  const LIST_LINE = {
    id: 'line-1',
    quantity: 2,
    unit: null,
    purchaseInfo: { purchasedQuantity: null },
  };
  const sent = (
    index: number,
    input: Partial<CheckInLineToSend['input']> = {},
    itemName = `Item ${index}`,
    amount: CheckInLineToSend['amount'] = { packages: { count: 1 } },
  ): CheckInLineToSend => ({
    index,
    itemName,
    stocked: true,
    amount,
    input: {
      purchaseId: `pur-${index}`,
      pantryItemId: `pi-${index}`,
      item: { id: 'cat-milk' },
      stockAmount: { packages: { count: 1 } },
      ...input,
    },
  });
  const shown = (lines: CheckInLineToSend[]) =>
    localCheckInLines(PANTRY_ID, lines).map(({ stack }) => ({
      id: stack?.id,
      joined: stack?.joined ?? false,
      quantity: stack?.row.quantity,
    }));

  it('shows two lines of one known item as one row at their total', () => {
    expect(shown([sent(0), sent(1)])).toEqual([
      { id: 'pi-0', joined: false, quantity: 2 },
      { id: 'pi-1', joined: true, quantity: 1 },
    ]);
  });

  it('keeps apart one item bought in two units', () => {
    const inUnit = (index: number, unitId: string) =>
      sent(index, {
        stockAmount: { packages: { count: 1, unit: { id: unitId } } },
      });
    expect(
      shown([inUnit(0, 'unit-a'), inUnit(1, 'unit-b')]).map(
        ({ joined }) => joined,
      ),
    ).toEqual([false, false]);
  });

  // Only the server can tell whether two typed names are one item.
  it('never joins typed names', () => {
    const typed = (index: number) =>
      sent(
        index,
        { item: { inline: { id: `typed-${index}`, name: 'Oat milk' } } },
        'Oat milk',
      );
    expect(shown([typed(0), typed(1)]).map(({ joined }) => joined)).toEqual([
      false,
      false,
    ]);
  });

  // IN-01: the spinach whose price went unread costs nothing known, never 0.
  it('shows a line whose price went unread at no cost', () => {
    const [spinach] = localCheckInLines(PANTRY_ID, [
      {
        ...sent(
          0,
          {
            shoppingListItemId: 'line-1',
            stockAmount: { measured: { value: 0.5, unit: { id: 'unit-lb' } } },
          },
          'Spinach',
          { measured: { quantity: 0.5, unitId: 'unit-lb' } },
        ),
        listLine: { ...LIST_LINE, item: { id: 'cat-milk' } },
      },
    ]);
    expect(spinach?.stack?.row.costPerUnit ?? null).toBeNull();
  });

  it.each([
    ['a stated amount', { measured: { value: 2, unit: { id: 'pc' } } }, 2.95],
    ['an amount the receipt left out', undefined, null],
  ])('prices each unit from %s', (_case, stockAmount, perUnit) => {
    const [avocados] = localCheckInLines(PANTRY_ID, [
      {
        ...sent(
          0,
          {
            shoppingListItemId: 'line-1',
            stockAmount,
            totalPrice: { amount: '5.90', currencyCode: 'USD' },
          },
          'Avocados',
          { measured: { quantity: 2, unitId: 'pc' } },
        ),
        listLine: { ...LIST_LINE, item: { id: 'cat-avocado' } },
      },
    ]);
    expect(avocados?.stack?.row).toMatchObject({ quantity: 2, unitId: 'pc' });
    expect(avocados?.stack?.row.costPerUnit?.amount ?? null).toBe(perUnit);
  });

  it('ticks the list line of a line kept out of the pantry', () => {
    const [kept] = localCheckInLines(PANTRY_ID, [
      {
        ...sent(0, { pantryItemId: undefined, shouldAddToPantry: false }),
        stocked: false,
        listLine: LIST_LINE,
      },
    ]);
    expect(kept).toEqual({ listLineId: 'line-1' });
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
          lines: [{ pantryItemId: 'new-1' }],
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
    useReceiptDraftStore.getState().ensureCheckInIds([0]);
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
