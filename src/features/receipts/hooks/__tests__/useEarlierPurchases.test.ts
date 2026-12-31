import type { OperationVariables } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  aReceipt,
  checkInAnswer,
  sentLinesOf,
} from '#/test-utils/builders/receipt';
import { lineChoice } from '../../__tests__/helpers/receiptFixtures';
import { useReceiptCheckIn } from '../useReceiptCheckIn';
import { CreateReceiptCheckInDocument } from '../useReceiptCheckIn.generated';
import { checkInLineToSend } from '../../offline/checkInLine';
import { useReceiptDraft } from '../../store/receiptDraftStore';
import type { PickedPurchase } from '../../domain/earlierPurchase';
import { useEarlierPurchases } from '../useEarlierPurchases';
import { EarlierPurchasesOfItemDocument } from '../useEarlierPurchases.generated';

const ME = 'user-1';
const HOME = 'home-1';
const EGGS = 'purchase-eggs';

const purchase = (
  id: string,
  purchasedAt: string,
  buyer: string,
  { quantity = 12, version = 3 } = {},
) => ({
  node: {
    id,
    version,
    purchasedAt,
    quantity: { value: quantity },
    unitLabel: 'pc',
    purchasedBy: { id: buyer },
  },
});

const purchasesAnswer = (
  edges: ReturnType<typeof purchase>[],
  endCursor: string | null = null,
) => ({
  home: {
    id: HOME,
    purchasesConnection: {
      edges,
      pageInfo: { hasNextPage: endCursor !== null, endCursor },
    },
  },
});

// A receipt from 15 November, reviewed by its buyer in their home.
const onDevice = <T>(hook: () => T, server: EdgeServer) =>
  renderHookOnDevice(hook, {
    seed: [
      anAccount({ id: ME }),
      aHome({ id: HOME, pantries: ['pantry-1'] }),
      aReceipt({
        purchasedOn: '2026-11-15',
        checkIn: { ids: ['check-in-1'], lines: {}, state: 'idle' },
      }),
    ],
    link: server.link,
  });

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('useEarlierPurchases', () => {
  // Only the buyer attaches a receipt, and only to a purchase near its day.
  it("offers the user's own purchases of the item before the receipt's day, newest first", async () => {
    const server = new EdgeServer().answers(
      EarlierPurchasesOfItemDocument,
      purchasesAnswer([
        purchase('older', '2026-11-10T15:00:00.000Z', ME, { quantity: 6 }),
        purchase(EGGS, '2026-11-15T15:00:00.000Z', ME),
        purchase('another-member', '2026-11-15T16:00:00.000Z', 'user-2'),
        purchase('last-month', '2026-10-20T15:00:00.000Z', ME),
      ]),
    );
    const { result } = onDevice(() => useEarlierPurchases('item-eggs'), server);
    await server.answered(EarlierPurchasesOfItemDocument);

    expect(server.requestsFor(EarlierPurchasesOfItemDocument)).toEqual([
      expect.objectContaining({ homeId: HOME, itemId: 'item-eggs' }),
    ]);
    expect(result.current.state).toBe('ready');
    expect(
      result.current.purchases.map(({ id, amount }) => ({ id, amount })),
    ).toEqual([
      { id: EGGS, amount: '12 pc' },
      { id: 'older', amount: '6 pc' },
    ]);
  });

  // Until the API filters by buyer, the user's own may sit past the first page.
  it('reads every page before offering any', async () => {
    const server = new EdgeServer().answersFrom(
      EarlierPurchasesOfItemDocument,
      (variables: OperationVariables) =>
        variables.after
          ? purchasesAnswer([purchase(EGGS, '2026-11-15T15:00:00.000Z', ME)])
          : purchasesAnswer(
              [purchase('another', '2026-11-14T15:00:00.000Z', 'user-2')],
              'c1',
            ),
    );
    const { result } = onDevice(() => useEarlierPurchases('item-eggs'), server);
    await server.answered(EarlierPurchasesOfItemDocument, 2);

    expect(
      server
        .requestsFor(EarlierPurchasesOfItemDocument)
        .map(variables => variables.after ?? null),
    ).toEqual([null, 'c1']);
    expect(result.current.state).toBe('ready');
    expect(result.current.purchases.map(({ id }) => id)).toEqual([EGGS]);
  });

  it('offers none, and says so, where a later page fails', async () => {
    const server = new EdgeServer().answersFrom(
      EarlierPurchasesOfItemDocument,
      (variables: OperationVariables) => {
        if (variables.after) throw new Error('Network request failed');
        return purchasesAnswer(
          [purchase(EGGS, '2026-11-15T15:00:00.000Z', ME)],
          'c1',
        );
      },
    );
    const { result } = onDevice(() => useEarlierPurchases('item-eggs'), server);
    await server.answered(EarlierPurchasesOfItemDocument, 2);

    expect(result.current).toEqual({ purchases: [], state: 'error' });
  });

  // Offering none would read as "you bought none".
  it('says it could not check, offline or not', async () => {
    const server = new EdgeServer().fails(
      EarlierPurchasesOfItemDocument,
      new Error('Network request failed'),
    );
    useStore.setState({ isOnline: false, apiReachable: null });
    const offline = onDevice(() => useEarlierPurchases('item-eggs'), server);
    await server.answered(EarlierPurchasesOfItemDocument);
    expect(offline.result.current).toEqual({ purchases: [], state: 'offline' });
    offline.unmount();

    useStore.setState({ isOnline: true, apiReachable: true });
    const online = onDevice(() => useEarlierPurchases('item-eggs'), server);
    await server.answered(EarlierPurchasesOfItemDocument, 2);
    expect(online.result.current).toEqual({ purchases: [], state: 'error' });
  });

  it('offers none for a line naming no product', () => {
    const server = new EdgeServer().answers(
      EarlierPurchasesOfItemDocument,
      purchasesAnswer([purchase(EGGS, '2026-11-15T15:00:00.000Z', ME)]),
    );
    const { result } = onDevice(() => useEarlierPurchases(null), server);

    expect(result.current).toEqual({ purchases: [], state: 'empty' });
    expect(server.requestsFor(EarlierPurchasesOfItemDocument)).toEqual([]);
  });

  // A product typed over leaves the line naming none until another is picked.
  it("offers none of a product's purchases once the line names no product", async () => {
    const server = new EdgeServer().answers(
      EarlierPurchasesOfItemDocument,
      purchasesAnswer([purchase(EGGS, '2026-11-15T15:00:00.000Z', ME)]),
    );
    let itemId: string | null = 'item-eggs';
    const { result, rerender } = onDevice(
      () => useEarlierPurchases(itemId),
      server,
    );
    await server.answered(EarlierPurchasesOfItemDocument);
    expect(result.current.purchases.map(({ id }) => id)).toEqual([EGGS]);

    itemId = null;
    rerender(undefined);

    expect(result.current).toEqual({ purchases: [], state: 'empty' });
  });

  // The line is sent at the purchase as it was picked: a change another
  // device made since is the API's to refuse, never sent over.
  it('sends a purchase picked here at the version it was picked at, though it moved since', async () => {
    let held = 3;
    const server = new EdgeServer()
      .answersFrom(EarlierPurchasesOfItemDocument, () =>
        purchasesAnswer([
          purchase(EGGS, '2026-11-15T15:00:00.000Z', ME, { version: held }),
        ]),
      )
      .answersFrom(
        CreateReceiptCheckInDocument,
        checkInAnswer({
          refuses: sent => sent.existingPurchase?.version !== held,
          failure: { code: ErrorCode.VersionConflict, errorId: null },
        }),
      );
    const { result } = onDevice(
      () => ({
        earlier: useEarlierPurchases('item-eggs'),
        draft: useReceiptDraft(),
        ...useReceiptCheckIn(undefined),
      }),
      server,
    );
    await server.answered(EarlierPurchasesOfItemDocument);
    const [shown] = result.current.earlier.purchases;
    expect(shown?.id).toBe(EGGS);
    const picked: PickedPurchase = { id: EGGS, seen: shown!.seen };

    held = 4;
    const eggs = checkInLineToSend({
      line: { index: 3, printed: 'EGGS LG 12CT' },
      choice: lineChoice({
        itemId: 'item-eggs',
        price: 4,
        notStocked: true,
        existingPurchase: picked,
      }),
      ids: { purchaseId: 'pur-3', pantryItemId: 'pi-3', newItemId: 'item-3' },
      heldUnit: null,
      currencyCode: 'USD',
    });
    if (!('line' in eggs)) throw new Error(`the line needs ${eggs.needs}`);
    await act(async () => {
      await result.current.checkIn(
        {
          checkInIds: ['check-in-1'],
          pantryId: 'pantry-1',
          purchasedOn: '2026-11-15',
          storeId: 'store-1',
        },
        [eggs.line],
      );
    });

    const [sent] = server.requestsFor(CreateReceiptCheckInDocument);
    expect(sent && sentLinesOf(sent)[0]?.existingPurchase).toEqual({
      id: EGGS,
      version: 3,
    });
    expect(result.current.draft?.failed).toEqual({
      3: ErrorCode.VersionConflict,
    });
  });
});
