import { act } from '@testing-library/react-native';
import DocumentScanner from 'react-native-document-scanner-plugin';
import { launchImageLibrary } from 'react-native-image-picker';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { ImageUploadPurpose } from '#graphql/generated/schemaTypes';
import { TextRecognition } from '#native/TextRecognition';
import { CreateImageUploadUrlDocument } from '#operations/image/imageUpload.generated';
import { MAX_CAPTURE_PHOTOS } from '#features/recipes/domain/recipeLimits';
import { useCapturePhotos } from '../useCapturePhotos';

jest.mock('#native/TextRecognition', () => ({
  TextRecognition: {
    preparePhotos: jest.fn(),
    deletePhotos: jest.fn(() => Promise.resolve()),
  },
}));

const scanned = (...uris: string[]) =>
  jest.mocked(DocumentScanner.scanDocument).mockResolvedValueOnce({
    status: 'success',
    scannedImages: uris,
  } as Awaited<ReturnType<typeof DocumentScanner.scanDocument>>);

/** Photos the library gives, as the picker answers them. */
const picked = (...uris: string[]) =>
  jest.mocked(launchImageLibrary).mockResolvedValueOnce({
    assets: uris.map(uri => ({
      uri,
      type: 'image/jpeg',
      fileName: 'page.jpg',
      fileSize: 900,
    })),
  });

/** The API presigns each page in turn: the n-th goes up as `key-<n>`. */
const presigning = () => {
  let presigned = 0;
  return new EdgeServer().answersFrom(CreateImageUploadUrlDocument, () => ({
    createImageUploadUrl: {
      __typename: 'CreateImageUploadUrlPayload',
      url: 'https://storage.example/recipes',
      key: `key-${++presigned}`,
      fields: [],
    },
  }));
};

let server: EdgeServer;
let storage: ObjectStorage;

beforeEach(() => {
  jest.clearAllMocks();
  server = presigning();
  storage = new ObjectStorage();
});

afterEach(() => storage.restore());

const renderCapture = () =>
  renderHookOnDevice(() => useCapturePhotos(), { link: server.link });

describe('useCapturePhotos', () => {
  it('keeps at most three pages, deleting the rest', async () => {
    scanned('p1', 'p2');
    picked('p3', 'p4');
    const { result } = renderCapture();

    await act(async () => {
      await result.current.scan();
    });
    await act(async () => {
      await result.current.choose();
    });

    expect(result.current.pages).toEqual(['p1', 'p2', 'p3']);
    expect(result.current.canAddPage).toBe(false);
    expect(TextRecognition.deletePhotos).toHaveBeenCalledWith(['p4']);
    expect(MAX_CAPTURE_PHOTOS).toBe(3);
  });

  it('falls back to the library where no scanner exists', async () => {
    jest
      .mocked(DocumentScanner.scanDocument)
      .mockRejectedValueOnce(new Error('no scanner'));
    const { result } = renderCapture();

    await act(async () => {
      await result.current.scan();
    });

    expect(result.current.scannerUnavailable).toBe(true);
  });

  it('uploads each prepared page as a recipe photo, then deletes the prepared files', async () => {
    scanned('p1', 'p2');
    jest.mocked(TextRecognition.preparePhotos).mockResolvedValueOnce([
      { uri: 'prepared-1', fileSize: 100 },
      { uri: 'prepared-2', fileSize: 120 },
    ]);
    const { result } = renderCapture();
    await act(async () => {
      await result.current.scan();
    });

    let keys: string[] | null = null;
    await act(async () => {
      keys = await result.current.upload();
    });

    expect(keys).toEqual(['key-1', 'key-2']);
    expect(TextRecognition.preparePhotos).toHaveBeenCalledWith(['p1', 'p2'], {
      keepPages: true,
    });
    expect(server.requestsFor(CreateImageUploadUrlDocument)).toEqual([
      {
        input: { mime: 'image/jpeg', purpose: ImageUploadPurpose.RecipePhoto },
      },
      {
        input: { mime: 'image/jpeg', purpose: ImageUploadPurpose.RecipePhoto },
      },
    ]);
    expect(storage.posted).toHaveBeenCalledTimes(2);
    expect(TextRecognition.deletePhotos).toHaveBeenCalledWith([
      'prepared-1',
      'prepared-2',
    ]);
  });

  it('keeps the pages for another try when one does not go up', async () => {
    scanned('p1');
    jest
      .mocked(TextRecognition.preparePhotos)
      .mockResolvedValueOnce([{ uri: 'prepared-1', fileSize: 100 }]);
    storage.answersNext(400);
    const { result } = renderCapture();
    await act(async () => {
      await result.current.scan();
    });

    let keys: string[] | null = [];
    await act(async () => {
      keys = await result.current.upload();
    });

    expect(keys).toBeNull();
    expect(result.current.pages).toEqual(['p1']);
  });

  it('deletes every page when discarded', async () => {
    scanned('p1', 'p2');
    const { result } = renderCapture();
    await act(async () => {
      await result.current.scan();
    });

    act(() => {
      result.current.discard();
    });

    expect(TextRecognition.deletePhotos).toHaveBeenLastCalledWith(['p1', 'p2']);
    expect(result.current.pages).toEqual([]);
  });
});
