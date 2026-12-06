'use no memo';

import { act } from '@testing-library/react-native';
import { GraphQLError } from 'graphql';
import { ServerError } from '@apollo/client/errors';
import {
  ErrorCode,
  ReceiptLineKind,
  ReceiptParseStatus,
  ReceiptParseWarningCode,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import {
  inputOf,
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
  type MockFor,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { useStore } from '#store';
import { Telemetry } from '#services/telemetry';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { TimeoutError } from '#utils/errors/timeoutError';
import {
  useReceiptDraftStore,
  type ReceiptDraft,
} from '../../store/receiptDraftStore';
import { seedDraft } from '../../__tests__/helpers/receiptFixtures';
import { announceWorkSettled } from '#services/subscriptions/settledWork';
import { useIsLiveChannelOpen } from '#hooks/subscriptions/useIsLiveChannelOpen';

// Closed unless a case opens it: then the poll is the 2.5 s one.
jest.mock('#hooks/subscriptions/useIsLiveChannelOpen', () => ({
  useIsLiveChannelOpen: jest.fn(() => false),
}));
import {
  CreateReceiptParseDocument,
  ReceiptParseDocument,
} from '../useServerReceiptParse.generated';
import { useServerReceiptParse } from '../useServerReceiptParse';
import { money } from '#/test-utils/fixtures/money';

jest.mock('#services/errorService');

const PAGES = ['WALMART\nGV WHOLE MILK 007874235186 F  3.48 N\nTOTAL  3.48'];

const seedMilkDraft = (draft: Partial<ReceiptDraft> = {}) =>
  seedDraft({ pages: PAGES, purchasedOn: '2026-09-30', ...draft });

const created = (
  answer: ReceiptParseStatus | Error,
  {
    receipt = null,
    maxUsageCount,
  }: { receipt?: typeof MILK_RECEIPT | null; maxUsageCount?: number } = {},
) =>
  recordMock(
    CreateReceiptParseDocument,
    answer instanceof Error
      ? { error: answer, maxUsageCount }
      : {
          maxUsageCount,
          dataFor: (vars): MockDataFor<typeof CreateReceiptParseDocument> => ({
            createReceiptParse: {
              __typename: 'CreateReceiptParsePayload',
              receiptParse: {
                id: String(inputOf(vars).id),
                status: answer,
                warnings: [],
                receipt,
              },
            },
          }),
        },
  );

const MILK_RECEIPT = {
  merchant: { name: 'WALMART', address: '100 Main St', storeNumber: ' ' },
  purchasedOn: '2026-09-29',
  lines: [
    {
      text: 'GV WHOLE MILK 007874235186 F 3.48 N',
      kind: ReceiptLineKind.Item,
      product: 'GV WHOLE MILK',
      amount: money(3.48),
    },
    { text: 'TOTAL 3.48', kind: ReceiptLineKind.Total, amount: money(3.48) },
  ],
};

// The server answers PENDING once, then its reading. One mock per answer: the
// harness completes a mock once per variables, so a single one cannot change.
const polledTo = (
  last: Omit<
    NonNullable<MockDataFor<typeof ReceiptParseDocument>['receiptParse']>,
    'id'
  >,
) => {
  const pending = recordMock(ReceiptParseDocument, {
    maxUsageCount: 1,
    dataFor: vars => ({
      receiptParse: {
        id: String(vars.id),
        status: ReceiptParseStatus.Pending,
        warnings: [],
        receipt: null,
      },
    }),
  });
  const done = recordMock(ReceiptParseDocument, {
    dataFor: vars => ({ receiptParse: { id: String(vars.id), ...last } }),
  });
  return {
    mocks: [pending.mock, done.mock],
    fired: () => [...pending.fired, ...done.fired],
  };
};

function render(
  operationMocks: MockedResponse[],
  { enabled = true }: { enabled?: boolean } = {},
) {
  return renderHookWithApollo(() => useServerReceiptParse({ enabled }), {
    operationMocks: operationMocks.map(mock => ({ ...mock, delay: 0 })),
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(useIsLiveChannelOpen).mockReturnValue(false);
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
    const create = created(ReceiptParseStatus.Pending);
    const poll = polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [
        {
          code: ReceiptParseWarningCode.TotalsMismatch,
          counted: 22.97,
          printed: 27.94,
        },
      ],
      receipt: MILK_RECEIPT,
    });
    const { result } = render([create.mock, ...poll.mocks]);

    await settle();
    expect(create.fired).toHaveLength(1);
    expect(create.fired[0]).toEqual({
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
    jest.mocked(useIsLiveChannelOpen).mockReturnValue(true);
    seedMilkDraft();
    const create = created(ReceiptParseStatus.Pending);
    const poll = polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    render([create.mock, ...poll.mocks]);
    await settle();
    expect(create.fired).toHaveLength(1);

    await pollOnce();
    await pollOnce();
    expect(poll.fired()).toHaveLength(1);
    expect(useReceiptDraftStore.getState().draft?.parsedBy).not.toBe('server');

    const [ask] = create.fired;
    if (!ask) throw new Error('the parse was never asked for');
    act(() => {
      announceWorkSettled({
        kind: 'receiptParse',
        id: String(inputOf(ask).id),
      });
    });
    await pollOnce();

    expect(poll.fired()).toHaveLength(2);
    expect(useReceiptDraftStore.getState().draft?.parsedBy).toBe('server');
  });

  // Joined, the refetch would get the poll's answer, read before the parse
  // settled, and the next check would be the 15 s safety poll.
  it('asks again when the parse settles while a poll is in flight', async () => {
    jest.mocked(useIsLiveChannelOpen).mockReturnValue(true);
    seedMilkDraft();
    const create = created(ReceiptParseStatus.Pending);
    const inFlight = recordMock(ReceiptParseDocument, {
      held: true,
      maxUsageCount: 1,
      dataFor: vars => ({
        receiptParse: {
          id: String(vars.id),
          status: ReceiptParseStatus.Pending,
          warnings: [],
          receipt: null,
        },
      }),
    });
    const settled = recordMock(ReceiptParseDocument, {
      dataFor: vars => ({
        receiptParse: {
          id: String(vars.id),
          status: ReceiptParseStatus.Parsed,
          warnings: [],
          receipt: MILK_RECEIPT,
        },
      }),
    });
    render([create.mock, inFlight.mock, settled.mock]);
    await settle();
    expect(inFlight.fired).toHaveLength(1);

    const [ask] = create.fired;
    if (!ask) throw new Error('the parse was never asked for');
    act(() => {
      announceWorkSettled({
        kind: 'receiptParse',
        id: String(inputOf(ask).id),
      });
    });
    await pollOnce();

    expect(settled.fired).toHaveLength(1);
    expect(useReceiptDraftStore.getState().draft?.parsedBy).toBe('server');
    inFlight.release();
  });

  it("takes the server's day when the phone read none", async () => {
    jest.setSystemTime(new Date(2026, 9, 1, 12));
    seedMilkDraft({ purchasedOn: undefined });
    const poll = polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    render([created(ReceiptParseStatus.Pending).mock, ...poll.mocks]);

    await pollOnce();
    await pollOnce();

    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.parsedBy).toBe('server');
    expect(draft?.purchasedOn).toBe('2026-09-29');
  });

  it('reads a parse the server has already finished from its answer, with no poll', async () => {
    seedMilkDraft();
    const create = created(ReceiptParseStatus.Parsed, {
      receipt: MILK_RECEIPT,
    });
    const poll = polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    const { result } = render([create.mock, ...poll.mocks]);

    await settle();
    expect(result.current.readingStatus).toBe('none');
    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.parsedBy).toBe('server');
    expect(draft?.parsed?.merchant).toBe('WALMART');
    expect(poll.fired()).toEqual([]);
  });

  it('keeps the text when no receipt worker runs, and asks nothing more', async () => {
    seedMilkDraft();
    const create = created(ReceiptParseStatus.Unavailable);
    const poll = polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    const { result } = render([create.mock, ...poll.mocks]);

    await settle();
    expect(result.current.readingStatus).toBe('unavailable');
    await pollOnce();
    expect(poll.fired()).toEqual([]);
    expect(create.fired).toHaveLength(1);
    expect(useReceiptDraftStore.getState().draft?.parsed).toBeUndefined();
  });

  it('tells a reading that found no items apart from one nothing could take', async () => {
    seedMilkDraft();
    const { result } = render([created(ReceiptParseStatus.Failed).mock]);

    await settle();
    expect(result.current.readingStatus).toBe('failed');
  });

  const overTheLimit = (
    retryAfter?: number,
  ): MockFor<typeof CreateReceiptParseDocument> => ({
    request: { query: CreateReceiptParseDocument, variables: () => true },
    result: {
      errors: [
        new GraphQLError('Too many receipt parses today', {
          extensions: {
            code: TopLevelErrorCode.RateLimitExceeded,
            ...(retryAfter === undefined ? {} : { retryAfter }),
          },
        }),
      ],
    },
  });

  it('sends a receipt the phone could not read as its photos, not its text', async () => {
    seedMilkDraft({ pages: [], photoKeys: ['receipt-photos/u1/p1.jpg'] });
    const create = created(ReceiptParseStatus.Pending);
    render([create.mock]);

    await settle();
    expect(create.fired).toHaveLength(1);
    expect(create.fired[0]).toEqual({
      input: {
        id: expect.any(String),
        photos: ['receipt-photos/u1/p1.jpg'],
        locale: expect.any(String),
      },
    });
  });

  it('says the photos were masked only when every one was', async () => {
    seedMilkDraft({
      pages: [],
      photoKeys: ['receipt-photos/u1/p1.jpg'],
      photosMasked: true,
    });
    const create = created(ReceiptParseStatus.Pending);
    render([create.mock]);

    await settle();
    expect(create.fired).toHaveLength(1);
    expect(create.fired[0]).toEqual({
      input: {
        id: expect.any(String),
        photos: ['receipt-photos/u1/p1.jpg'],
        photosMasked: true,
        locale: expect.any(String),
      },
    });
  });

  it("fills a photo draft from the server's reading, as for text", async () => {
    seedMilkDraft({ pages: [], photoKeys: ['receipt-photos/u1/p1.jpg'] });
    const create = created(ReceiptParseStatus.Pending);
    const poll = polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    render([create.mock, ...poll.mocks]);

    await settle();
    expect(create.fired).toHaveLength(1);
    await pollOnce();
    await pollOnce();

    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.parsedBy).toBe('server');
    expect(draft?.parsed?.merchant).toBe('WALMART');
    expect(draft?.serverParse).toBeUndefined();
  });

  it('never asks again for photos the daily limit turned away: they are gone', async () => {
    seedMilkDraft({ pages: [], photoKeys: ['receipt-photos/u1/p1.jpg'] });
    const { result, unmount } = render([overTheLimit(3600)]);
    await settle();
    expect(result.current.readingStatus).toBe('limited');
    unmount();

    await act(() => jest.advanceTimersByTimeAsync(3_600_000));
    const later = created(ReceiptParseStatus.Pending);
    const next = render([later.mock]);
    await pollOnce();

    expect(later.fired).toEqual([]);
    expect(next.result.current.readingStatus).toBe('limited');
  });

  it('waits out the daily limit, then asks again on a later visit', async () => {
    seedMilkDraft();
    const { result, unmount } = render([overTheLimit(3600)]);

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
    const early = created(ReceiptParseStatus.Pending);
    const second = render([early.mock]);
    await pollOnce();
    expect(early.fired).toEqual([]);
    expect(second.result.current.readingStatus).toBe('limited');
    second.unmount();

    await act(() => jest.advanceTimersByTimeAsync(3_600_000));
    const later = created(ReceiptParseStatus.Pending);
    const third = render([later.mock]);
    await settle();
    expect(later.fired).toHaveLength(1);
    expect(later.fired[0]).toEqual({
      input: expect.objectContaining({ id: asked?.id }),
    });
    expect(third.result.current.readingStatus).toBe('reading');
  });

  describe('a receipt with its text and its photos', () => {
    const PHOTOS = ['receipt-photos/u1/p1.jpg', 'receipt-photos/u1/p2.jpg'];

    // The photos fail as `photoStatus`; the text is accepted and read later.
    const photosThenText = (photoStatus: ReceiptParseStatus) =>
      recordMock(CreateReceiptParseDocument, {
        dataFor: (vars): MockDataFor<typeof CreateReceiptParseDocument> => {
          const input = inputOf(vars);
          return {
            createReceiptParse: {
              __typename: 'CreateReceiptParsePayload',
              receiptParse: {
                id: String(input.id),
                status:
                  'photos' in input ? photoStatus : ReceiptParseStatus.Pending,
                warnings: [],
                receipt: null,
              },
            },
          };
        },
      });

    it('sends the photos first', async () => {
      seedMilkDraft({ photoKeys: PHOTOS });
      const create = created(ReceiptParseStatus.Pending);
      render([create.mock]);

      await settle();
      expect(create.fired).toHaveLength(1);
      expect(create.fired[0]).toEqual({
        input: {
          id: expect.any(String),
          photos: PHOTOS,
          locale: expect.any(String),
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
      const create = photosThenText(ReceiptParseStatus.Failed);
      const { result } = render([create.mock]);

      await settle();
      expect(create.fired).toHaveLength(2);
      const [photos, text] = create.fired.map(inputOf);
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
      const text = created(ReceiptParseStatus.Pending);
      const { result } = render([overTheLimit(3600), text.mock]);

      await settle();
      expect(text.fired).toHaveLength(1);
      const [input] = text.fired.map(inputOf);
      expect(input).toEqual(expect.objectContaining({ pages: PAGES }));
      expect(input).not.toHaveProperty('photos');
      expect(useReceiptDraftStore.getState().draft?.photoKeys).toBeUndefined();
      expect(result.current.readingStatus).toBe('reading');
    });

    it('keeps waiting on a slow photo parse, and says it can take a minute', async () => {
      seedMilkDraft({ photoKeys: PHOTOS });
      const create = created(ReceiptParseStatus.Pending);
      const stillReading = recordMock(ReceiptParseDocument, {
        dataFor: vars => ({
          receiptParse: {
            id: String(vars.id),
            status: ReceiptParseStatus.Pending,
            warnings: [],
            receipt: null,
          },
        }),
      });
      const { result } = render([create.mock, stillReading.mock]);
      await settle();
      expect(create.fired).toHaveLength(1);
      expect(result.current.slowPhotoRead).toBe(false);

      await settle();
      expect(stillReading.fired).toHaveLength(1);
      for (let second = 0; second < 45; second += 1) {
        await act(() => jest.advanceTimersByTimeAsync(1000));
      }

      expect(result.current.readingStatus).toBe('reading');
      expect(result.current.slowPhotoRead).toBe(true);
      expect(create.fired).toHaveLength(1);
    });
  });

  it('stops polling a parse that never finishes, until the next visit', async () => {
    seedMilkDraft();
    const stuck = recordMock(ReceiptParseDocument, {
      dataFor: vars => ({
        receiptParse: {
          id: String(vars.id),
          status: ReceiptParseStatus.Pending,
          warnings: [],
          receipt: null,
        },
      }),
    });
    const { result } = render([
      created(ReceiptParseStatus.Pending).mock,
      stuck.mock,
    ]);

    await settle();
    expect(stuck.fired.length).toBeGreaterThan(0);
    await act(() => jest.advanceTimersByTimeAsync(180_000));
    expect(result.current.readingStatus).toBe('retryLater');
    const polls = stuck.fired.length;
    await pollOnce();
    await pollOnce();

    expect(stuck.fired).toHaveLength(polls);
    expect(useReceiptDraftStore.getState().draft?.serverParse?.state).toBe(
      'pending',
    );
  });

  it('stops at a limit that names no wait, as when no worker runs', async () => {
    seedMilkDraft();
    const { result } = render([overTheLimit()]);

    await settle();
    expect(result.current.readingStatus).toBe('unavailable');
  });

  it('keeps a parse whose ask never got an answer, to send it again', async () => {
    seedMilkDraft();
    const dropped = created(new NetworkRequestError('Network request failed'));
    const { result } = render([dropped.mock]);

    await settle();
    expect(dropped.fired).toHaveLength(1);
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
    const fault = created(
      new ServerError('Bad Gateway', {
        response: new Response('', { status: 502 }),
        bodyText: '',
      }),
      { maxUsageCount: 1 },
    );
    const create = created(ReceiptParseStatus.Pending);
    const poll = polledTo({
      status: ReceiptParseStatus.Parsed,
      warnings: [],
      receipt: MILK_RECEIPT,
    });
    const { result } = render([fault.mock, create.mock, ...poll.mocks]);

    await settle();
    expect(fault.fired).toHaveLength(1);
    expect(useReceiptDraftStore.getState().draft?.serverParse?.state).toBe(
      'pending',
    );
    expect(result.current.readingStatus).toBe('reading');

    await pollOnce();
    await settle();
    expect(create.fired).toHaveLength(1);
    expect(create.fired[0]).toEqual({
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
    const timedOut = created(new TimeoutError('createReceiptParse', 30_000));
    const { result } = render([timedOut.mock]);

    await settle();
    expect(timedOut.fired).toHaveLength(1);
    // Each resend is timed from the answer before it.
    for (const [wait, count] of [
      [2500, 2],
      [5000, 3],
      [10_000, 4],
    ] as const) {
      expect(result.current.readingStatus).toBe('reading');
      await act(() => jest.advanceTimersByTimeAsync(wait));
      await settle();
      expect(timedOut.fired).toHaveLength(count);
    }
    await settle();
    expect(result.current.readingStatus).toBe('retryLater');

    await act(() => jest.advanceTimersByTimeAsync(60_000));
    expect(timedOut.fired).toHaveLength(4);
    expect(useReceiptDraftStore.getState().draft?.serverParse?.state).toBe(
      'pending',
    );
  });

  // "Scan another" keeps the screen, so the next receipt must not inherit the
  // last one's spent resends or a wait still pending for it.
  it('gives a receipt scanned after one that gave up its own resends', async () => {
    seedMilkDraft();
    const timedOut = created(new TimeoutError('createReceiptParse', 30_000));
    const { result } = render([timedOut.mock]);

    await settle();
    expect(timedOut.fired).toHaveLength(1);
    for (const [wait, count] of [
      [2500, 2],
      [5000, 3],
      [10_000, 4],
    ] as const) {
      await act(() => jest.advanceTimersByTimeAsync(wait));
      await settle();
      expect(timedOut.fired).toHaveLength(count);
    }
    await settle();
    expect(result.current.readingStatus).toBe('retryLater');

    act(() => {
      seedMilkDraft({ scannedAt: '2026-10-01T10:05:00.000Z' });
    });

    await settle();
    expect(timedOut.fired).toHaveLength(5);
    expect(result.current.readingStatus).toBe('reading');
    // Its first resend comes after the first wait again.
    await act(() => jest.advanceTimersByTimeAsync(2500));
    await settle();
    expect(timedOut.fired).toHaveLength(6);
  });

  it('takes a refusal on pages as final (tooLong), and never sends it again', async () => {
    seedMilkDraft();
    const refused = recordMock(CreateReceiptParseDocument, {
      data: {
        createReceiptParse: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          issues: [{ path: 'pages' }],
        },
      },
    });
    const { result } = render([refused.mock]);

    await settle();
    expect(result.current.readingStatus).toBe('tooLong');
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(refused.fired).toHaveLength(1);
  });

  it.each([
    ['no connection', { isOnline: false, apiReachable: null }],
    ['the API down on working Wi-Fi', { isOnline: true, apiReachable: false }],
  ])(
    'asks nothing with %s, and says it reads them once back',
    async (_cause, network) => {
      seedMilkDraft();
      useStore.setState(network);
      const create = created(ReceiptParseStatus.Pending);
      const { result } = render([create.mock]);

      await pollOnce();

      expect(create.fired).toEqual([]);
      expect(result.current.readingStatus).toBe('offline');
    },
  );

  it('sends a waiting scan once the API is back, with nothing to tap', async () => {
    seedMilkDraft();
    useStore.setState({ isOnline: true, apiReachable: false });
    const create = created(ReceiptParseStatus.Pending);
    render([create.mock]);
    await pollOnce();
    expect(create.fired).toEqual([]);

    await act(async () => {
      useStore.setState({ apiReachable: true });
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(create.fired).toHaveLength(1);
  });

  it('sends a parse already asked for again with its own id', async () => {
    seedMilkDraft({
      serverParse: { id: 'parse-1', via: 'text', state: 'pending' },
    });
    const create = created(ReceiptParseStatus.Pending);
    render([create.mock]);

    await settle();
    expect(create.fired).toHaveLength(1);
    expect(create.fired[0]).toEqual({
      input: expect.objectContaining({ id: 'parse-1' }),
    });
  });

  it('waits for the scan to finish, and leaves a receipt the phone read alone', async () => {
    seedMilkDraft();
    const create = created(ReceiptParseStatus.Pending);
    render([create.mock], { enabled: false });
    await pollOnce();
    expect(create.fired).toEqual([]);

    seedMilkDraft({ parsed: { lines: [] }, parsedBy: 'device' });
    render([create.mock]);
    await pollOnce();
    expect(create.fired).toEqual([]);
  });
});
