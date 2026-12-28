import { act } from '@testing-library/react-native';
import {
  checkReading as rulesCheckReading,
  dateOrderOf,
  readReceipt as rulesReadReceipt,
  type RulesReading,
} from '@muzhaqi16/receipt-rules';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import { counted } from '#/test-utils/countedEvents';
import { settledInAct } from '#/test-utils/settledInAct';
import DocumentScanner, {
  ScanDocumentResponseStatus,
} from 'react-native-document-scanner-plugin';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { TextRecognition } from '#native/TextRecognition';
import { ReceiptStructuring } from '#native/ReceiptStructuring';
import { LABELLING_TIMEOUT_MS } from '../../utils/onDeviceStructuring';
import { alertService } from '#services/alertService';
import { errorService } from '#services/errorService';
import { Telemetry } from '#services/telemetry';
import {
  ConsentPurpose,
  ConsentSource,
  ErrorCode,
  ImageUploadPurpose,
} from '#graphql/generated/schemaTypes';
import { CreateImageUploadUrlDocument } from '#operations/image/imageUpload.generated';
import { RecordConsentDocument } from '#operations/user/user.generated';
import { AccountRowDocument } from '#entities/account/account.generated';
import { anAccount } from '#/test-utils/builders/account';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { toDateKey } from '#domain/dateKey';
import { useStore } from '#store';
import { useReceiptDraftStore } from '../../store/receiptDraftStore';
import { RECEIPT_PHOTO_NOTICE_VERSION } from '../../domain/photoConsent';
import { useReceiptScan } from '../useReceiptScan';
import type { RecognizedPage } from '#types/textRecognition';
import type { ReceiptLineLabels } from '#types/receiptStructuring';

jest.mock('#native/TextRecognition', () => ({
  TextRecognition: {
    recognizeAndDelete: jest.fn(),
    preparePhotos: jest.fn(),
    deletePhotos: jest.fn(),
    maskPhotos: jest.fn(),
    canMaskPhotos: jest.fn(),
  },
}));
jest.mock('#native/ReceiptStructuring', () => ({
  ReceiptStructuring: { availability: jest.fn(), labelLines: jest.fn() },
}));
jest.mock('@muzhaqi16/receipt-rules', () => ({
  ...jest.requireActual('@muzhaqi16/receipt-rules'),
  readReceipt: jest.fn(),
  checkReading: jest.fn(),
  dateOrderOf: jest.fn(),
}));

const scanDocument = jest.mocked(DocumentScanner.scanDocument);
const recognizeAndDelete = jest.mocked(TextRecognition.recognizeAndDelete);
const preparePhotos = jest.mocked(TextRecognition.preparePhotos);
const deletePhotos = jest.mocked(TextRecognition.deletePhotos);
const maskPhotos = jest.mocked(TextRecognition.maskPhotos);
const canMaskPhotos = jest.mocked(TextRecognition.canMaskPhotos);
const availability = jest.mocked(ReceiptStructuring.availability);
const labelLines = jest.mocked(ReceiptStructuring.labelLines);
const readReceipt = jest.mocked(rulesReadReceipt);
const checkReading = jest.mocked(rulesCheckReading);
const dateOrder = jest.mocked(dateOrderOf);

const line = (text: string, y: number) => ({
  text,
  x: 0.05,
  y,
  width: 0.5,
  height: 0.03,
});

const RECEIPT: RecognizedPage[] = [
  {
    lines: [
      line('WALMART', 0.05),
      line('GV WHOLE MILK  3.48 N', 0.1),
      line('VISA ************4242', 0.15),
      line('AUTH CODE 123456', 0.2),
    ],
  },
];

const ME = 'user-1';
/**
 * How long a send of photos may take before the scan reads the text
 * (`PHOTO_SEND_LIMIT_MS` in `useReceiptScan`).
 */
const PHOTO_SEND_LIMIT_MS = 45_000;
type Answer = { id: string; isGranted: boolean };
const SAID_YES: Answer = { id: 'consent-yes', isGranted: true };
const SAID_NO: Answer = { id: 'consent-no', isGranted: false };

/** The account as the API reads it back, holding `answer`. */
const accountHolding = (
  answer: Answer | null,
): AnswerOf<typeof AccountRowDocument> => ({
  me: {
    __typename: 'User',
    id: ME,
    receiptPhotoReadingConsent: answer && {
      __typename: 'ConsentRecord',
      ...answer,
    },
  },
});

/**
 * The API: it presigns each photo in turn (the n-th goes up as
 * `receipt-photos/u1/p-<n>.jpg`), records each consent answer, and reads the
 * account back with the last one.
 */
const theApi = () => {
  let presigned = 0;
  let recorded: Answer | null = null;
  return new EdgeServer()
    .answersFrom(CreateImageUploadUrlDocument, () => ({
      createImageUploadUrl: {
        __typename: 'CreateImageUploadUrlPayload',
        url: 'https://storage.example/receipts',
        key: `receipt-photos/u1/p-${presigned++}.jpg`,
        fields: [],
      },
    }))
    .answersFrom(RecordConsentDocument, ({ input }) => {
      recorded = { id: input.id, isGranted: input.isGranted };
      return {
        recordConsent: {
          __typename: 'RecordConsentPayload',
          consentRecord: { __typename: 'ConsentRecord', ...recorded },
        },
      };
    })
    .answersFrom(AccountRowDocument, () => accountHolding(recorded));
};

/** The account's answer before the render: a no, the text path, unless a test says otherwise. */
let consent: Answer | null;

let server: EdgeServer;
let storage: ObjectStorage;

beforeEach(() => {
  server = theApi();
  storage = new ObjectStorage();
  consent = SAID_NO;
});

afterEach(() => storage.restore());

// Reading on the phone, and its model, are off unless a test turns them on:
// off is today's path.
const renderScan = (
  serverParsing = true,
  deviceReading = false,
  deviceModel = false,
) => {
  const onCancel = jest.fn();
  const view = renderHookOnDevice(
    () =>
      useReceiptScan({ onCancel, serverParsing, deviceReading, deviceModel }),
    {
      seed: [anAccount({ id: ME, receiptPhotoConsent: consent })],
      link: server.link,
    },
  );
  return { ...view, onCancel };
};

/** A photo the camera took or the library gave, as the picker answers it. */
const picked = (uri: string) => ({
  assets: [{ uri, type: 'image/jpeg', fileName: 'receipt.jpg', fileSize: 900 }],
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
  useReceiptDraftStore.getState().clearDraft();
  availability.mockResolvedValue('unavailable');
  dateOrder.mockReturnValue('monthFirst');
  deletePhotos.mockResolvedValue(undefined);
  // A build that cannot mask, unless a test says otherwise.
  maskPhotos.mockResolvedValue(null);
  canMaskPhotos.mockReturnValue(false);
  useStore.setState({ isOnline: true, apiReachable: null });
});

/** The receipt-photo question, as the dialog asked it the `nth` time. */
const consentAsked = (nth = 1) => {
  const call = jest.mocked(alertService.alert).mock.calls[nth - 1];
  if (!call) throw new Error('the consent dialog was not shown');
  const [title, message, buttons = []] = call;
  const press = (label: string) =>
    buttons.find(button => button.text === label)?.onPress?.();
  return { title, message, buttons, press };
};

/** Presses `label` in the dialog, and lets what the answer starts run. */
const answer = (dialog: ReturnType<typeof consentAsked>, label: string) =>
  act(async () => {
    dialog.press(label);
  });

const scannedOnePage = () => {
  scanDocument.mockResolvedValue({
    status: ScanDocumentResponseStatus.Success,
    scannedImages: ['file:///page.jpg'],
  });
  recognizeAndDelete.mockResolvedValue(RECEIPT);
};

describe('useReceiptScan', () => {
  it('keeps only the redacted text of every page as the draft', async () => {
    scanDocument.mockResolvedValue({
      status: ScanDocumentResponseStatus.Success,
      scannedImages: ['file:///page-1.jpg', 'file:///page-2.jpg'],
    });
    recognizeAndDelete.mockResolvedValue(RECEIPT);
    const { result } = renderScan();

    await settledInAct(() => result.current.scan());

    expect(recognizeAndDelete).toHaveBeenCalledWith([
      'file:///page-1.jpg',
      'file:///page-2.jpg',
    ]);
    expect(result.current.status).toBe('saved');
    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.pages).toEqual(['WALMART\nGV WHOLE MILK  3.48 N']);
    expect(JSON.stringify(draft)).not.toMatch(/4242|123456|file:/);
  });

  // Receipts print the day under the payment block, which redaction cuts, so it
  // is read first; the rest of the cut lines still never reach the draft.
  it('keeps the day and time the receipt printed below its payment block', async () => {
    const today = new Date();
    const printed = [
      today.getMonth() + 1,
      today.getDate(),
      today.getFullYear() % 100,
    ]
      .map(part => String(part).padStart(2, '0'))
      .join('/');
    scannedOnePage();
    recognizeAndDelete.mockResolvedValue([
      {
        lines: [
          line('WALMART', 0.05),
          line('GV WHOLE MILK  3.48 N', 0.1),
          line('CHANGE DUE  0.00', 0.15),
          line(`${printed} 14:22:31  TC# 4412 0021`, 0.2),
        ],
      },
    ]);
    const { result } = renderScan();

    await settledInAct(() => result.current.scan());

    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.purchasedOn).toBe(toDateKey(today));
    expect(draft?.pages).toEqual([
      'WALMART\nGV WHOLE MILK  3.48 N\nCHANGE DUE  0.00',
    ]);
    // The scan's own time is the device clock's, which can read 14:22 too.
    const { purchaseTime, scannedAt, ...rest } = draft ?? {};
    expect(purchaseTime).toBe('14:22');
    expect(JSON.stringify(rest)).not.toMatch(/TC#|14:22/);
  });

  // receipt-rules turns a 12-hour time into the HH:MM the check-in takes,
  // however the receipt spaces its AM/PM.
  it.each([
    ['6:42 P M', '18:42'],
    ['9:05AM', '09:05'],
  ])('keeps a printed %s as %s', async (printedTime, kept) => {
    const today = new Date();
    const printed = [
      today.getMonth() + 1,
      today.getDate(),
      today.getFullYear() % 100,
    ]
      .map(part => String(part).padStart(2, '0'))
      .join('/');
    scannedOnePage();
    recognizeAndDelete.mockResolvedValue([
      {
        lines: [
          line('ALDI', 0.05),
          line('POWDERED SUGAR  1.85 FA', 0.1),
          line(`${printed} ${printedTime}`, 0.15),
        ],
      },
    ]);
    const { result } = renderScan();

    await settledInAct(() => result.current.scan());

    expect(useReceiptDraftStore.getState().draft?.purchaseTime).toBe(kept);
  });

  it("reads the printed day in the device region's order", async () => {
    dateOrder.mockReturnValue('dayFirst');
    const today = new Date();
    const printed = [today.getDate(), today.getMonth() + 1, today.getFullYear()]
      .map(part => String(part).padStart(2, '0'))
      .join('/');
    scannedOnePage();
    recognizeAndDelete.mockResolvedValue([
      {
        lines: [
          line('CONAD', 0.05),
          line('LATTE INTERO  1.29', 0.1),
          line(`${printed} 10:12`, 0.15),
        ],
      },
    ]);
    const { result } = renderScan();

    await settledInAct(() => result.current.scan());

    expect(useReceiptDraftStore.getState().draft?.purchasedOn).toBe(
      toDateKey(today),
    );
    // The device's region, not the app's language.
    expect(dateOrder).toHaveBeenCalledWith(null);
  });

  it('returns to the add sheet with nothing kept when the scanner is cancelled', async () => {
    scanDocument.mockResolvedValue({
      status: ScanDocumentResponseStatus.Cancel,
    });
    const { result, onCancel } = renderScan();

    await settledInAct(() => result.current.scan());

    expect(onCancel).toHaveBeenCalled();
    expect(recognizeAndDelete).not.toHaveBeenCalled();
    expect(useReceiptDraftStore.getState().draft).toBeNull();
    expect(counted('receipt_scan_started')).toEqual([{ via: 'scanner' }]);
  });

  it('keeps the saved receipt when a replacement scan is cancelled', async () => {
    useReceiptDraftStore
      .getState()
      .saveDraft({ pages: ['MILK  3.48'], scannedAt: '2026-09-30T12:00:00Z' });
    scanDocument.mockResolvedValue({
      status: ScanDocumentResponseStatus.Cancel,
    });
    const { result, onCancel } = renderScan();

    await settledInAct(() => result.current.scan());

    expect(onCancel).not.toHaveBeenCalled();
    expect(result.current.status).toBe('saved');
    expect(useReceiptDraftStore.getState().draft?.pages).toEqual([
      'MILK  3.48',
    ]);
  });

  it('asks the scanner for no more pages than go as photos', async () => {
    scannedOnePage();
    const { result } = renderScan();

    await settledInAct(() => result.current.scan());

    expect(scanDocument).toHaveBeenCalledWith(
      expect.objectContaining({ maxNumDocuments: 4 }),
    );
  });

  // iOS's scanner takes any number of pages.
  it('keeps the text of a scan longer than ten pages as ten', async () => {
    const shots = Array.from({ length: 12 }, (_, at) => at + 1);
    scanDocument.mockResolvedValue({
      status: ScanDocumentResponseStatus.Success,
      scannedImages: shots.map(shot => `file:///page-${shot}.jpg`),
    });
    recognizeAndDelete.mockResolvedValue(
      shots.map(shot => ({ lines: [line(`ITEM ${shot}  1.00`, 0.1)] })),
    );
    const { result } = renderScan();

    await settledInAct(() => result.current.scan());

    const pages = useReceiptDraftStore.getState().draft?.pages;
    expect(pages).toHaveLength(10);
    expect(pages?.[8]).toBe('ITEM 9  1.00');
    expect(pages?.[9]).toBe('ITEM 10  1.00\nITEM 11  1.00\nITEM 12  1.00');
  });

  it('asks for a retake, not an empty review, when no item line was read', async () => {
    scanDocument.mockResolvedValue({
      status: ScanDocumentResponseStatus.Success,
      scannedImages: ['file:///blurry.jpg'],
    });
    recognizeAndDelete.mockResolvedValue([{ lines: [line('WALMART', 0.05)] }]);
    const { result } = renderScan();

    await settledInAct(() => result.current.scan());

    expect(result.current.status).toBe('unreadable');
    expect(useReceiptDraftStore.getState().draft).toBeNull();
  });

  describe('when the phone cannot read the pages', () => {
    const PAGES = Array.from(
      { length: 4 },
      (_, at) => `file:///page-${at}.jpg`,
    );

    // Scanned offline by an account that has not answered, so nothing was
    // asked; then the connection is back.
    const failedRead = async (pages = PAGES, serverParsing = true) => {
      consent = null;
      useStore.setState({ isOnline: false, apiReachable: null });
      const view = renderScan(serverParsing);
      scanDocument.mockResolvedValue({
        status: ScanDocumentResponseStatus.Success,
        scannedImages: pages,
      });
      recognizeAndDelete.mockRejectedValueOnce(new Error('vision failed'));
      await settledInAct(() => view.result.current.scan());
      useStore.setState({ isOnline: true, apiReachable: true });
      await act(async () => {
        view.rerender({});
      });
      return view;
    };

    /** Taps send, and says yes when asked. */
    const sendSayingYes = async (send: () => Promise<void>) => {
      await settledInAct(send);
      await answer(consentAsked(), 'Send photos');
    };

    describe('offline, for a user who agreed', () => {
      const offlineRead = async (
        lines: RecognizedPage[],
        whileReading = () => {},
      ) => {
        useStore.setState({ isOnline: false, apiReachable: null });
        consent = SAID_YES;
        preparePhotos.mockImplementation(async uris =>
          uris.map((_, at) => ({
            uri: `file:///kept-${at}.jpg`,
            fileSize: 900,
          })),
        );
        recognizeAndDelete.mockImplementation(async () => {
          whileReading();
          return lines;
        });
        scanDocument.mockResolvedValue({
          status: ScanDocumentResponseStatus.Success,
          scannedImages: PAGES,
        });
        const view = renderScan();
        await settledInAct(() => view.result.current.scan());
        return view;
      };

      it('keeps a copy of a scan the phone finds no items in, and sends it on reconnect', async () => {
        const { result, rerender } = await offlineRead([
          { lines: [line('WALMART', 0.05)] },
        ]);

        expect(result.current.status).toBe('readFailed');
        expect(preparePhotos).toHaveBeenCalledWith(PAGES, { keepPages: true });
        expect(storage.posted).not.toHaveBeenCalled();

        useStore.setState({ isOnline: true, apiReachable: true });
        await act(async () => {
          rerender({});
        });

        expect(storage.posted).toHaveBeenCalled();
      });

      it('sends the copy at once when the connection is back before the phone has read it', async () => {
        await offlineRead([{ lines: [line('WALMART', 0.05)] }], () => {
          useStore.setState({ isOnline: true, apiReachable: true });
        });

        expect(storage.posted).toHaveBeenCalled();
      });

      it('drops the copy once the phone has read the receipt', async () => {
        const { result } = await offlineRead(RECEIPT);

        expect(result.current.status).toBe('saved');
        expect(deletePhotos).toHaveBeenCalledWith([
          'file:///kept-0.jpg',
          'file:///kept-1.jpg',
          'file:///kept-2.jpg',
          'file:///kept-3.jpg',
        ]);
      });
    });

    it('waits for the tap from an account that has not answered', async () => {
      const { result } = await failedRead();

      expect(result.current.status).toBe('readFailed');
      expect(storage.posted).not.toHaveBeenCalled();
    });

    it('asks before sending anything, and keeps the pages until it is told', async () => {
      const { result } = await failedRead();

      expect(result.current.status).toBe('readFailed');
      expect(deletePhotos).not.toHaveBeenCalled();
      expect(preparePhotos).not.toHaveBeenCalled();
      expect(storage.posted).not.toHaveBeenCalled();
      expect(useReceiptDraftStore.getState().draft).toBeNull();
    });

    // iOS's scanner takes more pages than go as photos.
    it('sends no part of a longer scan, and deletes its pages', async () => {
      const pages = [...PAGES, 'file:///page-4.jpg'];
      const { result } = await failedRead(pages);

      expect(result.current.status).toBe('failed');
      expect(deletePhotos).toHaveBeenCalledWith(pages);
      expect(preparePhotos).not.toHaveBeenCalled();
      expect(storage.posted).not.toHaveBeenCalled();
      expect(useReceiptDraftStore.getState().draft).toBeNull();
    });

    it('offers nothing to send, and deletes the pages, where the server reads no receipts', async () => {
      const { result } = await failedRead(PAGES, false);

      expect(result.current.status).toBe('failed');
      expect(deletePhotos).toHaveBeenCalledWith(PAGES);
      expect(storage.posted).not.toHaveBeenCalled();
    });

    it('asks first, sends the photos on a yes, keeps only their keys, and deletes every copy', async () => {
      const { result } = await failedRead();
      preparePhotos.mockImplementation(async uris =>
        uris.map((_, at) => ({
          uri: `file:///prepared-${at}.jpg`,
          fileSize: 900,
        })),
      );

      await settledInAct(() => result.current.sendPhotos());
      expect(preparePhotos).not.toHaveBeenCalled();
      await answer(consentAsked(), 'Send photos');

      expect(server.requestsFor(RecordConsentDocument)).toEqual([
        {
          input: expect.objectContaining({
            isGranted: true,
            source: ConsentSource.Prompt,
          }),
        },
      ]);
      expect(preparePhotos).toHaveBeenCalledWith(PAGES);
      expect(storage.posted).toHaveBeenCalledTimes(4);
      expect(server.requestsFor(CreateImageUploadUrlDocument)).toEqual(
        PAGES.map(() => ({
          input: {
            mime: 'image/jpeg',
            purpose: ImageUploadPurpose.ReceiptPhoto,
          },
        })),
      );
      expect(deletePhotos).toHaveBeenCalledWith([
        'file:///prepared-0.jpg',
        'file:///prepared-1.jpg',
        'file:///prepared-2.jpg',
        'file:///prepared-3.jpg',
      ]);
      expect(useReceiptDraftStore.getState().draft).toEqual(
        expect.objectContaining({
          pages: [],
          photoKeys: [
            'receipt-photos/u1/p-0.jpg',
            'receipt-photos/u1/p-1.jpg',
            'receipt-photos/u1/p-2.jpg',
            'receipt-photos/u1/p-3.jpg',
          ],
        }),
      );
      expect(result.current.status).toBe('saved');
    });

    // The second tap lands before the screen has re-rendered as sending.
    it('sends the photos once when the send is tapped twice', async () => {
      const { result } = await failedRead();
      preparePhotos.mockImplementation(async uris =>
        uris.map((_, at) => ({
          uri: `file:///prepared-${at}.jpg`,
          fileSize: 900,
        })),
      );

      await sendSayingYes(async () => {
        const { sendPhotos } = result.current;
        await Promise.all([sendPhotos(), sendPhotos()]);
      });

      expect(alertService.alert).toHaveBeenCalledTimes(1);
      expect(preparePhotos).toHaveBeenCalledTimes(1);
      expect(useReceiptDraftStore.getState().draft?.photoKeys).toHaveLength(4);
      expect(result.current.status).toBe('saved');
    });

    it('keeps nothing when a photo does not go up', async () => {
      const { result } = await failedRead();
      preparePhotos.mockResolvedValue([
        { uri: 'file:///prepared-0.jpg', fileSize: 900 },
      ]);
      storage.answersNext(400);

      await sendSayingYes(() => result.current.sendPhotos());

      expect(deletePhotos).toHaveBeenCalledWith(['file:///prepared-0.jpg']);
      expect(useReceiptDraftStore.getState().draft).toBeNull();
      expect(result.current.status).toBe('failed');
    });

    it('sends nothing and deletes the pages on a no when asked', async () => {
      const { result } = await failedRead();

      await settledInAct(() => result.current.sendPhotos());
      await answer(consentAsked(), 'Use text only');

      expect(server.requestsFor(RecordConsentDocument)).toEqual([
        { input: expect.objectContaining({ isGranted: false }) },
      ]);
      expect(deletePhotos).toHaveBeenCalledWith(PAGES);
      expect(preparePhotos).not.toHaveBeenCalled();
      expect(storage.posted).not.toHaveBeenCalled();
      expect(result.current.status).toBe('idle');
    });

    // A no recorded on another device: no photo goes, and nothing is asked.
    it('offers nothing to send, and deletes the pages, for an account that said no', async () => {
      consent = SAID_NO;
      const view = renderScan();
      scanDocument.mockResolvedValue({
        status: ScanDocumentResponseStatus.Success,
        scannedImages: PAGES,
      });
      recognizeAndDelete.mockRejectedValueOnce(new Error('vision failed'));

      await settledInAct(() => view.result.current.scan());

      expect(view.result.current.status).toBe('failed');
      expect(deletePhotos).toHaveBeenCalledWith(PAGES);
      expect(alertService.alert).not.toHaveBeenCalled();
      expect(storage.posted).not.toHaveBeenCalled();
    });

    it('sends nothing and deletes the pages when the user declines', async () => {
      const { result } = await failedRead();

      act(() => result.current.declinePhotos());

      expect(deletePhotos).toHaveBeenCalledWith(PAGES);
      expect(preparePhotos).not.toHaveBeenCalled();
      expect(storage.posted).not.toHaveBeenCalled();
      expect(result.current.status).toBe('idle');
    });

    it.each([
      ['no connection', { isOnline: false, apiReachable: null }],
      ['the API down', { isOnline: true, apiReachable: false }],
    ])('waits to send with %s', async (_cause, network) => {
      const { result, rerender } = await failedRead();
      useStore.setState(network);
      await act(async () => {
        rerender({});
      });

      expect(result.current.canSendPhotos).toBe(false);
      await settledInAct(() => result.current.sendPhotos());

      expect(preparePhotos).not.toHaveBeenCalled();
      expect(result.current.status).toBe('readFailed');
    });

    it('saves nothing once the screen has gone, and deletes every copy', async () => {
      const { result, unmount } = await failedRead();
      preparePhotos.mockImplementation(async uris =>
        uris.map((_, at) => ({
          uri: `file:///prepared-${at}.jpg`,
          fileSize: 900,
        })),
      );
      storage.answersNext('held');

      await sendSayingYes(() => result.current.sendPhotos());
      // A later scan saved while the first photo is still going up.
      unmount();
      const later = { pages: ['LATER'], scannedAt: '2026-10-02T09:00:00Z' };
      useReceiptDraftStore.getState().saveDraft(later);
      // Gone, the screen stops its uploads: what that ends runs without a timer.
      await act(async () => undefined);

      expect(deletePhotos).toHaveBeenCalledWith([
        'file:///prepared-0.jpg',
        'file:///prepared-1.jpg',
        'file:///prepared-2.jpg',
        'file:///prepared-3.jpg',
      ]);
      expect(useReceiptDraftStore.getState().draft).toEqual(later);
    });

    it('deletes the pages when the screen goes before the user decides', async () => {
      const { unmount } = await failedRead();

      unmount();

      expect(deletePhotos).toHaveBeenCalledWith(PAGES);
    });
  });

  describe('photos first', () => {
    const prepared = (count: number) =>
      Array.from({ length: count }, (_, at) => ({
        uri: `file:///prepared-${at}.jpg`,
        fileSize: 900,
      }));
    const scannedPages = (count: number) =>
      scanDocument.mockResolvedValue({
        status: ScanDocumentResponseStatus.Success,
        scannedImages: Array.from(
          { length: count },
          (_, at) => `file:///page-${at}.jpg`,
        ),
      });

    beforeEach(() => {
      consent = SAID_YES;
    });

    it('asks online in a dialog before the first scan, records the answer, then scans', async () => {
      consent = null;
      canMaskPhotos.mockReturnValue(true);
      scannedOnePage();
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());
      const dialog = consentAsked();
      expect(dialog.title).toBe(
        "Send photos of receipts your phone can't read?",
      );
      // Only what the phone finds: an unread or unmasked photo goes as it is.
      expect(dialog.message).toMatch(
        /Card numbers your phone finds are covered first/,
      );
      expect(dialog.message).toMatch(
        /Your answer applies on every device signed in to your account, and you can change it in App settings/,
      );
      // The scanner presents over the app, never over the dialog's modal.
      expect(dialog.buttons.every(button => button.afterClose)).toBe(true);
      expect(scanDocument).not.toHaveBeenCalled();

      await answer(dialog, 'Use text only');
      expect(server.requestsFor(RecordConsentDocument)).toEqual([
        {
          input: {
            id: expect.any(String),
            purpose: ConsentPurpose.ReceiptPhotoReading,
            isGranted: false,
            noticeVersion: RECEIPT_PHOTO_NOTICE_VERSION,
            source: ConsentSource.Prompt,
            answeredAt: expect.any(String),
            replacesConsentId: null,
          },
        },
      ]);
      expect(scanDocument).toHaveBeenCalledTimes(1);
      expect(result.current.status).toBe('saved');

      // The account holds the answer now: the next scan asks nothing.
      await settledInAct(() => result.current.scan());
      expect(scanDocument).toHaveBeenCalledTimes(2);
      expect(alertService.alert).toHaveBeenCalledTimes(1);
    });

    // Another device recorded an answer after the one this phone showed.
    it('asks again when the server refuses a yes over an answer given meanwhile', async () => {
      consent = null;
      server
        .answers(RecordConsentDocument, {
          recordConsent: {
            __typename: 'ConflictError',
            code: ErrorCode.Conflict,
          },
        })
        .answers(AccountRowDocument, accountHolding(SAID_NO));
      scannedOnePage();
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());
      await answer(consentAsked(), 'Send photos');

      expect(scanDocument).not.toHaveBeenCalled();
      expect(alertService.alert).toHaveBeenCalledTimes(2);
      server.answersFrom(RecordConsentDocument, ({ input }) => ({
        recordConsent: {
          __typename: 'RecordConsentPayload',
          consentRecord: {
            __typename: 'ConsentRecord',
            id: input.id,
            isGranted: true,
          },
        },
      }));
      await answer(consentAsked(2), 'Send photos');

      const [, again] = server.requestsFor(RecordConsentDocument);
      expect(again).toEqual({
        input: expect.objectContaining({
          isGranted: true,
          replacesConsentId: SAID_NO.id,
        }),
      });
      expect(scanDocument).toHaveBeenCalledTimes(1);
    });

    // A tap beside the dialog presses its cancel button.
    // The tablet holds the no the person gave on their phone.
    it('reads the text, sends no photo and asks nothing, for a no given on another device', async () => {
      consent = SAID_NO;
      scannedOnePage();
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(alertService.alert).not.toHaveBeenCalled();
      expect(preparePhotos).not.toHaveBeenCalled();
      expect(storage.posted).not.toHaveBeenCalled();
      expect(useReceiptDraftStore.getState().draft?.pages[0]).toContain(
        'GV WHOLE MILK',
      );
      expect(result.current.status).toBe('saved');
    });

    it('takes a dismissed dialog as text only', async () => {
      consent = null;
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      const cancel = consentAsked().buttons.find(
        button => button.style === 'cancel',
      );
      expect(cancel?.text).toBe('Use text only');
    });

    it('records "Send photos" as a yes, then scans', async () => {
      consent = null;
      scannedOnePage();
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());
      await answer(consentAsked(), 'Send photos');

      expect(server.requestsFor(RecordConsentDocument)).toEqual([
        { input: expect.objectContaining({ isGranted: true }) },
      ]);
      expect(scanDocument).toHaveBeenCalledTimes(1);
    });

    it('asks once and scans once for a double tap', async () => {
      consent = null;
      scannedOnePage();
      const { result } = renderScan();

      await settledInAct(() =>
        Promise.all([result.current.scan(), result.current.scan()]),
      );
      expect(alertService.alert).toHaveBeenCalledTimes(1);

      await answer(consentAsked(), 'Use text only');
      expect(result.current.status).toBe('saved');
      expect(scanDocument).toHaveBeenCalledTimes(1);
    });

    // A session that ends while the dialog is open closes the screen first.
    it('records no answer and starts nothing once the screen has closed', async () => {
      consent = null;
      const { result, unmount } = renderScan();

      await settledInAct(() => result.current.scan());
      const dialog = consentAsked();
      unmount();
      await answer(dialog, 'Use text only');

      expect(server.requestsFor(RecordConsentDocument)).toEqual([]);
      expect(scanDocument).not.toHaveBeenCalled();
    });

    it('says the whole receipt is sent where the build cannot cover card numbers', async () => {
      consent = null;
      canMaskPhotos.mockReturnValue(false);
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(consentAsked().message).toMatch(/The whole receipt is sent/);
      expect(consentAsked().message).not.toMatch(/Card numbers/);
    });

    it('neither asks nor sends photos where the server reads no receipts', async () => {
      consent = null;
      scannedOnePage();
      const { result } = renderScan(false);

      await settledInAct(() => result.current.scan());

      expect(scanDocument).toHaveBeenCalledTimes(1);
      expect(preparePhotos).not.toHaveBeenCalled();
      expect(result.current.status).toBe('saved');
      expect(server.requestsFor(RecordConsentDocument)).toEqual([]);
    });

    it('scans without asking while offline, from the text', async () => {
      consent = null;
      useStore.setState({ isOnline: false });
      scannedOnePage();
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(scanDocument).toHaveBeenCalledTimes(1);
      expect(recognizeAndDelete).toHaveBeenCalled();
      expect(preparePhotos).not.toHaveBeenCalled();
      expect(server.requestsFor(RecordConsentDocument)).toEqual([]);
    });

    it('sends the photos and keeps the text, with no on-device parse', async () => {
      scannedPages(2);
      preparePhotos.mockResolvedValue(prepared(2));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      // The phone's model on, and still not asked.
      const { result } = renderScan(true, false, true);

      await settledInAct(() => result.current.scan());

      const pages = ['file:///page-0.jpg', 'file:///page-1.jpg'];
      // Prepared first, keeping the pages: the native side runs calls in order.
      expect(preparePhotos).toHaveBeenCalledWith(pages, { keepPages: true });
      expect(recognizeAndDelete).toHaveBeenCalledWith(pages);
      expect(preparePhotos.mock.invocationCallOrder[0]).toBeLessThan(
        recognizeAndDelete.mock.invocationCallOrder[0] ?? 0,
      );
      expect(storage.posted).toHaveBeenCalledTimes(2);
      expect(deletePhotos).toHaveBeenCalledWith([
        'file:///prepared-0.jpg',
        'file:///prepared-1.jpg',
      ]);
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft?.photoKeys).toEqual([
        'receipt-photos/u1/p-0.jpg',
        'receipt-photos/u1/p-1.jpg',
      ]);
      expect(draft?.pages[0]).toContain('GV WHOLE MILK');
      expect(draft?.pages[0]).not.toContain('4242');
      expect(availability).not.toHaveBeenCalled();
      expect(result.current.status).toBe('saved');
      expect(Telemetry.histogram).toHaveBeenCalledWith(
        'receipt_scan_ready_ms',
        expect.any(Number),
        { route: 'photos', pages: '2' },
      );
    });

    it('reads more pages than the server takes as photos from their text', async () => {
      scannedPages(5);
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(preparePhotos).not.toHaveBeenCalled();
      expect(storage.posted).not.toHaveBeenCalled();
      expect(useReceiptDraftStore.getState().draft?.photoKeys).toBeUndefined();
      expect(result.current.status).toBe('saved');
    });

    it('falls back to the text when a photo does not go up', async () => {
      scannedPages(1);
      preparePhotos.mockResolvedValue(prepared(1));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      storage.answersNext(400);
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(deletePhotos).toHaveBeenCalledWith(['file:///prepared-0.jpg']);
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft?.photoKeys).toBeUndefined();
      expect(draft?.pages[0]).toContain('GV WHOLE MILK');
      expect(result.current.status).toBe('saved');
      expect(Telemetry.histogram).toHaveBeenCalledWith(
        'receipt_scan_ready_ms',
        expect.any(Number),
        { route: 'text', pages: '1' },
      );
    });

    // A no recorded on another device that this phone has yet to read.
    it('reads the text without asking when the server refuses the photos, and reads the account again', async () => {
      const reportError = jest.spyOn(errorService, 'reportError');
      server
        .answers(CreateImageUploadUrlDocument, {
          createImageUploadUrl: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
          },
        })
        .answers(AccountRowDocument, accountHolding(SAID_NO));
      scannedPages(2);
      preparePhotos.mockResolvedValue(prepared(2));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(storage.posted).not.toHaveBeenCalled();
      expect(alertService.alert).not.toHaveBeenCalled();
      expect(reportError).not.toHaveBeenCalled();
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft?.photoKeys).toBeUndefined();
      expect(draft?.pages[0]).toContain('GV WHOLE MILK');
      expect(result.current.status).toBe('saved');
      expect(server.requestsFor(AccountRowDocument)).toHaveLength(1);

      // The account's no is held now: the next scan prepares no photo.
      preparePhotos.mockClear();
      await settledInAct(() => result.current.scan());
      expect(preparePhotos).not.toHaveBeenCalled();
      reportError.mockRestore();
    });

    it('sends the photos of pages the phone could not read, without asking', async () => {
      scannedPages(1);
      preparePhotos.mockResolvedValue(prepared(1));
      recognizeAndDelete.mockRejectedValueOnce(new Error('vision failed'));
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      // A failed read keeps its pages; their photos are already prepared.
      expect(deletePhotos).toHaveBeenCalledWith(['file:///page-0.jpg']);
      expect(useReceiptDraftStore.getState().draft).toEqual(
        expect.objectContaining({
          pages: [],
          photoKeys: ['receipt-photos/u1/p-0.jpg'],
        }),
      );
      expect(result.current.status).toBe('saved');
    });

    it('sends no part of a long receipt the phone could not read', async () => {
      scannedPages(5);
      recognizeAndDelete.mockRejectedValueOnce(new Error('vision failed'));
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(preparePhotos).not.toHaveBeenCalled();
      expect(storage.posted).not.toHaveBeenCalled();
      expect(useReceiptDraftStore.getState().draft).toBeNull();
      expect(result.current.status).toBe('failed');
    });

    it('keeps the text and records no photos when the screen goes mid-upload', async () => {
      scannedPages(2);
      preparePhotos.mockResolvedValue(prepared(2));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      storage.answersNext('held');
      const { result, unmount } = renderScan();

      let scanning: Promise<void> = Promise.resolve();
      await act(async () => {
        scanning = result.current.scan();
      });
      unmount();
      await settledInAct(() => scanning);

      expect(deletePhotos).toHaveBeenCalledWith([
        'file:///prepared-0.jpg',
        'file:///prepared-1.jpg',
      ]);
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft?.pages[0]).toContain('GV WHOLE MILK');
      expect(draft?.photoKeys).toBeUndefined();
    });

    it('stops the other photos when one does not go up, and reads the text', async () => {
      const reportError = jest.spyOn(errorService, 'reportError');
      scannedPages(2);
      preparePhotos.mockResolvedValue(prepared(2));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      storage.answersNext(400, 'held');
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(storage.posted).toHaveBeenCalledTimes(2);
      // Only the failure is reported, not the photo it stopped.
      expect(reportError).toHaveBeenCalledTimes(1);
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft?.photoKeys).toBeUndefined();
      expect(draft?.pages[0]).toContain('GV WHOLE MILK');
      expect(result.current.status).toBe('saved');
      reportError.mockRestore();
    });

    it('gives way to the text when the photos take too long to go up', async () => {
      scannedPages(1);
      preparePhotos.mockResolvedValue(prepared(1));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      storage.answersNext('held');
      jest.useFakeTimers();
      const { result } = renderScan();

      const scanning = result.current.scan();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(PHOTO_SEND_LIMIT_MS);
        await scanning;
      });

      expect(Telemetry.increment).toHaveBeenCalledWith(
        'receipt_photo_send_timeouts_total',
      );
      expect(deletePhotos).toHaveBeenCalledWith(['file:///prepared-0.jpg']);
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft?.photoKeys).toBeUndefined();
      expect(draft?.pages[0]).toContain('GV WHOLE MILK');
      expect(result.current.status).toBe('saved');
    });

    it('fails when the pages can be neither read nor prepared', async () => {
      scannedPages(1);
      preparePhotos.mockRejectedValueOnce(new Error('unreadable'));
      recognizeAndDelete.mockRejectedValueOnce(new Error('unreadable'));
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(result.current.status).toBe('failed');
      expect(deletePhotos).toHaveBeenCalledWith(['file:///page-0.jpg']);
      expect(storage.posted).not.toHaveBeenCalled();
      expect(useReceiptDraftStore.getState().draft).toBeNull();
    });

    it('reads the text when the photos cannot be prepared', async () => {
      scannedPages(1);
      preparePhotos.mockRejectedValueOnce(new Error('unreadable'));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(storage.posted).not.toHaveBeenCalled();
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft?.pages[0]).toContain('GV WHOLE MILK');
      expect(draft?.photoKeys).toBeUndefined();
      expect(result.current.status).toBe('saved');
    });

    it('holds the photos until the phone has read the text', async () => {
      scannedPages(1);
      preparePhotos.mockResolvedValue(prepared(1));
      let read: (pages: RecognizedPage[]) => void = () => {};
      recognizeAndDelete.mockImplementationOnce(
        () =>
          new Promise<RecognizedPage[]>(resolve => {
            read = resolve;
          }),
      );
      const { result } = renderScan();

      let scanning: Promise<void> = Promise.resolve();
      await act(async () => {
        scanning = result.current.scan();
      });
      expect(preparePhotos).toHaveBeenCalled();
      expect(storage.posted).not.toHaveBeenCalled();
      expect(result.current.status).toBe('reading');

      read(RECEIPT);
      await settledInAct(() => scanning);

      expect(storage.posted).toHaveBeenCalledTimes(1);
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft?.photoKeys).toEqual(['receipt-photos/u1/p-0.jpg']);
      expect(draft?.pages[0]).toContain('GV WHOLE MILK');
      expect(result.current.status).toBe('saved');
    });

    describe('masking the photos', () => {
      // Rewritten in place: the same files, now smaller.
      const masksInPlace = () =>
        maskPhotos.mockImplementation(async photos =>
          photos.map(({ uri }) => ({ uri, fileSize: 700 })),
        );

      it('paints over what the phone read before any photo goes up, and says so', async () => {
        scannedPages(1);
        preparePhotos.mockResolvedValue(prepared(1));
        recognizeAndDelete.mockResolvedValue(RECEIPT);
        masksInPlace();
        const { result } = renderScan();

        await settledInAct(() => result.current.scan());

        expect(maskPhotos).toHaveBeenCalledWith([
          {
            uri: 'file:///prepared-0.jpg',
            masks: expect.arrayContaining([
              expect.objectContaining({ points: expect.any(Array) }),
            ]),
          },
        ]);
        // Masked in place, so the file posted after it is the masked one.
        expect(maskPhotos.mock.invocationCallOrder[0]).toBeLessThan(
          storage.posted.mock.invocationCallOrder[0] ?? 0,
        );
        const draft = useReceiptDraftStore.getState().draft;
        expect(draft?.photoKeys).toEqual(['receipt-photos/u1/p-0.jpg']);
        expect(draft?.hasMaskedPhotos).toBe(true);
      });

      it('sends the photos as they are, unmarked, from a build that cannot mask', async () => {
        scannedPages(1);
        preparePhotos.mockResolvedValue(prepared(1));
        recognizeAndDelete.mockResolvedValue(RECEIPT);
        const { result } = renderScan();

        await settledInAct(() => result.current.scan());

        const draft = useReceiptDraftStore.getState().draft;
        expect(draft?.photoKeys).toEqual(['receipt-photos/u1/p-0.jpg']);
        expect(draft?.hasMaskedPhotos).toBeUndefined();
      });

      it('sends the photos unmarked when masking fails', async () => {
        const reportError = jest.spyOn(errorService, 'reportError');
        scannedPages(1);
        preparePhotos.mockResolvedValue(prepared(1));
        recognizeAndDelete.mockResolvedValue(RECEIPT);
        maskPhotos.mockRejectedValueOnce(new Error('out of memory'));
        const { result } = renderScan();

        await settledInAct(() => result.current.scan());

        expect(reportError).toHaveBeenCalledWith(expect.any(Error), {
          operation: 'Mask receipt photos',
        });
        const draft = useReceiptDraftStore.getState().draft;
        expect(draft?.photoKeys).toEqual(['receipt-photos/u1/p-0.jpg']);
        expect(draft?.hasMaskedPhotos).toBeUndefined();
        reportError.mockRestore();
      });

      it('masks nothing, and marks nothing, when the phone read no payment block', async () => {
        scannedPages(1);
        preparePhotos.mockResolvedValue(prepared(1));
        recognizeAndDelete.mockResolvedValue([
          {
            lines: [line('WALMART', 0.05), line('GV WHOLE MILK  3.48 N', 0.1)],
          },
        ]);
        masksInPlace();
        const { result } = renderScan();

        await settledInAct(() => result.current.scan());

        expect(maskPhotos).not.toHaveBeenCalled();
        expect(
          useReceiptDraftStore.getState().draft?.hasMaskedPhotos,
        ).toBeUndefined();
      });

      it('marks nothing when the phone could not read the pages', async () => {
        scannedPages(1);
        preparePhotos.mockResolvedValue(prepared(1));
        recognizeAndDelete.mockRejectedValueOnce(new Error('vision failed'));
        masksInPlace();
        const { result } = renderScan();

        await settledInAct(() => result.current.scan());

        expect(maskPhotos).not.toHaveBeenCalled();
        const draft = useReceiptDraftStore.getState().draft;
        expect(draft?.photoKeys).toEqual(['receipt-photos/u1/p-0.jpg']);
        expect(draft?.hasMaskedPhotos).toBeUndefined();
      });
    });
  });

  it('shows a draft that the store restores after the screen opened', async () => {
    const { result } = renderScan();
    expect(result.current.status).toBe('idle');

    await act(async () => {
      useReceiptDraftStore.getState().saveDraft({
        pages: ['MILK  3.48'],
        scannedAt: '2026-09-30T12:00:00Z',
      });
    });
    expect(result.current.status).toBe('saved');
  });

  it('reopens on a saved draft, discards it, and loses it at sign-out', async () => {
    useReceiptDraftStore
      .getState()
      .saveDraft({ pages: ['MILK  3.48'], scannedAt: '2026-09-30T12:00:00Z' });
    const { result } = renderScan();
    expect(result.current.status).toBe('saved');

    act(() => result.current.discard());
    expect(result.current.status).toBe('idle');
    expect(useReceiptDraftStore.getState().draft).toBeNull();

    useReceiptDraftStore
      .getState()
      .saveDraft({ pages: ['MILK  3.48'], scannedAt: '2026-09-30T12:00:00Z' });
    resetSessionScopedStores();
    expect(useReceiptDraftStore.getState().draft).toBeNull();
  });

  describe('reading on the phone first', () => {
    const MILK: RulesReading['receipt']['lines'][number] = {
      text: 'GV WHOLE MILK  3.48 N',
      kind: 'ITEM',
      product: 'GV WHOLE MILK',
      name: null,
      brand: null,
      code: null,
      quantity: null,
      unit: null,
      unitPrice: null,
      amount: 3.48,
      appliesTo: null,
      packages: null,
    };
    const read: Omit<RulesReading, 'accepted'> = {
      receipt: {
        merchant: { name: 'WALMART', storeNumber: '5260', address: null },
        purchasedOn: null,
        currency: null,
        subtotal: null,
        tax: null,
        total: 3.48,
        lines: [
          MILK,
          { ...MILK, text: 'TOTAL  3.48', kind: 'TOTAL', product: null },
        ],
      },
      warnings: [],
      header: ['WALMART'],
    };
    const addsUp: RulesReading = { ...read, accepted: true };
    const missesItsTotal: RulesReading = {
      ...read,
      accepted: false,
      reason: 'TOTALS_MISMATCH',
      counted: 3.48,
      printed: 4.05,
    };
    const prepared = [{ uri: 'file:///prepared-0.jpg', fileSize: 900 }];

    it("saves a reading that adds up as the receipt's, and asks for nothing more", async () => {
      scannedOnePage();
      readReceipt.mockReturnValue(addsUp);
      const { result } = renderScan(true, true);

      await settledInAct(() => result.current.scan());

      // The redacted pages, the text the rules' corpus holds.
      expect(readReceipt).toHaveBeenCalledWith(
        ['WALMART\nGV WHOLE MILK  3.48 N'],
        { today: toDateKey(new Date()), order: 'monthFirst' },
      );
      expect(result.current.status).toBe('saved');
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft).toMatchObject({
        pages: ['WALMART\nGV WHOLE MILK  3.48 N'],
        parsedBy: 'device',
        printedStore: { name: 'WALMART', storeNumber: '5260' },
        parsed: {
          merchant: 'WALMART',
          lines: [
            expect.objectContaining({
              kind: 'item',
              product: 'GV WHOLE MILK',
              lineTotal: 3.48,
            }),
            expect.objectContaining({ kind: 'total', lineTotal: 3.48 }),
          ],
        },
      });
      // Parsed, it is not sent to the server to be read.
      expect(draft?.totalsGap).toBeUndefined();
      expect(Telemetry.histogram).toHaveBeenCalledWith(
        'receipt_scan_ready_ms',
        expect.any(Number),
        { route: 'device', pages: '1' },
      );
    });

    it('keeps only the text of a reading that does not add up', async () => {
      scannedOnePage();
      readReceipt.mockReturnValue(missesItsTotal);
      const { result } = renderScan(true, true);

      await settledInAct(() => result.current.scan());

      expect(result.current.status).toBe('saved');
      const draft = useReceiptDraftStore.getState().draft;
      expect(draft?.pages).toEqual(['WALMART\nGV WHOLE MILK  3.48 N']);
      expect(draft?.parsed).toBeUndefined();
      expect(draft?.totalsGap).toBeUndefined();
      expect(draft?.printedStore).toBeUndefined();
    });

    it('keeps a reading that misses its total, with the gap, where the server reads no receipts', async () => {
      scannedOnePage();
      readReceipt.mockReturnValue(missesItsTotal);
      const { result } = renderScan(false, true);

      await settledInAct(() => result.current.scan());

      expect(useReceiptDraftStore.getState().draft).toMatchObject({
        parsedBy: 'device',
        totalsGap: { counted: 3.48, printed: 4.05 },
        parsed: { merchant: 'WALMART' },
      });
    });

    it('reads nothing on the phone with reading on the phone off', async () => {
      scannedOnePage();
      readReceipt.mockReturnValue(addsUp);
      const { result } = renderScan(true, false);

      await settledInAct(() => result.current.scan());

      expect(readReceipt).not.toHaveBeenCalled();
      expect(useReceiptDraftStore.getState().draft?.parsed).toBeUndefined();
    });

    describe("with the phone's model", () => {
      const MODEL_LABELS: ReceiptLineLabels = {
        storeName: 'WALMART',
        lines: [
          { line: 0, label: 'header' },
          { line: 1, label: 'item', product: 'GV WHOLE MILK' },
        ],
      };
      beforeEach(() => {
        scannedOnePage();
        availability.mockResolvedValue('available');
        labelLines.mockResolvedValue(MODEL_LABELS);
        readReceipt.mockReturnValue(missesItsTotal);
        checkReading.mockReturnValue(missesItsTotal);
      });

      it("saves the rules' reading without waiting for the model", async () => {
        readReceipt.mockReturnValue(addsUp);
        labelLines.mockReturnValue(new Promise(() => {}));
        // The model's unanswered wait stays on a fake clock, never run.
        jest.useFakeTimers();
        const { result } = renderScan(true, true, true);

        await settledInAct(() => result.current.scan());

        expect(availability).toHaveBeenCalled();
        expect(result.current.status).toBe('saved');
        expect(useReceiptDraftStore.getState().draft).toMatchObject({
          parsedBy: 'device',
          parsed: { merchant: 'WALMART' },
        });
        expect(checkReading).not.toHaveBeenCalled();
      });

      it("keeps the model's reading when only it adds up, held to the rules' check", async () => {
        checkReading.mockReturnValue(addsUp);
        const { result } = renderScan(true, true, true);

        await settledInAct(() => result.current.scan());

        expect(labelLines).toHaveBeenCalledWith([
          'WALMART',
          'GV WHOLE MILK  3.48 N',
        ]);
        expect(checkReading).toHaveBeenCalledWith(
          expect.objectContaining({
            merchant: { name: 'WALMART', storeNumber: null, address: null },
            lines: expect.arrayContaining([
              expect.objectContaining({
                kind: 'ITEM',
                product: 'GV WHOLE MILK',
                amount: 3.48,
              }),
            ]),
          }),
          ['WALMART\nGV WHOLE MILK  3.48 N'],
        );
        expect(result.current.status).toBe('saved');
        expect(useReceiptDraftStore.getState().draft).toMatchObject({
          parsedBy: 'device',
          printedStore: { name: 'WALMART', storeNumber: '5260' },
        });
      });

      it('leaves the receipt to the server when neither reading adds up', async () => {
        const { result } = renderScan(true, true, true);

        await settledInAct(() => result.current.scan());

        expect(checkReading).toHaveBeenCalled();
        expect(result.current.status).toBe('saved');
        const draft = useReceiptDraftStore.getState().draft;
        expect(draft?.pages).toEqual(['WALMART\nGV WHOLE MILK  3.48 N']);
        expect(draft?.parsed).toBeUndefined();
      });

      it('keeps the plain text when the model fails', async () => {
        labelLines.mockRejectedValue(new Error('model busy'));
        const reportError = jest.spyOn(errorService, 'reportError');
        const { result } = renderScan(true, true, true);

        await settledInAct(() => result.current.scan());

        expect(result.current.status).toBe('saved');
        expect(useReceiptDraftStore.getState().draft?.parsed).toBeUndefined();
        expect(reportError).toHaveBeenCalledWith(expect.any(Error), {
          operation: 'Label receipt lines on device',
        });
        reportError.mockRestore();
      });

      it('stops waiting for a model that does not answer', async () => {
        labelLines.mockReturnValue(new Promise(() => {}));
        jest.useFakeTimers();
        const { result } = renderScan(true, true, true);

        const scanning = result.current.scan();
        await act(async () => {
          await jest.advanceTimersByTimeAsync(LABELLING_TIMEOUT_MS);
          await scanning;
        });

        expect(result.current.status).toBe('saved');
        expect(useReceiptDraftStore.getState().draft?.parsed).toBeUndefined();
      });

      it('reads by the rules alone, never asking for the model, with the model off', async () => {
        const { result } = renderScan(true, true);

        await settledInAct(() => result.current.scan());

        expect(readReceipt).toHaveBeenCalled();
        expect(availability).not.toHaveBeenCalled();
        expect(labelLines).not.toHaveBeenCalled();
        expect(result.current.status).toBe('saved');
      });

      it('reads by the rules alone on a phone without a model', async () => {
        availability.mockResolvedValue('unavailable');
        const { result } = renderScan(true, true, true);

        await settledInAct(() => result.current.scan());

        expect(readReceipt).toHaveBeenCalled();
        expect(labelLines).not.toHaveBeenCalled();
        expect(useReceiptDraftStore.getState().draft?.parsed).toBeUndefined();
      });

      it('asks neither reader with reading on the phone off', async () => {
        const { result } = renderScan(true, false, true);

        await settledInAct(() => result.current.scan());

        expect(readReceipt).not.toHaveBeenCalled();
        expect(availability).not.toHaveBeenCalled();
        expect(result.current.status).toBe('saved');
      });
    });

    describe('with photo consent', () => {
      beforeEach(() => {
        consent = SAID_YES;
        scannedOnePage();
        preparePhotos.mockResolvedValue(prepared);
        maskPhotos.mockImplementation(async photos =>
          photos.map(({ uri }) => ({ uri, fileSize: 900 })),
        );
      });

      it('uploads nothing for a reading that adds up, and deletes the prepared photos', async () => {
        readReceipt.mockReturnValue(addsUp);
        const { result } = renderScan(true, true);

        await settledInAct(() => result.current.scan());

        expect(storage.posted).not.toHaveBeenCalled();
        expect(maskPhotos).not.toHaveBeenCalled();
        expect(deletePhotos).toHaveBeenCalledWith(['file:///prepared-0.jpg']);
        const draft = useReceiptDraftStore.getState().draft;
        expect(draft?.photoKeys).toBeUndefined();
        expect(draft?.parsedBy).toBe('device');
        expect(result.current.status).toBe('saved');
      });

      it('sends the photos of a receipt the phone could not read', async () => {
        readReceipt.mockReturnValue(missesItsTotal);
        const { result } = renderScan(true, true);

        await settledInAct(() => result.current.scan());

        expect(storage.posted).toHaveBeenCalledTimes(1);
        const draft = useReceiptDraftStore.getState().draft;
        expect(draft?.photoKeys).toEqual(['receipt-photos/u1/p-0.jpg']);
        expect(draft?.hasMaskedPhotos).toBe(true);
        expect(draft?.parsed).toBeUndefined();
        expect(result.current.status).toBe('saved');
      });

      it('still gives way to the text when the photos take too long to go up', async () => {
        readReceipt.mockReturnValue(missesItsTotal);
        storage.answersNext('held');
        jest.useFakeTimers();
        const { result } = renderScan(true, true);

        const scanning = result.current.scan();
        await act(async () => {
          await jest.advanceTimersByTimeAsync(PHOTO_SEND_LIMIT_MS);
          await scanning;
        });

        expect(Telemetry.increment).toHaveBeenCalledWith(
          'receipt_photo_send_timeouts_total',
        );
        expect(
          useReceiptDraftStore.getState().draft?.photoKeys,
        ).toBeUndefined();
        expect(result.current.status).toBe('saved');
      });
    });
  });

  describe('without a document scanner', () => {
    beforeEach(() => {
      scanDocument.mockRejectedValue(
        new Error('Document scanning is not supported on this device'),
      );
    });

    it('offers a photo instead of failing', async () => {
      const { result } = renderScan();

      await settledInAct(() => result.current.scan());

      expect(result.current.status).toBe('scannerUnavailable');
      expect(recognizeAndDelete).not.toHaveBeenCalled();
      expect(counted('receipt_scan_started')).toEqual([]);
    });

    it('reads a photo taken with the camera like a scanned page', async () => {
      jest
        .mocked(launchCamera)
        .mockResolvedValue(picked('file:///cache/photo.jpg'));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      const { result } = renderScan();
      await settledInAct(() => result.current.scan());

      await settledInAct(() => result.current.takePhoto());

      expect(recognizeAndDelete).toHaveBeenCalledWith([
        'file:///cache/photo.jpg',
      ]);
      expect(result.current.status).toBe('saved');
      expect(useReceiptDraftStore.getState().draft?.pages).toEqual([
        'WALMART\nGV WHOLE MILK  3.48 N',
      ]);
      expect(counted('receipt_scan_started')).toEqual([{ via: 'camera' }]);
    });

    it('reads a chosen photo too, and stays put when none is chosen', async () => {
      jest
        .mocked(launchImageLibrary)
        .mockResolvedValueOnce({ didCancel: true });
      const { result } = renderScan();
      await settledInAct(() => result.current.scan());

      await settledInAct(() => result.current.pickPhoto());
      expect(result.current.status).toBe('scannerUnavailable');
      expect(recognizeAndDelete).not.toHaveBeenCalled();

      jest
        .mocked(launchImageLibrary)
        .mockResolvedValueOnce(picked('file:///cache/chosen.jpg'));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      await settledInAct(() => result.current.pickPhoto());

      expect(recognizeAndDelete).toHaveBeenCalledWith([
        'file:///cache/chosen.jpg',
      ]);
      expect(result.current.status).toBe('saved');
      // The library keeps its photo; only the picker's copy was deleted.
      expect(result.current.pickedFromLibrary).toBe(true);
      expect(counted('receipt_scan_started').at(-1)).toEqual({
        via: 'library',
      });
    });

    it('says nothing of the library for a photo taken with the camera', async () => {
      jest
        .mocked(launchCamera)
        .mockResolvedValueOnce(picked('file:///cache/taken.jpg'));
      recognizeAndDelete.mockResolvedValue(RECEIPT);
      const { result } = renderScan();
      await settledInAct(() => result.current.scan());

      await settledInAct(() => result.current.takePhoto());

      expect(result.current.status).toBe('saved');
      expect(result.current.pickedFromLibrary).toBe(false);
    });
  });
});
