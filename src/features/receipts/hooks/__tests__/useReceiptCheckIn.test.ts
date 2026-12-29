import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { errorService } from '#services/errorService';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { translateIn } from '#i18n';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { anAccount } from '#/test-utils/builders/account';
import { aPantry } from '#/test-utils/builders/pantry';
import { counted } from '#/test-utils/countedEvents';
import { dueForReview } from '#/test-utils/reviewPrompt';
import { theUnits } from '#/test-utils/builders/reference';
import {
  aReceipt,
  checkInAnswer,
  sentLinesOf,
} from '#/test-utils/builders/receipt';
import { lineChoice } from '../../__tests__/helpers/receiptFixtures';
import { checkInLineToSend } from '../../offline/checkInLine';
import { useReceiptDraft } from '../../store/receiptDraftStore';
import type { ReceiptLineChoice } from '../../store/receiptDraftStore';
import { CreateReceiptCheckInDocument } from '../useReceiptCheckIn.generated';
import { useReceiptCheckIn, type ReceiptToCheckIn } from '../useReceiptCheckIn';

const t = translateIn('receipts');

const PANTRY_ID = 'pantry-1';

/** A confirmed line of a piece of `Item <index>`, paid 1, as the review sends it. */
const line = (index: number, choice: Partial<ReceiptLineChoice> = {}) => {
  const built = checkInLineToSend({
    line: { index, printed: `ITEM ${index}` },
    choice: lineChoice({
      itemId: `item-${index}`,
      itemName: `Item ${index}`,
      unitId: 'unit-pc',
      unitText: 'pc',
      price: 1,
      ...choice,
    }),
    ids: {
      purchaseId: `pur-${index}`,
      pantryItemId: `pi-${index}`,
      newItemId: `item-minted-${index}`,
    },
    heldUnit: null,
    currencyCode: 'USD',
  });
  if (!('line' in built)) throw new Error(`line ${index} needs ${built.needs}`);
  return built.line;
};

const linesUpTo = (count: number) =>
  Array.from({ length: count }, (_, index) => line(index));

const CHECK_IN_ID = 'check-in-1';

const receipt = (): ReceiptToCheckIn => ({
  checkInIds: [CHECK_IN_ID],
  pantryId: PANTRY_ID,
  purchasedOn: '2026-10-15',
  storeId: 'store-1',
});

/** The check-in, the receipt it keeps and the stacks it shows. */
function setUp(server: EdgeServer) {
  return renderHookOnDevice(
    () => {
      const stacks = usePantryItemsIn(PANTRY_ID) ?? [];
      return {
        ...useReceiptCheckIn(undefined),
        draft: useReceiptDraft(),
        stacks: stacks.map(({ id }) => id).sort(),
        itemOf: (id: string) => stacks.find(stack => stack.id === id)?.itemId,
      };
    },
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aPantry({ id: PANTRY_ID }),
        theUnits('pc'),
        aReceipt({
          checkIn: { ids: [CHECK_IN_ID], lines: {}, state: 'idle' },
        }),
      ],
      link: server.link,
    },
  );
}

const refusedWhole = {
  createReceiptCheckIn: {
    __typename: 'ForbiddenError',
    code: ErrorCode.Forbidden,
  },
} as const;

/** The OS's rating prompt, on a device due to ask for one. */
let reviewAsked: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  reviewAsked = dueForReview();
});

describe('useReceiptCheckIn', () => {
  it('shows every line in the pantry before the API answers, and keeps what it recorded', async () => {
    const server = new EdgeServer()
      .answersFrom(CreateReceiptCheckInDocument, checkInAnswer())
      .holds(CreateReceiptCheckInDocument);
    const { result } = setUp(server);

    let sending: ReturnType<typeof result.current.checkIn> | undefined;
    act(() => {
      sending = result.current.checkIn(receipt(), [line(0), line(1)]);
    });
    await server.receives(CreateReceiptCheckInDocument);
    expect(result.current.stacks).toEqual(['pi-0', 'pi-1']);
    // Shown, so added: a second Add sends none of them again.
    expect(result.current.draft?.added).toEqual([0, 1]);

    await server.release();
    await expect(sending).resolves.toEqual({
      status: 'recorded',
      added: [0, 1],
      failed: [],
    });
    expect(result.current.stacks).toEqual(['pi-0', 'pi-1']);
    expect(result.current.draft?.added).toEqual([0, 1]);
    expect(reviewAsked).toHaveBeenCalledTimes(1);
    const [sent] = server.requestsFor(CreateReceiptCheckInDocument);
    expect(sent?.input).toMatchObject({
      id: 'check-in-1',
      pantryId: PANTRY_ID,
      storeId: 'store-1',
      purchasedOn: '2026-10-15',
      lines: [{ purchaseId: 'pur-0' }, { purchaseId: 'pur-1' }],
    });
  });

  it('withdraws only the line the API refused, and names it, counting the receipt once', async () => {
    const server = new EdgeServer().answersFrom(
      CreateReceiptCheckInDocument,
      checkInAnswer({ refuses: sent => sent.purchaseId === 'pur-1' }),
    );
    const { result } = setUp(server);

    await act(async () => {
      await result.current.checkIn(receipt(), [
        line(0),
        line(1, { itemName: 'Cubanelle pepper' }),
      ]);
    });

    expect(result.current.stacks).toEqual(['pi-0']);
    expect(result.current.draft?.failed).toEqual({
      1: ErrorCode.ValidationFailed,
    });
    expect(toastService.error).toHaveBeenCalledWith(
      expect.stringContaining('Cubanelle pepper'),
    );

    await act(async () => {
      await result.current.checkIn(receipt(), [line(2)]);
    });
    expect(result.current.stacks).toEqual(['pi-0', 'pi-2']);
    expect(counted('receipt_checked_in')).toEqual([
      { lines: 1, state: 'recorded' },
    ]);
  });

  it("states the one cause every refused line shares, in the reader's language, and keeps what each was refused on", async () => {
    const server = new EdgeServer().answersFrom(
      CreateReceiptCheckInDocument,
      checkInAnswer({
        refuses: () => true,
        failure: {
          code: ErrorCode.ValidationFailed,
          errorId: 'err-1',
          issues: [{ path: 'lines[0].totalPrice' }],
        },
      }),
    );
    const { result } = setUp(server);

    await act(async () => {
      await result.current.checkIn(receipt(), [
        line(0, { itemName: 'Cubanelle pepper' }),
        line(1, { itemName: ' ' }),
      ]);
    });

    const cause = errorService.messageForCode(ErrorCode.ValidationFailed, t);
    // The blank name is counted, not listed.
    expect(toastService.error).toHaveBeenCalledWith(
      `Couldn't add 2 lines (Cubanelle pepper): ${cause}`,
    );
    expect(result.current.draft?.failedOn).toEqual({
      0: 'totalPrice',
      1: 'totalPrice',
    });
    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'receipt_check_in_lines_failed',
      expect.objectContaining({
        failed_count: 2,
        failed_codes: ErrorCode.ValidationFailed,
        failed_error_ids: 'err-1,err-1',
      }),
    );
  });

  it('withdraws every line when the receipt is refused whole', async () => {
    const server = new EdgeServer().answers(
      CreateReceiptCheckInDocument,
      refusedWhole,
    );
    const { result } = setUp(server);

    let outcome;
    await act(async () => {
      outcome = await result.current.checkIn(receipt(), [line(0), line(1)]);
    });

    expect(outcome).toMatchObject({ status: 'refused' });
    expect(result.current.stacks).toEqual([]);
    // Back to send again: nothing counts as added.
    expect(result.current.draft?.added).toEqual([]);
    expect(reviewAsked).not.toHaveBeenCalled();
    expect(counted('receipt_checked_in')).toEqual([]);
  });

  it('takes back the sends after one refused whole, unsent, and keeps what landed before it', async () => {
    const server = new EdgeServer().answersFrom(
      CreateReceiptCheckInDocument,
      variables =>
        sentLinesOf(variables)[0]?.purchaseId === 'pur-50'
          ? refusedWhole
          : checkInAnswer()(variables),
    );
    const { result } = setUp(server);

    let outcome;
    await act(async () => {
      outcome = await result.current.checkIn(receipt(), linesUpTo(120));
    });

    const range = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, at) => from + at);
    expect(outcome).toMatchObject({ status: 'refused' });
    expect(server.requestsFor(CreateReceiptCheckInDocument)).toHaveLength(2);
    expect(result.current.draft?.added).toEqual(range(0, 50));
    expect(result.current.draft?.failed).toEqual(
      Object.fromEntries(
        range(50, 100).map(index => [index, ErrorCode.Forbidden]),
      ),
    );
    expect(result.current.stacks).toHaveLength(50);
    expect(result.current.stacks).not.toContain('pi-119');
    expect(counted('receipt_checked_in')).toEqual([
      { lines: 50, state: 'recorded' },
    ]);
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });

  it('re-points a typed item the API matched to one it holds', async () => {
    const server = new EdgeServer()
      .answers(CreateReceiptCheckInDocument, {
        createReceiptCheckIn: {
          __typename: 'CreateReceiptCheckInPayload',
          results: [
            {
              index: 0,
              didSucceed: true,
              failure: null,
              item: { id: 'item-held' },
              pantryItem: {
                id: 'pi-0',
                pantryId: PANTRY_ID,
                itemId: 'item-held',
                item: { id: 'item-held' },
              },
              shoppingListItem: null,
            },
          ],
        },
      })
      .holds(CreateReceiptCheckInDocument);
    const { result } = setUp(server);

    let sending: Promise<unknown> | undefined;
    act(() => {
      sending = result.current.checkIn(receipt(), [
        line(0, { itemId: null, itemName: 'Cubanelle pepper' }),
      ]);
    });
    await server.receives(CreateReceiptCheckInDocument);
    expect(result.current.itemOf('pi-0')).toBe('item-minted-0');

    await server.release();
    await sending;
    expect(result.current.itemOf('pi-0')).toBe('item-held');
  });

  it('sends a long receipt in requests of at most 50 lines, each naming the one check-in', async () => {
    const server = new EdgeServer().answersFrom(
      CreateReceiptCheckInDocument,
      checkInAnswer(),
    );
    const { result } = setUp(server);

    await act(async () => {
      await result.current.checkIn(receipt(), linesUpTo(130));
    });

    const sent = server.requestsFor(CreateReceiptCheckInDocument);
    expect(sent.map(variables => sentLinesOf(variables).length)).toEqual([
      50, 50, 30,
    ]);
    expect(
      sent.map(variables => (variables.input as { id: string }).id),
    ).toEqual([CHECK_IN_ID, CHECK_IN_ID, CHECK_IN_ID]);
    expect(result.current.draft?.added).toHaveLength(130);
  });
});
