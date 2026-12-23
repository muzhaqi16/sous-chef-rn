'use no memo';

import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { CreateImageUploadUrlDocument } from '#operations/image/imageUpload.generated';
import {
  DeleteHomeItemPhotoDocument,
  UpdateHomeItemPhotoDocument,
} from '#features/catalog/hooks/useEntryPhoto.generated';
import { useEntryPhoto } from '#features/catalog/hooks/useEntryPhoto';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { alertService } from '#services/alertService';
import { ErrorCode, ImageUploadPurpose } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { EntryPhotoSheet } from '../EntryPhotoSheet';

const t = translateIn('catalog');

const TAKEN = {
  uri: 'file:///taken.jpg',
  type: 'image/jpeg',
  fileName: 'taken.jpg',
  fileSize: 120_000,
};
const CHOSEN = { ...TAKEN, uri: 'file:///chosen.jpg', fileName: 'chosen.jpg' };

/** A server that hands out an upload URL. */
const uploads = () =>
  new EdgeServer().answers(CreateImageUploadUrlDocument, {
    createImageUploadUrl: {
      __typename: 'CreateImageUploadUrlPayload',
      url: 'https://store.example/upload',
      key: 'uploads/key-1',
      fields: [],
    },
  });

/** A server that takes the upload and sets or clears the home's photo. */
const landing = () =>
  uploads()
    .answers(UpdateHomeItemPhotoDocument, {
      updateHomeItemPhoto: {
        __typename: 'HomeItemPhotoPayload',
        homeId: 'home-1',
        item: { id: 'item-1' },
      },
    })
    .answers(DeleteHomeItemPhotoDocument, {
      deleteHomeItemPhoto: {
        __typename: 'HomeItemPhotoPayload',
        homeId: 'home-1',
        item: { id: 'item-1' },
      },
    });

interface HostProps {
  onDismiss: () => void;
  hasHouseholdPhoto?: boolean;
  onPickItemPhoto?: () => void;
}

/** The sheet over its host's `useEntryPhoto`, as the pantry's detail hosts it. */
function HomePhotoSheet({
  onDismiss,
  hasHouseholdPhoto = false,
  onPickItemPhoto,
}: HostProps) {
  const entryPhoto = useEntryPhoto('home-1', 'item-1');
  return (
    <EntryPhotoSheet
      visible
      onDismiss={onDismiss}
      entryPhoto={entryPhoto}
      hasHouseholdPhoto={hasHouseholdPhoto}
      onPickItemPhoto={onPickItemPhoto}
    />
  );
}

const openSheet = (
  server: EdgeServer,
  props: Omit<HostProps, 'onDismiss'> = {},
) => {
  const onDismiss = jest.fn();
  renderOnDevice(<HomePhotoSheet onDismiss={onDismiss} {...props} />, {
    link: server.link,
  });
  return onDismiss;
};

let storage: ObjectStorage;

beforeEach(() => {
  jest.clearAllMocks();
  storage = new ObjectStorage();
  jest.mocked(launchCamera).mockResolvedValue({ assets: [TAKEN] });
  jest.mocked(launchImageLibrary).mockResolvedValue({ assets: [CHOSEN] });
});

afterEach(() => {
  storage.restore();
});

describe('EntryPhotoSheet', () => {
  it('says only the home sees the photo', () => {
    openSheet(new EdgeServer());

    expect(screen.getByText(t('entryPhoto.privacyNote'))).toBeOnTheScreen();
  });

  it("uploads a photo just taken for the home's item, sets it, then closes once it has landed", async () => {
    const server = landing();
    const onDismiss = openSheet(server);

    await userEvent
      .setup()
      .press(screen.getByTestId(catalogTestIDs.entryPhotoTake));
    await server.answered(UpdateHomeItemPhotoDocument);
    await act(async () => undefined);

    expect(server.requestsFor(CreateImageUploadUrlDocument)).toMatchObject([
      {
        input: {
          purpose: ImageUploadPurpose.HouseholdItemPhoto,
          homeId: 'home-1',
          itemId: 'item-1',
        },
      },
    ]);
    expect(storage.posted.mock.calls).toEqual([
      ['https://store.example/upload'],
    ]);
    expect(server.requestsFor(UpdateHomeItemPhotoDocument)).toEqual([
      {
        input: {
          homeId: 'home-1',
          itemId: 'item-1',
          uploadKey: 'uploads/key-1',
        },
      },
    ]);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  // The cancelled capture had long finished once the next photo has landed.
  it('sends only the photo chosen after a cancelled capture', async () => {
    jest.mocked(launchCamera).mockResolvedValue({ didCancel: true });
    const server = landing();
    openSheet(server);
    const user = userEvent.setup();

    await user.press(screen.getByTestId(catalogTestIDs.entryPhotoTake));
    await user.press(screen.getByTestId(catalogTestIDs.entryPhotoChoose));
    await server.answered(UpdateHomeItemPhotoDocument);

    expect(launchCamera).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(server.requestsFor(CreateImageUploadUrlDocument)).toHaveLength(1);
    expect(server.requestsFor(UpdateHomeItemPhotoDocument)).toEqual([
      {
        input: {
          homeId: 'home-1',
          itemId: 'item-1',
          uploadKey: 'uploads/key-1',
        },
      },
    ]);
  });

  it('stays open, and says so, when the photo is refused', async () => {
    const server = uploads().answers(UpdateHomeItemPhotoDocument, {
      updateHomeItemPhoto: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        message: 'Not a member',
      },
    });
    const onDismiss = openSheet(server);

    await userEvent
      .setup()
      .press(screen.getByTestId(catalogTestIDs.entryPhotoTake));
    await server.answered(UpdateHomeItemPhotoDocument);
    await act(async () => undefined);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('entryPhoto.failedTitle'),
      expect.any(String),
    );
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByTestId(catalogTestIDs.entryPhotoTake)).toBeOnTheScreen();
  });

  it('shows progress instead of the choices while the photo is saved', async () => {
    const server = landing().holds(UpdateHomeItemPhotoDocument);
    openSheet(server);

    await userEvent
      .setup()
      .press(screen.getByTestId(catalogTestIDs.entryPhotoTake));
    await server.receives(UpdateHomeItemPhotoDocument);

    expect(screen.getByText(t('entryPhoto.saving'))).toBeOnTheScreen();
    expect(
      screen.queryByTestId(catalogTestIDs.entryPhotoTake),
    ).not.toBeOnTheScreen();
  });

  it("offers the item's photos only when it has some", async () => {
    const onPickItemPhoto = jest.fn();
    openSheet(new EdgeServer(), { onPickItemPhoto });

    await userEvent
      .setup()
      .press(screen.getByTestId(catalogTestIDs.entryPhotoPickItemPhoto));

    expect(onPickItemPhoto).toHaveBeenCalledTimes(1);
  });

  it("hides the item's photos when there are none to pick", () => {
    openSheet(new EdgeServer());

    expect(
      screen.queryByTestId(catalogTestIDs.entryPhotoPickItemPhoto),
    ).not.toBeOnTheScreen();
  });

  it("gives the catalog photo back over the household's own, then closes", async () => {
    const server = landing();
    const onDismiss = openSheet(server, { hasHouseholdPhoto: true });

    await userEvent
      .setup()
      .press(screen.getByTestId(catalogTestIDs.entryPhotoUseCatalog));
    await server.answered(DeleteHomeItemPhotoDocument);
    await act(async () => undefined);

    expect(server.requestsFor(DeleteHomeItemPhotoDocument)).toEqual([
      { input: { homeId: 'home-1', itemId: 'item-1' } },
    ]);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('does not offer the catalog photo while it is already shown', () => {
    openSheet(new EdgeServer());

    expect(
      screen.queryByTestId(catalogTestIDs.entryPhotoUseCatalog),
    ).not.toBeOnTheScreen();
  });
});
