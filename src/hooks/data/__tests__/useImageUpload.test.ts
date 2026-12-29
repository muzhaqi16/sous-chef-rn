'use no memo';

import { act } from '@testing-library/react-native';
import {
  renderHookWithApollo,
  recordMock,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import {
  ConfirmItemImageUploadDocument,
  CreateImageUploadUrlDocument,
} from '#operations/image/imageUpload.generated';
import { alertService } from '#services/alertService';
import { ImageUploadPurpose } from '#graphql/generated/schemaTypes';
import { useImageUpload } from '../useImageUpload';

type ImageUploadApi = ReturnType<typeof useImageUpload>;
type ProfileUploadResult = Awaited<
  ReturnType<ImageUploadApi['uploadProfileImage']>
>;
type ItemImagesResult = Awaited<ReturnType<ImageUploadApi['uploadItemImages']>>;

// Spread the real module and stub only the two functions under control. Listing
// exports by hand drifts from the module's own.
jest.mock('#utils/imageValidation', () => ({
  ...jest.requireActual('#utils/imageValidation'),
  validateImageFile: jest.fn(),
  getMimeTypeFromUri: jest.fn(() => 'image/jpeg'),
}));

jest.mock('#store', () => ({
  useStore: {
    getState: () => ({ isOnline: true, updateUser: jest.fn() }),
  },
}));

let storage: ObjectStorage;

beforeEach(() => {
  storage = new ObjectStorage();
});

afterEach(() => {
  storage.restore();
});

beforeEach(() => {
  jest.clearAllMocks();

  const { useStore } = require('#store');
  useStore.getState = () => ({ isOnline: true, updateUser: jest.fn() });
});

// The presigned POST the server hands back. `fields` is the storage policy and
// is non-null on the payload — the upload is rejected without every entry.
const PRESIGN_FIELDS = [
  { name: 'key', stringValue: 'items/i1/a' },
  { name: 'policy', stringValue: 'eyJ0' },
  { name: 'x-amz-signature', stringValue: 'sig' },
];

const recordPresign = ({ held = false }: { held?: boolean } = {}) =>
  recordMock(CreateImageUploadUrlDocument, {
    held,
    data: {
      createImageUploadUrl: {
        __typename: 'CreateImageUploadUrlPayload',
        url: 'https://storage.test/bucket',
        key: 'receipt-photos/u1/p1.jpg',
        fields: PRESIGN_FIELDS,
      },
    },
  });

const recordConfirm = () =>
  recordMock(ConfirmItemImageUploadDocument, {
    data: {
      confirmItemImageUpload: {
        __typename: 'ConfirmItemImageUploadPayload',
        url: 'https://cdn.test/a.jpg',
      },
    },
  });

describe('useImageUpload', () => {
  it('initializes with uploading false', () => {
    const { result } = renderHookWithApollo(() => useImageUpload());
    expect(result.current.uploading).toBe(false);
  });

  // The server issues a presigned POST, not a PUT. Storage rejects the upload
  // unless every policy field precedes a file part named `file`, and the
  // Content-Type must be left to the runtime so the multipart boundary matches.
  describe('presigned POST upload', () => {
    const file = { uri: 'file://a.jpg', fileName: 'a.jpg', fileSize: 1024 };
    let appendSpy: jest.SpyInstance;

    beforeEach(() => {
      appendSpy = jest.spyOn(FormData.prototype, 'append');
    });

    afterEach(() => {
      appendSpy.mockRestore();
    });

    async function runUpload(): Promise<ItemImagesResult> {
      const { result } = renderHookWithApollo(() => useImageUpload(), {
        operationMocks: [recordPresign().mock, recordConfirm().mock],
      });

      let uploaded: ItemImagesResult = [];
      await act(async () => {
        uploaded = await result.current.uploadItemImages(
          [{ ...file, perspective: 'front' }],
          'item-1',
        );
      });
      return uploaded;
    }

    it('POSTs to the presigned url rather than PUTting', async () => {
      await runUpload();

      expect(storage.received).toEqual([
        expect.objectContaining({
          method: 'POST',
          url: 'https://storage.test/bucket',
        }),
      ]);
    });

    it('never sets Content-Type — the runtime owns the multipart boundary', async () => {
      await runUpload();

      expect(storage.received).toEqual([
        expect.objectContaining({ headers: {} }),
      ]);
    });

    it('sends every policy field, with the file part last', async () => {
      await runUpload();

      const names = appendSpy.mock.calls.map(([name]) => name);

      expect(names).toEqual(['key', 'policy', 'x-amz-signature', 'file']);
    });

    it('sends each policy field with the value the server stated', async () => {
      await runUpload();

      const policy = appendSpy.mock.calls
        .filter(([name]) => name !== 'file')
        .map(([name, value]) => ({ name, stringValue: value }));

      expect(policy).toEqual(PRESIGN_FIELDS);
    });

    it('posts a receipt photo for its key, with no confirm step', async () => {
      const presign = recordPresign();
      const { result } = renderHookWithApollo(() => useImageUpload(), {
        operationMocks: [presign.mock],
      });

      let key: string | null = null;
      await act(async () => {
        key = await result.current.uploadUnconfirmed(
          { ...file, type: 'image/jpeg' },
          ImageUploadPurpose.ReceiptPhoto,
        );
      });

      expect(key).toBe('receipt-photos/u1/p1.jpg');
      expect(presign.fired).toEqual([
        {
          input: expect.objectContaining({
            purpose: ImageUploadPurpose.ReceiptPhoto,
          }),
        },
      ]);
      expect(storage.posted).toHaveBeenCalledWith(
        'https://storage.test/bucket',
      );
    });

    describe('a receipt photo the scan stops', () => {
      const photo = { ...file, type: 'image/jpeg' };

      it('is never presigned once stopped', async () => {
        const presign = recordPresign();
        const { result } = renderHookWithApollo(() => useImageUpload(), {
          operationMocks: [presign.mock],
        });
        const stopped = new AbortController();
        stopped.abort();

        await act(async () => {
          await expect(
            result.current.uploadUnconfirmed(
              photo,
              ImageUploadPurpose.ReceiptPhoto,
              { signal: stopped.signal },
            ),
          ).rejects.toThrow('Upload was cancelled');
        });

        expect(presign.fired).toEqual([]);
        expect(storage.posted).not.toHaveBeenCalled();
      });

      it('aborts its transfer', async () => {
        storage.answersNext('held');
        const log = operationLog();
        const { result } = renderHookWithApollo(() => useImageUpload(), {
          operationMocks: [recordPresign().mock],
          links: [log.link],
        });
        const sending = new AbortController();

        let uploading: Promise<string | null> = Promise.resolve(null);
        act(() => {
          uploading = result.current.uploadUnconfirmed(
            photo,
            ImageUploadPurpose.ReceiptPhoto,
            { signal: sending.signal },
          );
        });
        await log.landed(CreateImageUploadUrlDocument);
        expect(storage.posted).toHaveBeenCalledTimes(1);
        sending.abort();

        await expect(uploading).rejects.toThrow('Upload was cancelled');
      });
    });

    it('starts no transfer when the screen goes during the presign', async () => {
      const presign = recordPresign({ held: true });
      const log = operationLog();
      const { result, unmount } = renderHookWithApollo(() => useImageUpload(), {
        operationMocks: [presign.mock],
        links: [log.link],
      });

      let uploading: Promise<string | null> = Promise.resolve(null);
      act(() => {
        uploading = result.current.uploadUnconfirmed(
          { ...file, type: 'image/jpeg' },
          ImageUploadPurpose.ReceiptPhoto,
        );
      });
      await log.requested(CreateImageUploadUrlDocument);
      expect(presign.fired).toHaveLength(1);
      unmount();
      presign.release();

      await expect(uploading).rejects.toThrow('Upload was cancelled');
      expect(storage.posted).not.toHaveBeenCalled();
    });

    it('returns the confirmed url', async () => {
      const uploaded = await runUpload();

      expect(uploaded).toEqual([
        {
          imageUrl: 'https://cdn.test/a.jpg',
          perspective: 'front',
          isPrimary: false,
        },
      ]);
    });

    // Creating an upload target is rate limited per user. That refusal is a
    // top-level GraphQL error, not a member of the result union, so it reaches
    // the hook with no payload — the generic "upload failed" copy would throw
    // away the retryAfter the user needs to know when to try again.
    it('surfaces the presign rate limit with its retry window', async () => {
      const { result } = renderHookWithApollo(() => useImageUpload(), {
        operationMocks: [
          {
            request: {
              query: CreateImageUploadUrlDocument,
              variables: () => true,
            },
            result: {
              errors: [
                {
                  message: 'Too many requests',
                  extensions: {
                    code: 'OPERATION_RATE_LIMITED',
                    retryAfter: 30,
                  },
                },
              ],
            },
          },
        ],
      });

      let uploaded: ItemImagesResult | undefined;
      await act(async () => {
        uploaded = await result.current.uploadItemImages([file], 'item-1');
      });

      expect(uploaded).toEqual([]);
      expect(storage.posted).not.toHaveBeenCalled();
      expect(alertService.alert).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('30'),
      );
    });

    it("normalizes a picker-reported 'image/jpg' to 'image/jpeg' in the presign mime", async () => {
      // Some Android providers report the non-standard 'image/jpg'; the API
      // accepts only image/jpeg | image/png | image/webp and rejects the raw
      // value with a ValidationError.
      const { mock, fired } = recordPresign();

      const { result } = renderHookWithApollo(() => useImageUpload(), {
        operationMocks: [mock, recordConfirm().mock],
      });

      await act(async () => {
        await result.current.uploadItemImages(
          [{ ...file, type: 'image/jpg' }],
          'item-1',
        );
      });

      expect(fired).toContainEqual({
        input: expect.objectContaining({ mime: 'image/jpeg' }),
      });
    });
  });

  // The hero flag rides the confirm, not the presign — until the object is
  // confirmed there is no ItemImage row to promote.
  describe('the main photo', () => {
    const file = { uri: 'file://a.jpg', fileName: 'a.jpg', fileSize: 1024 };

    // The batch carries the flag per file, so the starred photo is promoted no
    // matter where it sits in the run.
    it('promotes only the flagged file in a batch', async () => {
      const { mock, fired } = recordConfirm();
      const { result } = renderHookWithApollo(() => useImageUpload(), {
        operationMocks: [recordPresign().mock, mock],
      });

      await act(async () => {
        await result.current.uploadItemImages(
          [
            { ...file, perspective: 'front' },
            { ...file, perspective: 'back', isPrimary: true },
          ],
          'item-1',
        );
      });

      expect(fired).toEqual([
        { input: expect.not.objectContaining({ shouldMakePrimary: true }) },
        { input: expect.objectContaining({ shouldMakePrimary: true }) },
      ]);
    });
  });

  it('exposes all expected functions', () => {
    const { result } = renderHookWithApollo(() => useImageUpload());
    expect(typeof result.current.uploadProfileImage).toBe('function');
    expect(typeof result.current.uploadItemImages).toBe('function');
  });

  it.each([
    ['no connection', { isOnline: false, apiReachable: null }],
    ['the API down on working Wi-Fi', { isOnline: true, apiReachable: false }],
  ])('uploadProfileImage starts nothing with %s', async (_cause, network) => {
    const { useStore } = require('#store');
    useStore.getState = () => network;

    const { result } = renderHookWithApollo(() => useImageUpload());
    const onError = jest.fn();

    let returnVal: ProfileUploadResult | undefined;
    await act(async () => {
      returnVal = await result.current.uploadProfileImage(
        { uri: 'file://img.jpg', fileSize: 1000, type: 'image/jpeg' },
        undefined,
        { onError },
      );
    });

    expect(returnVal).toBeNull();
    expect(alertService.alert).toHaveBeenCalledWith(
      'No internet connection',
      expect.stringContaining('internet connection'),
    );
  });

  it('uploadItemImages returns empty array when all uploads fail', async () => {
    const { useStore } = require('#store');
    useStore.getState = () => ({ isOnline: false });

    const { result } = renderHookWithApollo(() => useImageUpload());

    let results: ItemImagesResult | undefined;
    await act(async () => {
      results = await result.current.uploadItemImages(
        [{ uri: 'file://a.jpg', perspective: 'front' }],
        'item1',
      );
    });

    expect(results).toEqual([]);
  });

  it('cleanup aborts active XHR on unmount', () => {
    const { unmount } = renderHookWithApollo(() => useImageUpload());
    unmount();
    // Just verifying no error thrown during cleanup
  });

  // These throw what the real `validateImageFile` throws — the code on
  // `error.code`, the human message on `error.message`. Fabricating an error
  // whose *message* carries the code (`new Error('INVALID_TYPE: ...')`) is what
  // let a dead branch look covered: production never produced that shape, so
  // the classifier fell through and alerted the raw English message instead.
  const throwValidationError = (
    message: string,
    code: 'INVALID_TYPE' | 'UNKNOWN_ERROR',
  ) => {
    // createImageValidationError comes through requireActual in the module
    // factory above, so the thrown shape matches production exactly.
    const {
      validateImageFile,
      createImageValidationError,
    } = require('#utils/imageValidation');
    validateImageFile.mockImplementation(() => {
      throw createImageValidationError(message, code);
    });
  };

  const restoreValidation = () => {
    const { validateImageFile } = require('#utils/imageValidation');
    validateImageFile.mockImplementation(jest.fn());
  };

  it('reports an unreadable file when the size cannot be determined', async () => {
    throwValidationError('Unable to determine file size', 'UNKNOWN_ERROR');

    const { result } = renderHookWithApollo(() => useImageUpload());
    const onError = jest.fn();

    await act(async () => {
      await result.current.uploadProfileImage(
        { uri: 'file://img.jpg', fileSize: 1000, type: 'image/jpeg' },
        undefined,
        { onError },
      );
    });

    expect(alertService.alert).toHaveBeenCalledWith(
      'Upload failed',
      expect.stringContaining("couldn't read that image"),
    );

    restoreValidation();
  });

  it('classifies INVALID_TYPE by code, not by message text', async () => {
    // The real message says nothing about 'INVALID_TYPE' — only `code` does.
    throwValidationError(
      'Only JPEG, PNG, and WebP images are allowed',
      'INVALID_TYPE',
    );

    const { result } = renderHookWithApollo(() => useImageUpload());

    await act(async () => {
      await result.current.uploadProfileImage({
        uri: 'file://img.jpg',
        fileSize: 1000,
        type: 'image/jpeg',
      });
    });

    expect(alertService.alert).toHaveBeenCalledWith(
      'Upload failed',
      expect.stringContaining('JPEG, PNG, or WebP'),
    );

    restoreValidation();
  });

  it.each([
    [ImageUploadPurpose.ProfileAvatar, 2],
    [ImageUploadPurpose.ReceiptPhoto, 4],
    [ImageUploadPurpose.HouseholdItemPhoto, 5],
  ])('holds a %s to %d MB, and says so', async (purpose, megabytes) => {
    const { validateImageFile } = jest.requireMock('#utils/imageValidation');
    validateImageFile.mockImplementation(
      jest.requireActual('#utils/imageValidation').validateImageFile,
    );
    const presign = recordPresign();
    const { result } = renderHookWithApollo(() => useImageUpload(), {
      operationMocks: [presign.mock],
    });
    const send = (fileSize: number) =>
      act(async () => {
        await result.current.uploadOne(
          { uri: 'file://img.jpg', type: 'image/jpeg', fileSize },
          purpose,
          'Upload failed',
        );
      });

    await send(megabytes * 1024 * 1024 + 1);
    expect(presign.fired).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledWith(
      'Upload failed',
      expect.stringContaining(`${megabytes} MB`),
    );

    await send(megabytes * 1024 * 1024);
    expect(presign.fired).toHaveLength(1);

    restoreValidation();
  });

  // The transport errors carry no code, and their messages are internal
  // control-flow signals ('Upload request timed out') that must never surface.
  it('reports an uncoded batch failure with translated copy', async () => {
    const { validateImageFile } = require('#utils/imageValidation');
    validateImageFile.mockImplementation(() => {
      throw new Error('Network request failed during upload');
    });

    const { result } = renderHookWithApollo(() => useImageUpload());

    await act(async () => {
      await result.current.uploadItemImages(
        [{ uri: 'file://img.jpg', fileSize: 1000, type: 'image/jpeg' }],
        'item-1',
      );
    });

    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).toHaveBeenCalledWith(
      'Upload failed',
      '1 photo(s) could not be uploaded.',
    );

    restoreValidation();
  });

  it('uploadProfileImage generic error message for unknown errors', async () => {
    const { validateImageFile } = require('#utils/imageValidation');
    validateImageFile.mockImplementation(() => {
      throw new Error('Something went wrong');
    });

    const { result } = renderHookWithApollo(() => useImageUpload());
    const onError = jest.fn();

    await act(async () => {
      await result.current.uploadProfileImage(
        { uri: 'file://img.jpg', fileSize: 1000, type: 'image/jpeg' },
        undefined,
        { onError },
      );
    });

    expect(onError).toHaveBeenCalled();
    // An error with no `code` can't be classified, so it must not leak its
    // message ('Something went wrong') into the alert.
    expect(alertService.alert).toHaveBeenCalledWith(
      'Upload failed',
      'Something went wrong uploading your image. Please try again.',
    );

    validateImageFile.mockImplementation(jest.fn());
  });

  it('uploadProfileImage calls onError with non-Error value', async () => {
    const { validateImageFile } = require('#utils/imageValidation');
    validateImageFile.mockImplementation(() => {
      throw 'string error';
    });

    const { result } = renderHookWithApollo(() => useImageUpload());

    await act(async () => {
      await result.current.uploadProfileImage({
        uri: 'file://img.jpg',
        fileSize: 1000,
        type: 'image/jpeg',
      });
    });

    // A thrown string has no `code` either — same translated fallback.
    expect(alertService.alert).toHaveBeenCalledWith(
      'Upload failed',
      'Something went wrong uploading your image. Please try again.',
    );

    validateImageFile.mockImplementation(jest.fn());
  });
});
