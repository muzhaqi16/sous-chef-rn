import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import {
  ErrorCode,
  FeatureFlagName,
  ReceiptParseStatus,
} from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { kitTestIDs } from '#components/testIDs';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aReceipt } from '#/test-utils/builders/receipt';
import type { ReceiptDraft } from '../../store/receiptDraftStore';
import { lineChoice } from '../../__tests__/helpers/receiptFixtures';
import {
  CreateReceiptParseDocument,
  ReceiptParseDocument,
} from '../../hooks/useServerReceiptParse.generated';
import { receiptsTestIDs } from '../../testIDs';
import { ReceiptScanScreen } from '../ReceiptScanScreen';
import { ReceiptFlowExitsProvider } from '#features/receipts/screens/ReceiptFlowExitsContext';

const t = translateIn('receipts');

const ME = 'user-1';
const SCANNED_AT = '2026-10-07T10:00:00.000Z';

/** The server reads receipts for this user, and is still reading this one. */
const readingServer = () =>
  new EdgeServer()
    .answers(MyFeatureFlagsDocument, {
      me: {
        id: ME,
        featureFlags: [
          { flag: FeatureFlagName.ReceiptParsing, isEnabled: true },
        ],
      },
    })
    .answersFrom(CreateReceiptParseDocument, variables => ({
      createReceiptParse: {
        __typename: 'CreateReceiptParsePayload',
        receiptParse: {
          id: String((variables.input as { id: string }).id),
          status: ReceiptParseStatus.Pending,
          receipt: null,
        },
      },
    }))
    .answersFrom(ReceiptParseDocument, variables => ({
      receiptParse: {
        id: String(variables.id),
        status: ReceiptParseStatus.Pending,
        receipt: null,
      },
    }));

/**
 * The scan screen over a saved receipt, as the person comes back to it, once
 * the server's flags for them have rendered.
 */
const renderScan = async (
  draft: Partial<ReceiptDraft> | null,
  {
    server = readingServer(),
    serverParsing = true,
  }: { server?: EdgeServer; serverParsing?: boolean } = {},
) => {
  renderOnDevice(<ReceiptScanScreen />, {
    seed: [
      anAccount({ id: ME }),
      ...(draft
        ? [aReceipt({ pages: ['MILK 3.48'], scannedAt: SCANNED_AT, ...draft })]
        : []),
    ],
    link: server.link,
    ...(serverParsing ? {} : { buildFlags: { receiptParsing: false } }),
  });
  await server.answered(MyFeatureFlagsDocument);
};

const READ_LINES = {
  lines: [
    {
      index: 0,
      rawText: 'MILK 3.48',
      kind: 'item' as const,
      product: 'MILK',
      lineTotal: 3.48,
    },
  ],
};

// What the saved screen says left the phone, by the draft and whether the
// server reads receipts, and what it shows beside it.
const SAVED: [string, Partial<ReceiptDraft>, boolean, string, string[]][] = [
  [
    'says a photo went as it was',
    { photoKeys: ['k1'] },
    true,
    "Your device couldn't read this receipt on its own, so its photo was sent to be read as it is. The photo is deleted once read.",
    [],
  ],
  [
    'says a masked photo went with the personal details covered',
    { photoKeys: ['k1'], hasMaskedPhotos: true },
    true,
    "Your device couldn't read this receipt on its own, so its photo was sent to be read, with card numbers, member numbers and names covered. The photo is deleted once read.",
    [],
  ],
  [
    'says the text of a receipt the phone could not read is sent to be read',
    {},
    true,
    "Your device couldn't read this receipt on its own, so its text is sent to be read, without card and loyalty numbers.",
    ['Picking out the items…'],
  ],
  [
    'says only the text is kept where the server reads no receipts',
    {},
    false,
    "Only the receipt's text is kept, with card and loyalty numbers removed.",
    [],
  ],
  [
    'says a receipt read on the phone sent nothing',
    { parsedBy: 'device', parsed: READ_LINES },
    true,
    "Read on your device, so nothing was sent. Card and loyalty numbers are removed from what's kept.",
    ['Review 1 item'],
  ],
];
const BODIES = SAVED.map(row => row[3]);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ReceiptScanScreen', () => {
  it.each([
    ['a code', ErrorCode.ValidationFailed],
    ['no code this build knows', null],
  ])(
    'names the lines the API refused with %s, to fix in the review and add again',
    async (_case, code) => {
      await renderScan({
        parsed: {
          lines: [
            { index: 0, rawText: 'MILK 3.48', kind: 'item', product: 'MILK' },
            {
              index: 1,
              rawText: 'CUBANELLE 1.20',
              kind: 'item',
              product: 'CUBANELLE',
            },
          ],
        },
        choices: {
          1: lineChoice({ itemId: null, itemName: 'Cubanelle pepper' }),
        },
        added: [0],
        failed: { 1: code },
      });

      expect(screen.getByText("1 line wasn't added")).toBeTruthy();
      expect(
        screen.getByText(/^Cubanelle pepper\. Open the review/),
      ).toBeTruthy();
      expect(screen.getByTestId(receiptsTestIDs.savedReview)).toBeTruthy();
      expect(screen.queryByTestId(receiptsTestIDs.savedQueued)).toBeNull();
    },
  );

  it('offers only the lines left, once some went in', async () => {
    await renderScan({
      parsed: {
        lines: [
          { index: 0, rawText: 'MILK 3.48', kind: 'item', product: 'MILK' },
          { index: 1, rawText: 'EYES 4.48', kind: 'item', product: 'EYES' },
        ],
      },
      added: [0],
    });

    expect(screen.getByText('Review 1 item')).toBeTruthy();
  });

  it('says a check-in waiting for a connection lands once the phone is back online', async () => {
    await renderScan({
      added: [0],
      checkIn: { ids: ['c1'], lines: {}, state: 'queued', closed: true },
    });

    expect(screen.getByText("Adding when you're back online")).toBeTruthy();
    expect(screen.queryByTestId(receiptsTestIDs.savedFailed)).toBeNull();
  });

  // The scanner presents over the app, never over the confirmation's modal.
  it('opens the scanner for a replacement only once the confirmation has closed', async () => {
    await renderScan({});

    fireEvent.press(screen.getByText('Scan another receipt'));

    const [call] = jest.mocked(alertService.alert).mock.calls;
    const replace = call?.[2]?.find(button => button.text === 'Replace');
    expect(replace?.afterClose).toBe(true);
  });

  it.each(SAVED)('%s', async (_name, draft, serverParsing, body, alsoShown) => {
    await renderScan(draft, { serverParsing });

    expect(screen.getByText(body)).toBeTruthy();
    expect(BODIES.filter(text => screen.queryByText(text))).toEqual([body]);
    for (const text of alsoShown) expect(screen.getByText(text)).toBeTruthy();
  });
});

describe('ReceiptScanScreen under a borrowing flow', () => {
  it('closes through the flow’s exit, not the receipts stack', () => {
    const exits = {
      toReview: jest.fn(),
      close: jest.fn(),
      added: jest.fn(),
      finished: jest.fn(),
    };
    renderOnDevice(
      <ReceiptFlowExitsProvider actions={exits}>
        <ReceiptScanScreen />
      </ReceiptFlowExitsProvider>,
    );

    fireEvent.press(screen.getByTestId(kitTestIDs.headerCloseButton));

    expect(exits.close).toHaveBeenCalledTimes(1);
  });
});

describe('without an account', () => {
  it('says scanning receipts needs one, with no scan to start', () => {
    renderOnDevice(<ReceiptScanScreen />, { seed: [aDeviceProfile()] });

    expect(screen.getByText(t('receipts.needsAccount'))).toBeVisible();
    expect(screen.getByText(t('withoutAccount.create'))).toBeVisible();
    expect(screen.queryByText(t('receipts.intro.title'))).toBeNull();
  });
});
