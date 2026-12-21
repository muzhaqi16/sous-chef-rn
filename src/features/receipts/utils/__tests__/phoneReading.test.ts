import { readOnPhone } from '../phoneReading';
import { receiptReviewLines, seedChoice } from '../receiptReviewLines';

const TODAY = '2026-10-30';

const itemsOf = (lines: readonly string[]) =>
  readOnPhone([lines.join('\n')], TODAY, 'monthFirst')
    ?.parsed.lines.filter(line => line.kind === 'item')
    .map(({ product, code }) => ({ product, code: code ?? null }));

describe('a barcode text recognition split', () => {
  it('reads whole, its digits out of the name, beside codes that prove its length', () => {
    expect(
      itemsOf([
        'MAPLE ROW MARKET',
        'SOAP BAR 001234567890 F 2.00',
        'DISH RAG 009876543210 3.00',
        'BLUE TOWEL 019283746 50 1 7.00',
        'CANDY o0120o034560 F 1.50',
        'SILVER CARD 0712345 67890 2.50',
        'SUBTOTAL 16.00',
        'TOTAL 16.00',
      ]),
    ).toEqual([
      { product: 'SOAP BAR', code: '001234567890' },
      { product: 'DISH RAG', code: '009876543210' },
      { product: 'BLUE TOWEL', code: '019283746501' },
      { product: 'CANDY', code: '001200034560' },
      { product: 'SILVER CARD', code: '071234567890' },
    ]);
  });

  it('reads a clean line as it always did', () => {
    expect(
      itemsOf([
        'MAPLE ROW MARKET',
        'SOAP BAR 001234567890 F 2.00',
        'DISH RAG 009876543210 3.00',
        'SUBTOTAL 5.00',
        'TOTAL 5.00',
      ]),
    ).toEqual([
      { product: 'SOAP BAR', code: '001234567890' },
      { product: 'DISH RAG', code: '009876543210' },
    ]);
  });

  it('sends no fragment that cannot join a whole code, beside codes that prove the length', () => {
    expect(
      itemsOf([
        'MAPLE ROW MARKET',
        'SOAP BAR 001234567890 F 2.00',
        'DISH RAG 009876543210 3.00',
        'BLUE TOWEL 01928 F 7.00',
        'SUBTOTAL 12.00',
        'TOTAL 12.00',
      ]),
    ).toEqual([
      { product: 'SOAP BAR', code: '001234567890' },
      { product: 'DISH RAG', code: '009876543210' },
      { product: 'BLUE TOWEL', code: null },
    ]);
  });

  it('is no code at all with nothing to prove its length, never a fragment', () => {
    expect(
      itemsOf([
        'MAPLE ROW MARKET',
        'BLUE TOWEL 019283746 50 1 7.00',
        'TOTAL 7.00',
      ]),
    ).toEqual([{ product: 'BLUE TOWEL', code: null }]);
  });
});

describe('a store printed with its ZIP on the street row', () => {
  const reading = () =>
    readOnPhone(
      [
        [
          "TRADER JOE'S #638",
          '6343 Penn Ave 15206',
          'Pittsburgh, PA',
          'BANANA ORG $0.58',
          'TIROPITA $4.49',
          'SUBTOTAL $5.07',
          'TOTAL $5.07',
        ].join('\n'),
      ],
      TODAY,
      'monthFirst',
    );

  it('keeps its whole address for the store', () => {
    expect(reading()?.printedStore?.address).toBe(
      '6343 Penn Ave, Pittsburgh, PA 15206',
    );
  });

  it('reads its dollars as the currency its address places', () => {
    expect(reading()?.parsed.currency).toBe('USD');
  });
});

describe('a pack printed by its count', () => {
  it('is one package of its pieces, at the price of the pack', () => {
    const reading = readOnPhone(
      [
        [
          'MAPLE ROW MARKET',
          'EGGS LG 12CT 6.00',
          '4 ct. Muffins 5.00',
          'WATER *40/.5WATER* 4.00',
          'BREAD 2.00',
          'SUBTOTAL 17.00',
          'TOTAL 17.00',
        ].join('\n'),
      ],
      TODAY,
      'monthFirst',
    );
    const pack = (pieces: number, price: number) =>
      expect.objectContaining({
        quantity: 1,
        unitText: '',
        packageSize: { quantity: pieces, unitId: null, unitText: 'pc' },
        price,
      });

    expect(
      receiptReviewLines(reading?.parsed ?? { lines: [] }).map(seedChoice),
    ).toEqual([
      pack(12, 6),
      pack(4, 5),
      pack(40, 4),
      expect.not.objectContaining({ packageSize: expect.anything() }),
    ]);
  });
});

describe('a receipt that opens its items with the store’s own numbers', () => {
  it('reads each as the line’s code, out of its name', () => {
    expect(
      itemsOf([
        'MAPLE ROW MARKET',
        'E 7812 YELLOW ONION 4.99',
        'E 27003 STRAWBERRIES 6.99',
        'E 51251 BREAD 4.49',
        'SUBTOTAL 16.47',
        'TOTAL 16.47',
      ]),
    ).toEqual([
      { product: 'YELLOW ONION', code: '7812' },
      { product: 'STRAWBERRIES', code: '27003' },
      { product: 'BREAD', code: '51251' },
    ]);
  });
});

describe('a reading a few cents off its printed total', () => {
  it('is not accepted, and says what it counted against the print', () => {
    expect(
      readOnPhone(
        [
          [
            'MAPLE ROW MARKET',
            'BREAD 2.00',
            'MILK 3.00',
            'SUBTOTAL 5.03',
            'TOTAL 5.03',
          ].join('\n'),
        ],
        TODAY,
        'monthFirst',
      ),
    ).toMatchObject({
      accepted: false,
      totalsGap: { counted: 5, printed: 5.03 },
    });
  });
});
