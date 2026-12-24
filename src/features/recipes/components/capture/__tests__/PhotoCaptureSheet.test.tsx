import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { TextRecognition } from '#native/TextRecognition';
import { CreateImageUploadUrlDocument } from '#operations/image/imageUpload.generated';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { useRecipeCapture } from '#features/recipes/hooks/useRecipeCapture';
import { CreateRecipeCaptureDocument } from '#features/recipes/hooks/useRecipeCapture.generated';
import { PhotoCaptureSheet } from '../PhotoCaptureSheet';

const t = translateIn('recipes');

jest.mock('#native/TextRecognition', () => ({
  TextRecognition: {
    preparePhotos: jest.fn(),
    deletePhotos: jest.fn(() => Promise.resolve()),
  },
}));

const mockStart = jest.fn();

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
  mockStart.mockResolvedValue({ kind: 'started' });
  jest
    .mocked(TextRecognition.preparePhotos)
    .mockImplementation(uris =>
      Promise.resolve(
        uris.map(uri => ({ uri: `prepared-${uri}`, fileSize: 100 })),
      ),
    );
  server = presigning();
  storage = new ObjectStorage();
});

afterEach(() => {
  storage.restore();
});

const renderSheet = () => {
  const onDismiss = jest.fn();
  renderOnDevice(
    <PhotoCaptureSheet
      visible
      onSend={mockStart}
      sending={false}
      onDismiss={onDismiss}
    />,
    { link: server.link },
  );
  return onDismiss;
};
const sendButton = () => screen.getByTestId(recipesTestIDs.captureSend);

/** The person picks these pages from the library. */
const choose = async (...uris: string[]) => {
  jest.mocked(launchImageLibrary).mockResolvedValueOnce({
    assets: uris.map(uri => ({
      uri,
      type: 'image/jpeg',
      fileName: 'page.jpg',
      fileSize: 900,
    })),
  });
  fireEvent.press(screen.getByTestId(recipesTestIDs.captureChoosePhotos));
  await act(async () => {
    await jest.mocked(launchImageLibrary).mock.results.at(-1)?.value;
  });
};

/** Sends, and waits for the pages' upload. */
const send = async (pages: number) => {
  fireEvent.press(sendButton());
  await server.answered(CreateImageUploadUrlDocument, pages);
};

/** Waits for the send the sheet handed over to settle. */
const handedOver = () =>
  act(async () => {
    await mockStart.mock.results.at(-1)?.value;
  });

// Wired as the screen wires it: the sheet sends through the capture hook.
const SheetSendingACapture = ({ onDismiss }: { onDismiss: () => void }) => {
  const { start, sending } = useRecipeCapture();
  return (
    <PhotoCaptureSheet
      visible
      onSend={start}
      sending={sending}
      onDismiss={onDismiss}
    />
  );
};

describe('PhotoCaptureSheet', () => {
  it('says a page is needed, and sends nothing, before one is added', async () => {
    renderSheet();

    fireEvent.press(sendButton());
    // What a send would start resolves without a timer.
    await act(async () => undefined);

    expect(screen.getByText(t('recipes.capturePhotosRequired'))).toBeTruthy();
    expect(storage.posted).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('sends the uploaded pages as one capture and closes', async () => {
    const onDismiss = renderSheet();
    await choose('p1', 'p2');

    await send(2);
    await handedOver();

    expect(storage.posted).toHaveBeenCalledTimes(2);
    expect(onDismiss).toHaveBeenCalled();
    expect(mockStart).toHaveBeenCalledWith({
      source: 'photo',
      photoKeys: ['key-1', 'key-2'],
    });
  });

  it('says the photos did not upload, keeping them', async () => {
    renderSheet();
    await choose('p1');
    storage.answersNext(400);

    await send(1);

    expect(
      screen.getByText(
        "The photos didn't upload. Check your connection and try again.",
      ),
    ).toBeTruthy();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('adds no page past the third', async () => {
    renderSheet();
    await choose('p1', 'p2', 'p3');

    expect(
      screen.getByTestId(recipesTestIDs.captureChoosePhotos).props
        .accessibilityState,
    ).toMatchObject({ disabled: true });
  });

  it('says a plan is needed when the server refuses for one, staying open', async () => {
    server.fails(
      CreateRecipeCaptureDocument,
      aRefusal(TopLevelErrorCode.PremiumRequired, {
        feature: 'RECIPE_CAPTURE_PHOTO',
        plan: 'PREMIUM',
      }),
    );
    const onDismiss = jest.fn();
    renderOnDevice(<SheetSendingACapture onDismiss={onDismiss} />, {
      link: server.link,
    });
    await choose('p1');

    await send(1);
    await server.answered(CreateRecipeCaptureDocument);

    expect(screen.getByText('This needs a Premium plan.')).toBeTruthy();
    expect(server.requestsFor(CreateRecipeCaptureDocument)).toHaveLength(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
