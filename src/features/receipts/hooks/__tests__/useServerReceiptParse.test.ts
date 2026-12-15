'use no memo';

import { act } from '@testing-library/react-native';
import { ServerError } from '@apollo/client/errors';
import {
  ErrorCode,
  ReceiptLineKind,
  ReceiptParseStatus,
  ReceiptParseWarningCode,
  SettledWorkType,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { anAccount } from '#/test-utils/builders/account';
import { listensForPokes, workSettled } from '#/test-utils/builders/feed';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { Telemetry } from '#services/telemetry';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { TimeoutError } from '#utils/errors/timeoutError';
import {
  useReceiptDraftStore,
  type ReceiptDraft,
} from '../../store/receiptDraftStore';
import { seedDraft } from '../../__tests__/helpers/receiptFixtures';
import {
  CreateReceiptParseDocument,
  ReceiptParseDocument,
} from '../useServerReceiptParse.generated';
import { useServerReceiptParse } from '../useServerReceiptParse';

jest.mock('#services/errorService');

const PAGES = ['WALMART\nGV WHOLE MILK 007874235186 F  3.48 N\nTOTAL  3.48'];

const seedMilkDraft = (draft: Partial<ReceiptDraft> = {}) =>
  seedDraft({ pages: PAGES, purchasedOn: '2026-09-30', ...draft });

/** The input an ask for a parse sent. */
const inputOf = (variables: Record<string, unknown>) =>
  variables.input as { id: string } & Record<string, unknown>;

let server: EdgeServer;

/** The asks for a parse the server received, oldest first. */
const asks = () => server.requestsFor(CreateReceiptParseDocument);

/** The reads of a parse the server received, oldest first. */
const polls = () => server.requestsFor(ReceiptParseDocument);

const MILK_RECEIPT = {
  merchant: { name: 'WALMART', address: '100 Main St', storeNumber: ' ' },
  purchasedOn: '2026-09-29',
  lines: [
    {
      text: 'GV WHOLE MILK 007874235186 F 3.48 N',
      kind: ReceiptLineKind.Item,
      productName: 'GV WHOLE MILK',
      totalPrice: { amount: '3.48', currencyCode: 'USD' },
    },
    {
      text: 'TOTAL 3.48',
      kind: ReceiptLineKind.Total,
      totalPrice: { amount: '3.48', currencyCode: 'USD' },
    },
  ],
};

/** What the server has read of a parse. */
interface Reading {
  status: ReceiptParseStatus;
  warnings: {
    code: ReceiptParseWarningCode;
    counted: { amount: string; currencyCode: string };
    printed: { amount: string; currencyCode: string };
  }[];
  receipt: typeof MILK_RECEIPT | null;
}

const PENDING: Reading = {
  status: ReceiptParseStatus.Pending,
  warnings: [],
  receipt: null,
};

/**
 * The server takes each ask for a parse as `answer`, the receipt read already
 * or not; an error fails the ask instead, for its first `times` asks.
 */
const created = (
  answer: ReceiptParseStatus | Error,
  {
    receipt = null,
    times,
  }: { receipt?: typeof MILK_RECEIPT | null; times?: number } = {},
) =>
  answer instanceof Error
    ? server.fails(CreateReceiptParseDocument, answer, { times })
    : server.answersFrom(CreateReceiptParseDocument, variables => ({
        createReceiptParse: {
          __typename: 'CreateReceiptParsePayload',
          receiptParse: {
            id: inputOf(variables).id,
            status: answer,
            warnings: [],
            receipt,
          },
        },
      }));

/** The server reads the parse as `reading` to every poll. */
const reads = (reading: () => Reading) =>
  server.answersFrom(ReceiptParseDocument, variables => ({
    receiptParse: { id: String(variables.id), ...reading() },
  }));

/** The server reads the parse as pending once, then as `last`. */
const polledTo = (last: Reading) => {
  let polled = 0;
  return reads(() => (polled++ === 0 ? PENDING : last));
};

function readReceipt({ enabled = true }: { enabled?: boolean } = {}) {
  return renderHookOnDevice(() => useServerReceiptParse({ enabled }), {
    link: server.link,
  });
}

/**
 * Renders the hook for someone signed in, whose feed holds the live channel
 * open over the server's socket.
 */
async function readWhileLive() {
  renderHookOnDevice(() => useServerReceiptParse({ enabled: true }), {
    link: server.link,
    seed: [anAccount()],
    feed: true,
  });
  await listensForPokes(server);
}

/** The server finished the parse `ask` asked for, and says so. */
const parseSettled = (ask: Record<string, unknown>) =>
  workSettled(server, {
    type: SettledWorkType.ReceiptParse,
    id: inputOf(ask).id,
  });

beforeEach(() => {
  // The server's socket carries each message a microtask later.
  jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
  server = new EdgeServer();
  useStore.setState({ isOnline: true, apiReachable: null });
  useReceiptDraftStore.setState({ draft: null });
});

afterEach(() => {
  jest.useRealTimers();
});

// Stops where an answer lands: a drain would run the poll for ever.
const settle = () => act(() => jest.advanceTimersByTimeAsync(0));

const pollOnce = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(3000);
  });

describe('useServerReceiptParse', () => {
  it('asks the server once the scan is saved, and fills the draft from its reading', async () => {
    seedMilkDraft();
    created(ReceiptParseStatus.Pending);
    polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [
        {
          code: ReceiptParseWarningCode.TotalsMismatch,
          counted: { amount: '22.97', currencyCode: 'USD' },
          printed: { amount: '27.94', currencyCode: 'USD' },
        },
      ],
      receipt: MILK_RECEIPT,
    });
    const { result } = readReceipt();

    await settle();
    expect(asks()).toHaveLength(1);
    expect(asks()[0]).toEqual({
      input: expect.objectContaining({ id: expect.any(String), pages: PAGES }),
    });
    expect(result.current.readingStatus).toBe('reading');

    await pollOnce();
    await pollOnce();
    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.parsedBy).toBe('server');
    expect(draft?.parsed?.merchant).toBe('WALMART');
    expect(draft?.parsed?.lines[0]).toMatchObject({
      kind: 'item',
      product: 'GV WHOLE MILK',
      lineTotal: 3.48,
    });
    // The shop as printed, to place or propose a store; a blank number is none.
    expect(draft?.printedStore).toEqual({
      name: 'WALMART',
      address: '100 Main St',
    });
    // The day the phone read before redaction stands.
    expect(draft?.purchasedOn).toBe('2026-09-30');
    expect(draft?.totalsGap).toEqual({ counted: 22.97, printed: 27.94 });
    expect(draft?.serverParse).toBeUndefined();
    expect(result.current.readingStatus).toBe('none');
    expect(Telemetry.histogram).toHaveBeenCalledWith(
      'receipt_parse_wait_ms',
      expect.any(Number),
      { via: 'text', outcome: 'parsed' },
    );
  });

  // The parse's own event answers while the live channel is open (API-15), so
  // a 30-second parse costs one read after it, not twelve polls.
  it('waits for the parse to say it settled while the live channel is open', async () => {
    seedMilkDraft();
    created(ReceiptParseStatus.Pending);
    polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    await readWhileLive();
    await settle();
    expect(asks()).toHaveLength(1);

    await pollOnce();
    await pollOnce();
    expect(polls()).toHaveLength(1);
    expect(useReceiptDraftStore.getState().draft?.parsedBy).not.toBe('server');

    const [ask] = asks();
    if (!ask) throw new Error('the parse was never asked for');
    await parseSettled(ask);
    await pollOnce();

    expect(polls()).toHaveLength(2);
    expect(useReceiptDraftStore.getState().draft?.parsedBy).toBe('server');
  });

  // Joined, the refetch would get the poll's answer, read before the parse
  // settled, and the next check would be the 15 s safety poll.
  it('asks again when the parse settles while a poll is in flight', async () => {
    seedMilkDraft();
    created(ReceiptParseStatus.Pending);
    let settledYet = false;
    reads(() =>
      settledYet
        ? {
            status: ReceiptParseStatus.Parsed,
            warnings: [],
            receipt: MILK_RECEIPT,
          }
        : PENDING,
    ).holds(ReceiptParseDocument, { times: 1 });
    await readWhileLive();
    await settle();
    expect(polls()).toHaveLength(1);

    const [ask] = asks();
    if (!ask) throw new Error('the parse was never asked for');
    settledYet = true;
    await parseSettled(ask);
    await pollOnce();

    expect(polls()).toHaveLength(2);
    expect(useReceiptDraftStore.getState().draft?.parsedBy).toBe('server');
    await server.release(ReceiptParseDocument);
  });

  it("takes the server's day when the phone read none", async () => {
    jest.setSystemTime(new Date(2026, 9, 1, 12));
    seedMilkDraft({ purchasedOn: undefined });
    created(ReceiptParseStatus.Pending);
    polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    readReceipt();

    await pollOnce();
    await pollOnce();

    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.parsedBy).toBe('server');
    expect(draft?.purchasedOn).toBe('2026-09-29');
  });

  it('reads a parse the server has already finished from its answer, with no poll', async () => {
    seedMilkDraft();
    created(ReceiptParseStatus.Parsed, {
      receipt: MILK_RECEIPT,
    });
    polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    const { result } = readReceipt();

    await settle();
    expect(result.current.readingStatus).toBe('none');
    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.parsedBy).toBe('server');
    expect(draft?.parsed?.merchant).toBe('WALMART');
    expect(polls()).toEqual([]);
  });

  it('keeps the text when no receipt worker runs, and asks nothing more', async () => {
    seedMilkDraft();
    created(ReceiptParseStatus.Unavailable);
    polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    const { result } = readReceipt();

    await settle();
    expect(result.current.readingStatus).toBe('unavailable');
    await pollOnce();
    expect(polls()).toEqual([]);
    expect(asks()).toHaveLength(1);
    expect(useReceiptDraftStore.getState().draft?.parsed).toBeUndefined();
  });

  it('tells a reading that found no items apart from one nothing could take', async () => {
    seedMilkDraft();
    created(ReceiptParseStatus.Failed);
    const { result } = readReceipt();

    await settle();
    expect(result.current.readingStatus).toBe('failed');
  });

  /** The API's daily allowance turning the next ask away, naming its wait. */
  const overTheLimit = (retryAfter?: number) =>
    server.fails(
      CreateReceiptParseDocument,
      {
        message: 'Too many receipt parses today',
        extensions: {
          code: TopLevelErrorCode.RateLimitExceeded,
          ...(retryAfter === undefined ? {} : { retryAfter }),
        },
      },
      { times: 1 },
    );

  it('sends a receipt the phone could not read as its photos, not its text', async () => {
    seedMilkDraft({ pages: [], photoKeys: ['receipt-photos/u1/p1.jpg'] });
    created(ReceiptParseStatus.Pending);
    readReceipt();

    await settle();
    expect(asks()).toHaveLength(1);
    expect(asks()[0]).toEqual({
      input: {
        id: expect.any(String),
        photos: ['receipt-photos/u1/p1.jpg'],
        language: expect.any(String),
      },
    });
  });

  it('says the photos were masked only when every one was', async () => {
    seedMilkDraft({
      pages: [],
      photoKeys: ['receipt-photos/u1/p1.jpg'],
      hasMaskedPhotos: true,
    });
    created(ReceiptParseStatus.Pending);
    readReceipt();

    await settle();
    expect(asks()).toHaveLength(1);
    expect(asks()[0]).toEqual({
      input: {
        id: expect.any(String),
        photos: ['receipt-photos/u1/p1.jpg'],
        hasMaskedPhotos: true,
        language: expect.any(String),
      },
    });
  });

  it("fills a photo draft from the server's reading, as for text", async () => {
    seedMilkDraft({ pages: [], photoKeys: ['receipt-photos/u1/p1.jpg'] });
    created(ReceiptParseStatus.Pending);
    polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    readReceipt();

    await settle();
    expect(asks()).toHaveLength(1);
    await pollOnce();
    await pollOnce();

    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.parsedBy).toBe('server');
    expect(draft?.parsed?.merchant).toBe('WALMART');
    expect(draft?.serverParse).toBeUndefined();
  });

  it('never asks again for photos the daily limit turned away: they are gone', async () => {
    seedMilkDraft({ pages: [], photoKeys: ['receipt-photos/u1/p1.jpg'] });
    overTheLimit(3600);
    created(ReceiptParseStatus.Pending);
    const { result, unmount } = readReceipt();
    await settle();
    expect(result.current.readingStatus).toBe('limited');
    unmount();

    await act(() => jest.advanceTimersByTimeAsync(3_600_000));
    const next = readReceipt();
    await pollOnce();

    expect(asks()).toHaveLength(1);
    expect(next.result.current.readingStatus).toBe('limited');
  });

  it('waits out the daily limit, then asks again on a later visit', async () => {
    seedMilkDraft();
    overTheLimit(3600);
    created(ReceiptParseStatus.Pending);
    const { result, unmount } = readReceipt();

    await settle();
    expect(result.current.readingStatus).toBe('limited');
    const asked = useReceiptDraftStore.getState().draft?.serverParse;
    expect(asked).toEqual({
      id: expect.any(String),
      via: 'text',
      state: 'limited',
      retryAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect(result.current.retryAt).toEqual(new Date(Date.now() + 3_600_000));
    unmount();

    // Before the hour is up, a visit asks nothing.
    const second = readReceipt();
    await pollOnce();
    expect(asks()).toHaveLength(1);
    expect(second.result.current.readingStatus).toBe('limited');
    second.unmount();

    await act(() => jest.advanceTimersByTimeAsync(3_600_000));
    const third = readReceipt();
    await settle();
    expect(asks()).toHaveLength(2);
    expect(asks()[1]).toEqual({
      input: expect.objectContaining({ id: asked?.id }),
    });
    expect(third.result.current.readingStatus).toBe('reading');
  });

  describe('a receipt with its text and its photos', () => {
    const PHOTOS = ['receipt-photos/u1/p1.jpg', 'receipt-photos/u1/p2.jpg'];

    // The photos fail as `photoStatus`; the text is accepted and read later.
    const photosThenText = (photoStatus: ReceiptParseStatus) =>
      server.answersFrom(CreateReceiptParseDocument, variables => {
        const input = inputOf(variables);
        return {
          createReceiptParse: {
            __typename: 'CreateReceiptParsePayload',
            receiptParse: {
              id: input.id,
              status:
                'photos' in input ? photoStatus : ReceiptParseStatus.Pending,
              warnings: [],
              receipt: null,
            },
          },
        };
      });

    it('sends the photos first', async () => {
      seedMilkDraft({ photoKeys: PHOTOS });
      created(ReceiptParseStatus.Pending);
      readReceipt();

      await settle();
      expect(asks()).toHaveLength(1);
      expect(asks()[0]).toEqual({
        input: {
          id: expect.any(String),
          photos: PHOTOS,
          language: expect.any(String),
        },
      });
      expect(useReceiptDraftStore.getState().draft?.serverParse).toEqual({
        id: expect.any(String),
        via: 'photos',
        state: 'pending',
      });
    });

    it('sends the text, as a new parse, once the server fails the photos', async () => {
      seedMilkDraft({ photoKeys: PHOTOS });
      photosThenText(ReceiptParseStatus.Failed);
      const { result } = readReceipt();

      await settle();
      expect(asks()).toHaveLength(2);
      const [photos, text] = asks().map(inputOf);
      expect(photos).toEqual(expect.objectContaining({ photos: PHOTOS }));
      expect(text).toEqual(
        expect.objectContaining({ pages: PAGES, id: expect.any(String) }),
      );
      expect(text?.id).not.toBe(photos?.id);
      expect(useReceiptDraftStore.getState().draft?.photoKeys).toBeUndefined();
      expect(result.current.readingStatus).toBe('reading');
    });

    // The API limits photo parses apart from text ones, so a refused photo
    // parse says nothing of the text.
    it('sends the text at once when a limit refuses the photos', async () => {
      seedMilkDraft({ photoKeys: PHOTOS });
      overTheLimit(3600);
      created(ReceiptParseStatus.Pending);
      const { result } = readReceipt();

      await settle();
      expect(asks()).toHaveLength(2);
      const [, input] = asks().map(inputOf);
      expect(input).toEqual(expect.objectContaining({ pages: PAGES }));
      expect(input).not.toHaveProperty('photos');
      expect(useReceiptDraftStore.getState().draft?.photoKeys).toBeUndefined();
      expect(result.current.readingStatus).toBe('reading');
    });

    it('keeps waiting on a slow photo parse, and says it can take a minute', async () => {
      seedMilkDraft({ photoKeys: PHOTOS });
      created(ReceiptParseStatus.Pending);
      reads(() => PENDING);
      const { result } = readReceipt();
      await settle();
      expect(asks()).toHaveLength(1);
      expect(result.current.slowPhotoRead).toBe(false);

      await settle();
      expect(polls()).toHaveLength(1);
      for (let second = 0; second < 45; second += 1) {
        await act(() => jest.advanceTimersByTimeAsync(1000));
      }

      expect(result.current.readingStatus).toBe('reading');
      expect(result.current.slowPhotoRead).toBe(true);
      expect(asks()).toHaveLength(1);
    });
  });

  it('stops polling a parse that never finishes, until the next visit', async () => {
    seedMilkDraft();
    reads(() => PENDING);
    created(ReceiptParseStatus.Pending);
    const { result } = readReceipt();

    await settle();
    expect(polls().length).toBeGreaterThan(0);
    await act(() => jest.advanceTimersByTimeAsync(180_000));
    expect(result.current.readingStatus).toBe('retryLater');
    const before = polls().length;
    await pollOnce();
    await pollOnce();

    expect(polls()).toHaveLength(before);
    expect(useReceiptDraftStore.getState().draft?.serverParse?.state).toBe(
      'pending',
    );
  });

  it('stops at a limit that names no wait, as when no worker runs', async () => {
    seedMilkDraft();
    overTheLimit();
    const { result } = readReceipt();

    await settle();
    expect(result.current.readingStatus).toBe('unavailable');
  });

  it('keeps a parse whose ask never got an answer, to send it again', async () => {
    seedMilkDraft();
    created(new NetworkRequestError('Network request failed'));
    const { result } = readReceipt();

    await settle();
    expect(asks()).toHaveLength(1);
    await pollOnce();

    expect(result.current.readingStatus).toBe('reading');
    expect(useReceiptDraftStore.getState().draft?.serverParse).toEqual({
      id: expect.any(String),
      via: 'text',
      state: 'pending',
    });
  });

  it('asks again after a server fault, and reads the receipt then', async () => {
    seedMilkDraft({ purchasedOn: undefined });
    created(
      new ServerError('Bad Gateway', {
        response: new Response('', { status: 502 }),
        bodyText: '',
      }),
      { times: 1 },
    );
    created(ReceiptParseStatus.Pending);
    polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    const { result } = readReceipt();

    await settle();
    expect(asks()).toHaveLength(1);
    expect(useReceiptDraftStore.getState().draft?.serverParse?.state).toBe(
      'pending',
    );
    expect(result.current.readingStatus).toBe('reading');

    await pollOnce();
    await settle();
    expect(asks()).toHaveLength(2);
    expect(asks()[1]).toEqual({
      input: expect.objectContaining({
        id: useReceiptDraftStore.getState().draft?.serverParse?.id,
      }),
    });
    await pollOnce();
    await pollOnce();
    await settle();
    expect(useReceiptDraftStore.getState().draft?.parsedBy).toBe('server');
  });

  it('stops asking for this visit after three resends, and says so', async () => {
    seedMilkDraft();
    created(new TimeoutError('createReceiptParse', 30_000));
    const { result } = readReceipt();

    await settle();
    expect(asks()).toHaveLength(1);
    // Each resend is timed from the answer before it.
    for (const [wait, count] of [
      [2500, 2],
      [5000, 3],
      [10_000, 4],
    ] as const) {
      expect(result.current.readingStatus).toBe('reading');
      await act(() => jest.advanceTimersByTimeAsync(wait));
      await settle();
      expect(asks()).toHaveLength(count);
    }
    await settle();
    expect(result.current.readingStatus).toBe('retryLater');

    await act(() => jest.advanceTimersByTimeAsync(60_000));
    expect(asks()).toHaveLength(4);
    expect(useReceiptDraftStore.getState().draft?.serverParse?.state).toBe(
      'pending',
    );
  });

  // "Scan another" keeps the screen, so the next receipt must not inherit the
  // last one's spent resends or a wait still pending for it.
  it('gives a receipt scanned after one that gave up its own resends', async () => {
    seedMilkDraft();
    created(new TimeoutError('createReceiptParse', 30_000));
    const { result } = readReceipt();

    await settle();
    expect(asks()).toHaveLength(1);
    for (const [wait, count] of [
      [2500, 2],
      [5000, 3],
      [10_000, 4],
    ] as const) {
      await act(() => jest.advanceTimersByTimeAsync(wait));
      await settle();
      expect(asks()).toHaveLength(count);
    }
    await settle();
    expect(result.current.readingStatus).toBe('retryLater');

    act(() => {
      seedMilkDraft({ scannedAt: '2026-10-01T10:05:00.000Z' });
    });

    await settle();
    expect(asks()).toHaveLength(5);
    expect(result.current.readingStatus).toBe('reading');
    // Its first resend comes after the first wait again.
    await act(() => jest.advanceTimersByTimeAsync(2500));
    await settle();
    expect(asks()).toHaveLength(6);
  });

  it('takes a refusal on pages as final (tooLong), and never sends it again', async () => {
    seedMilkDraft();
    server.answers(CreateReceiptParseDocument, {
      createReceiptParse: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        issues: [{ path: 'pages' }],
      },
    });
    const { result } = readReceipt();

    await settle();
    expect(result.current.readingStatus).toBe('tooLong');
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(asks()).toHaveLength(1);
  });

  it.each([
    ['no connection', { isOnline: false, apiReachable: null }],
    ['the API down on working Wi-Fi', { isOnline: true, apiReachable: false }],
  ])(
    'asks nothing with %s, and says it reads them once back',
    async (_cause, network) => {
      seedMilkDraft();
      useStore.setState(network);
      created(ReceiptParseStatus.Pending);
      const { result } = readReceipt();

      await pollOnce();

      expect(asks()).toEqual([]);
      expect(result.current.readingStatus).toBe('offline');
    },
  );

  it('sends a waiting scan once the API is back, with nothing to tap', async () => {
    seedMilkDraft();
    useStore.setState({ isOnline: true, apiReachable: false });
    created(ReceiptParseStatus.Pending);
    readReceipt();
    await pollOnce();
    expect(asks()).toEqual([]);

    await act(async () => {
      useStore.setState({ apiReachable: true });
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(asks()).toHaveLength(1);
  });

  it('sends a parse already asked for again with its own id', async () => {
    seedMilkDraft({
      serverParse: { id: 'parse-1', via: 'text', state: 'pending' },
    });
    created(ReceiptParseStatus.Pending);
    readReceipt();

    await settle();
    expect(asks()).toHaveLength(1);
    expect(asks()[0]).toEqual({
      input: expect.objectContaining({ id: 'parse-1' }),
    });
  });

  it('waits for the scan to finish, and leaves a receipt the phone read alone', async () => {
    seedMilkDraft();
    created(ReceiptParseStatus.Pending);
    readReceipt({ enabled: false });
    await pollOnce();
    expect(asks()).toEqual([]);

    seedMilkDraft({ parsed: { lines: [] }, parsedBy: 'device' });
    readReceipt();
    await pollOnce();
    expect(asks()).toEqual([]);
  });
});
