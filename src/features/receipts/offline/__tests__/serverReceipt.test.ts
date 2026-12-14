import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import {
  ErrorCode,
  ReceiptLineKind,
  ReceiptParseStatus,
  ReceiptParseWarningCode,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import type { ReceiptParseReadersFragment } from '#graphql/readers/receiptParseReaders.generated';
import { todayKey } from '#utils/dateUtils';
import { classifyCreateResult, outcomeOf } from '../serverReceipt';
import { fromServerReceipt } from '../../utils/fromServerReceipt';
import { receiptReviewLines, seedChoice } from '../../utils/receiptReviewLines';
import { money } from '#/test-utils/fixtures/money';
import { theReference } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';

// The phone's day: a read purchase day is held to a window around it.
jest.mock('#utils/dateUtils', () => ({
  ...jest.requireActual('#utils/dateUtils'),
  todayKey: jest.fn(),
}));

type ServerReceipt = NonNullable<ReceiptParseReadersFragment['receipt']>;
type ServerLine = ServerReceipt['lines'][number];
/** A line as the review reads it, its units those the device holds. */
type ReadLine = Parameters<typeof fromServerReceipt>[0]['lines'][number];

/** A line as the API returns it: a field it leaves out is null. */
const line = (
  fields: Pick<ServerLine, 'text' | 'kind'> & Partial<ServerLine>,
): ServerLine => ({
  __typename: 'ParsedReceiptLine',
  productName: null,
  name: null,
  articleCode: null,
  quantity: null,
  unitPrice: null,
  totalPrice: null,
  appliesTo: null,
  packages: null,
  ...fields,
});

/** An amount as printed: `unitText` as the receipt has it, `unitId` the unit it names. */
const printed = (
  value: number,
  unitText: string,
  unitId?: string,
): NonNullable<ServerLine['quantity']> => ({
  __typename: 'PrintedQuantity',
  value,
  unitText,
  unit: unitId === undefined ? null : { __typename: 'Unit', id: unitId },
});

/** A line as the review reads it, a field the API left out null. */
const readLine = (
  fields: Pick<ReadLine, 'text' | 'kind'> & Partial<ReadLine>,
): ReadLine => ({
  product: null,
  name: null,
  code: null,
  quantity: null,
  unit: null,
  measureUnit: null,
  unitPrice: null,
  amount: null,
  appliesTo: null,
  packages: null,
  ...fields,
});

const merchant = (name: string | null): ServerReceipt['merchant'] => ({
  __typename: 'ParsedReceiptMerchant',
  name,
  address: null,
  storeNumber: null,
});

describe('fromServerReceipt', () => {
  const receipt = {
    merchant: merchant(' KROGER '),
    lines: [
      readLine({ text: 'KROGER #412', kind: ReceiptLineKind.Other }),
      readLine({
        text: 'KRO WHL MILK 3.29 F',
        kind: ReceiptLineKind.Item,
        product: 'KRO WHL MILK',
        code: '0001111041700',
        amount: money(3.29),
      }),
      readLine({
        text: 'SC KROGER SAVINGS 0.50-',
        kind: ReceiptLineKind.Discount,
        amount: money(-0.5),
        appliesTo: 1,
      }),
      readLine({
        text: 'BANANAS 2.14 lb @ 0.59 /lb 1.26',
        kind: ReceiptLineKind.Item,
        product: 'BANANAS',
        quantity: 2.14,
        unit: 'lb',
        unitPrice: money(0.59),
        amount: money(1.26),
      }),
      readLine({
        text: 'BOTTLE DEPOSIT 0.10',
        kind: ReceiptLineKind.Deposit,
        amount: money(0.1),
      }),
      readLine({
        text: 'SUBTOTAL 4.15',
        kind: ReceiptLineKind.Subtotal,
        amount: money(4.15),
      }),
      readLine({
        text: 'TAX 0.00',
        kind: ReceiptLineKind.Tax,
        amount: money(0),
      }),
      readLine({
        text: 'VISA 4.15',
        kind: ReceiptLineKind.Payment,
        amount: money(4.15),
      }),
    ],
  };

  it('reads as the review reads a receipt the phone structured', () => {
    const parsed = fromServerReceipt(receipt);

    expect(parsed.merchant).toBe('KROGER');
    expect(parsed.lines[2]).toEqual({
      index: 2,
      rawText: 'SC KROGER SAVINGS 0.50-',
      kind: 'discount',
      lineTotal: -0.5,
      appliesToIndex: 1,
    });
    expect(receiptReviewLines(parsed)).toEqual([
      {
        index: 1,
        printed: 'KRO WHL MILK',
        code: '0001111041700',
        price: 2.79,
        discount: 0.5,
      },
      {
        index: 3,
        printed: 'BANANAS',
        quantity: 2.14,
        unit: 'lb',
        price: 1.26,
      },
    ]);
  });

  it('carries the known unit a printed one names to the review line', () => {
    const piece: ReadLine['measureUnit'] = {
      symbol: 'pc',
      localizedSymbolForms: {
        one: 'pz',
        other: 'pz',
      },
    };
    const [named, unnamed] = receiptReviewLines(
      fromServerReceipt({
        merchant: merchant(null),
        lines: [
          readLine({
            text: 'TOMATOES 2 PC',
            kind: ReceiptLineKind.Item,
            unit: 'pc',
            measureUnit: piece,
          }),
          readLine({
            text: 'BASIL 1 BNCH',
            kind: ReceiptLineKind.Item,
            unit: 'bnch',
          }),
        ],
      }),
    );
    expect(named).toMatchObject({ unit: 'pc', measureUnit: piece });
    expect(unnamed).toMatchObject({ unit: 'bnch' });
    expect(unnamed).not.toHaveProperty('measureUnit');
  });

  it('seeds a printed size as packages of it, and a weighed line as its weight', () => {
    const fluidOunce: NonNullable<ReadLine['packages']>['size']['measureUnit'] =
      {
        symbol: 'fl oz',
        localizedSymbolForms: {
          one: 'fl oz',
          other: 'fl oz',
        },
      };
    const [milk, bananas] = receiptReviewLines(
      fromServerReceipt({
        merchant: merchant(null),
        lines: [
          readLine({
            text: 'WHOLE MILK 64 FL OZ 4.29',
            kind: ReceiptLineKind.Item,
            quantity: 64,
            unit: 'fl oz',
            amount: money(4.29),
            packages: {
              count: 1,
              size: {
                quantity: 64,
                unit: 'fl oz',
                measureUnit: fluidOunce,
              },
            },
          }),
          readLine({
            text: 'BANANAS 2.13 LB 1.26',
            kind: ReceiptLineKind.Item,
            quantity: 2.13,
            unit: 'lb',
            amount: money(1.26),
          }),
        ],
      }),
    );
    expect(milk?.packages).toEqual({
      count: 1,
      size: { quantity: 64, unit: 'fl oz', measureUnit: fluidOunce },
    });
    expect(milk && seedChoice(milk)).toMatchObject({
      quantity: 1,
      unitText: '',
      packageSize: { quantity: 64, unitId: null, unitText: 'fl oz' },
    });
    expect(bananas).not.toHaveProperty('packages');
    expect(bananas && seedChoice(bananas)).toMatchObject({
      quantity: 2.13,
      unitText: 'lb',
    });
    expect(bananas && seedChoice(bananas)).not.toHaveProperty('packageSize');
  });

  it('copies the figures the server gives, and reads none from the text', () => {
    const parsed = fromServerReceipt({
      merchant: merchant('Walmart'),
      lines: [
        readLine({
          text: 'BANANAS  000000040110KF  1.02 R',
          kind: ReceiptLineKind.Item,
          product: 'BANANAS',
          code: '000000040110',
          quantity: 2.21,
          unit: 'lb',
          unitPrice: money(0.46),
          amount: money(1.02),
        }),
        // The text prints a code and a price the server did not give.
        readLine({
          text: 'DEVILED EGG 078742213510 F 4.96',
          kind: ReceiptLineKind.Item,
          product: 'DEVILED EGG',
        }),
      ],
    });

    expect(parsed.lines).toEqual([
      {
        index: 0,
        rawText: 'BANANAS  000000040110KF  1.02 R',
        kind: 'item',
        product: 'BANANAS',
        code: '000000040110',
        quantity: 2.21,
        unit: 'lb',
        unitPrice: 0.46,
        lineTotal: 1.02,
      },
      {
        index: 1,
        rawText: 'DEVILED EGG 078742213510 F 4.96',
        kind: 'item',
        product: 'DEVILED EGG',
      },
    ]);
  });

  it('keeps a folded detail line out of the review and never subtracts it', () => {
    const parsed = fromServerReceipt({
      merchant: merchant(null),
      lines: [
        readLine({
          text: 'BANANAS 1.02',
          kind: ReceiptLineKind.Item,
          product: 'BANANAS',
          quantity: 2.21,
          unit: 'lb',
          amount: money(1.02),
        }),
        // As the server folds it: its figures moved onto the item.
        readLine({
          text: '2.21 lb @ 0.46',
          kind: ReceiptLineKind.Other,
          appliesTo: 0,
        }),
      ],
    });

    expect(parsed.lines[1]).toMatchObject({ kind: 'other', appliesToIndex: 0 });
    expect(receiptReviewLines(parsed)).toEqual([
      { index: 0, printed: 'BANANAS', quantity: 2.21, unit: 'lb', price: 1.02 },
    ]);
  });

  it("prices the review's rows to the sum the server counted", () => {
    const parse: ReceiptParseReadersFragment = {
      __typename: 'ReceiptParse',
      id: 'rp-totals',
      status: ReceiptParseStatus.Parsed,
      warnings: [
        {
          __typename: 'ReceiptParseWarning',
          code: ReceiptParseWarningCode.TotalsMismatch,
          counted: {
            __typename: 'CurrencyAmount',
            amount: 4.05,
            currencyCode: 'USD',
          },
          printed: {
            __typename: 'CurrencyAmount',
            amount: 4.55,
            currencyCode: 'USD',
          },
        },
      ],
      receipt: {
        __typename: 'ParsedReceipt',
        purchasedOn: null,
        purchaseTimeOfDay: null,
        merchant: merchant('KROGER'),
        lines: [
          line({
            text: 'KRO WHL MILK 3.29 F',
            kind: ReceiptLineKind.Item,
            productName: 'KRO WHL MILK',
            totalPrice: money(3.29),
          }),
          line({
            text: 'SC KROGER SAVINGS 0.50-',
            kind: ReceiptLineKind.Discount,
            totalPrice: money(-0.5),
            appliesTo: 0,
          }),
          line({
            text: 'BANANAS 1.26',
            kind: ReceiptLineKind.Item,
            productName: 'BANANAS',
            quantity: printed(2.14, 'lb'),
            totalPrice: money(1.26),
          }),
          line({
            text: '2.14 lb @ 0.59 /lb',
            kind: ReceiptLineKind.Other,
            appliesTo: 2,
          }),
          line({
            text: 'SUBTOTAL 4.55',
            kind: ReceiptLineKind.Subtotal,
            totalPrice: money(4.55),
          }),
        ],
      },
    };

    const outcome = outcomeOf(parse);
    const parsed = typeof outcome === 'object' ? outcome.parsed : null;
    const shownCents = receiptReviewLines(parsed ?? { lines: [] }).reduce(
      (sum, row) => sum + Math.round((row.price ?? 0) * 100),
      0,
    );

    expect(outcome).toMatchObject({
      totalsGap: { counted: 4.05, printed: 4.55 },
    });
    expect(shownCents).toBe(405);
  });

  it('leaves out a merchant the server could not name', () => {
    expect(fromServerReceipt({ merchant: merchant(null), lines: [] })).toEqual({
      lines: [],
    });
  });
});

describe("a server line's plain name", () => {
  it('rides to the review line, which matching searches by', () => {
    const [potatoes] = receiptReviewLines(
      fromServerReceipt({
        merchant: merchant("TRADER JOE'S"),
        lines: [
          readLine({
            text: 'A-POTATO RUSSET ORG 3 LB 3.99',
            kind: ReceiptLineKind.Item,
            product: 'A-POTATO RUSSET ORG 3 LB',
            name: 'organic russet potatoes',
            amount: money(3.99),
          }),
        ],
      }),
    );

    expect(potatoes).toMatchObject({
      printed: 'A-POTATO RUSSET ORG 3 LB',
      name: 'organic russet potatoes',
    });
  });

  it('is left out where the reading names none', () => {
    const [milk] = receiptReviewLines(
      fromServerReceipt({
        merchant: merchant('KROGER'),
        lines: [
          readLine({
            text: 'KRO WHL MILK 3.29',
            kind: ReceiptLineKind.Item,
            product: 'KRO WHL MILK',
            amount: money(3.29),
          }),
        ],
      }),
    );

    expect(milk).not.toHaveProperty('name');
  });
});

describe('outcomeOf', () => {
  type Warning = ReceiptParseReadersFragment['warnings'][number];

  const warning = (
    code: ReceiptParseWarningCode,
    figures: Partial<Pick<Warning, 'counted' | 'printed'>> = {},
  ): Warning => ({
    __typename: 'ReceiptParseWarning',
    code,
    counted: null,
    printed: null,
    ...figures,
  });

  const MILK = line({
    text: 'GV WHOLE MILK 3.48 N',
    kind: ReceiptLineKind.Item,
    productName: 'GV WHOLE MILK',
    totalPrice: money(3.48),
  });

  /** A parse the server finished, reading one item unless told otherwise. */
  const parsed = ({
    warnings = [],
    purchasedOn = null,
    purchaseTimeOfDay = null,
    lines = [MILK],
  }: {
    warnings?: Warning[];
    purchasedOn?: string | null;
    purchaseTimeOfDay?: string | null;
    lines?: ServerLine[];
  } = {}): ReceiptParseReadersFragment => ({
    __typename: 'ReceiptParse',
    id: 'rp-1',
    status: ReceiptParseStatus.Parsed,
    warnings,
    receipt: {
      __typename: 'ParsedReceipt',
      purchasedOn,
      purchaseTimeOfDay,
      merchant: merchant('WALMART'),
      lines,
    },
  });

  beforeEach(() => {
    jest.mocked(todayKey).mockReturnValue('2026-10-01');
  });

  it.each([
    { status: ReceiptParseStatus.Pending, outcome: undefined },
    { status: ReceiptParseStatus.Failed, outcome: 'failed' },
    { status: ReceiptParseStatus.Unavailable, outcome: 'unavailable' },
  ])('leaves $outcome for a parse $status', ({ status, outcome }) => {
    expect(outcomeOf({ ...parsed(), status, receipt: null })).toBe(outcome);
  });

  it('calls a receipt with no line to review unreadable', () => {
    expect(
      outcomeOf(
        parsed({
          lines: [
            line({
              text: 'TOTAL 3.48',
              kind: ReceiptLineKind.Total,
              totalPrice: money(3.48),
            }),
          ],
        }),
      ),
    ).toBe('unreadable');
  });

  it('reads a printed unit as the unit the device holds', () => {
    seedDevice(theReference({ units: [{ id: 'unit-pc', symbol: 'pc' }] }));
    const tomatoes = line({
      text: 'TOMATOES 2 PC',
      kind: ReceiptLineKind.Item,
      quantity: printed(2, 'pc', 'unit-pc'),
      totalPrice: money(2.5),
    });

    const outcome = outcomeOf(parsed({ lines: [tomatoes] }));

    expect(outcome).toMatchObject({
      parsed: {
        lines: [{ measureUnit: { id: 'unit-pc', symbol: 'pc' } }],
      },
    });
  });

  it('names the store printed on the receipt', () => {
    expect(outcomeOf(parsed())).toMatchObject({
      printedStore: { name: 'WALMART' },
    });
  });

  it('keeps the currency its amounts are in', () => {
    const peso = line({
      text: 'LECHE ENTERA 32.50',
      kind: ReceiptLineKind.Item,
      productName: 'LECHE ENTERA',
      totalPrice: money(32.5, 'MXN'),
    });
    expect(outcomeOf(parsed({ lines: [peso] }))).toMatchObject({
      parsed: { currency: 'MXN' },
    });
  });

  it('names no currency where no amount states one', () => {
    const unpriced = line({
      text: 'GV WHOLE MILK',
      kind: ReceiptLineKind.Item,
      productName: 'GV WHOLE MILK',
    });
    expect(outcomeOf(parsed({ lines: [unpriced] }))).not.toHaveProperty(
      'parsed.currency',
    );
  });

  it('calls a receipt the server could barely read unreadable, never an empty review', () => {
    expect(
      outcomeOf(
        parsed({ warnings: [warning(ReceiptParseWarningCode.LowText)] }),
      ),
    ).toBe('unreadable');
  });

  // An API from before its discount rule sends no figures; its check misfired.
  it('drops a mismatch the server gives no figures for', () => {
    const outcome = outcomeOf(
      parsed({ warnings: [warning(ReceiptParseWarningCode.TotalsMismatch)] }),
    );

    expect(outcome).toMatchObject({ parsed: expect.anything() });
    expect(outcome).not.toHaveProperty('totalsGap');
  });

  it.each([
    ['drops a day the server read in the future', '2026-12-29'],
    // OCR noise at a receipt's top (`86/9/18`) read as a day years back.
    ['drops a day the server read years back', '2018-09-06'],
  ])('%s', (_name, purchasedOn) => {
    const outcome = outcomeOf(parsed({ purchasedOn }));

    expect(outcome).toMatchObject({ parsed: expect.anything() });
    expect(outcome).not.toHaveProperty('purchasedOn');
  });

  it('keeps the time printed with the day', () => {
    expect(
      outcomeOf(
        parsed({ purchasedOn: '2026-09-30', purchaseTimeOfDay: '18:42' }),
      ),
    ).toMatchObject({ purchasedOn: '2026-09-30', purchaseTime: '18:42' });
  });

  it.each([
    ['without a day it can date', { purchaseTimeOfDay: '18:42' }],
    [
      'with a day it drops',
      { purchasedOn: '2026-12-29', purchaseTimeOfDay: '18:42' },
    ],
    [
      'that is no time',
      { purchasedOn: '2026-09-30', purchaseTimeOfDay: '25:61' },
    ],
  ])('drops a time %s', (_name, read) => {
    expect(outcomeOf(parsed(read))).not.toHaveProperty('purchaseTime');
  });
});

describe('classifyCreateResult', () => {
  const refusedWith = (
    code: string,
    extensions: Record<string, unknown> = {},
  ) =>
    new CombinedGraphQLErrors({
      errors: [{ message: 'refused', extensions: { code, ...extensions } }],
    });
  // The gate's 429 as the API sends it: the envelope, with its own wait.
  const gateRefusal = () =>
    new ServerError('HTTP', {
      response: new Response('', {
        status: 429,
        headers: { 'retry-after': '30' },
      }),
      bodyText: JSON.stringify({
        errors: [
          {
            message: 'Too many requests',
            extensions: {
              code: TopLevelErrorCode.RateLimitExceeded,
              retryAfter: 30,
              limiter: 'ip',
            },
          },
        ],
      }),
    });
  const httpStatus = (status: number) =>
    new ServerError('HTTP', {
      response: new Response('', { status }),
      bodyText: '',
    });
  const ask = (error: unknown, refusedField: string | null = null) =>
    classifyCreateResult(
      { accepted: false, parse: null, refusedField, error },
      Date.parse('2026-10-06T12:00:00Z'),
    ).kind;

  const accepted = (status: ReceiptParseStatus) =>
    classifyCreateResult({
      accepted: true,
      parse: {
        __typename: 'ReceiptParse',
        id: 'rp-1',
        status,
        warnings: [],
        receipt: null,
      },
      refusedField: null,
      error: undefined,
    });

  it('polls an accepted parse that is still running', () => {
    expect(accepted(ReceiptParseStatus.Pending)).toEqual({ kind: 'poll' });
  });

  it('settles an accepted parse the server already finished', () => {
    expect(accepted(ReceiptParseStatus.Failed)).toEqual({
      kind: 'settle',
      outcome: 'failed',
    });
  });

  it.each([
    ['the pages as too long', 'pages', 'tooLong'],
    ['any other field as unavailable', 'locale', 'unavailable'],
  ])('settles a refusal on %s', (_name, refusedField, outcome) => {
    expect(
      classifyCreateResult({
        accepted: false,
        parse: null,
        refusedField,
        error: undefined,
      }),
    ).toEqual({ kind: 'settle', outcome });
  });

  it.each([
    ['a refusal in the payload', undefined],
    [
      'a request the API refuses as invalid',
      refusedWith(ErrorCode.ValidationFailed),
    ],
    ['a forbidden request', httpStatus(403)],
  ])('settles %s as the verdict it is', (_, error) => {
    expect(ask(error)).toBe('settle');
  });

  it.each([
    ['a server fault', httpStatus(502)],
    ['an internal error', refusedWith(TopLevelErrorCode.InternalServerError)],
    ['a traffic limit on the connection', gateRefusal()],
    [
      "the operation's own traffic budget",
      refusedWith(TopLevelErrorCode.OperationRateLimited, { retryAfter: 40 }),
    ],
    // The API answers a timeout 503 SERVICE_UNAVAILABLE, as any server fault.
    ['a request timeout', httpStatus(503)],
    ['a session mid-refresh', httpStatus(401)],
    ['a request that never left', new Error('Network request failed')],
  ])('resends after %s', (_, error) => {
    expect(ask(error)).toBe('resend');
  });

  it('settles the daily allowance with the time it is back', () => {
    expect(
      classifyCreateResult(
        {
          accepted: false,
          parse: null,
          refusedField: null,
          error: refusedWith(TopLevelErrorCode.RateLimitExceeded, {
            retryAfter: 3600,
          }),
        },
        Date.parse('2026-10-06T12:00:00Z'),
      ),
    ).toEqual({
      kind: 'settle',
      outcome: { retryAt: '2026-10-06T13:00:00.000Z' },
    });
  });

  it('waits for the next visit when the app must be updated', () => {
    expect(ask(refusedWith(TopLevelErrorCode.ClientUpgradeRequired))).toBe(
      'later',
    );
  });
});
