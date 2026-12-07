'use no memo';

import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { CreateImageUploadUrlDocument } from '#operations/image/imageUpload.generated';
import { UpdateHomeItemPhotoDocument } from '#features/catalog/hooks/useEntryPhoto.generated';
import { useEntryPhoto } from '#features/catalog/hooks/useEntryPhoto';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { t } from '#i18n';

const FILE = {
  uri: 'file:///photo.jpg',
  type: 'image/jpeg',
  fileName: 'photo.jpg',
  fileSize: 120_000,
};

const setsThePhoto = () =>
  new EdgeServer().answers(UpdateHomeItemPhotoDocument, {
    updateHomeItemPhoto: {
      __typename: 'HomeItemPhotoPayload',
      homeId: 'home-1',
      item: { id: 'item-1' },
    },
  });

const entryPhotoOver = (server: EdgeServer, homeId: string | null = 'home-1') =>
  renderHookOnDevice(() => useEntryPhoto(homeId, 'item-1'), {
    link: server.link,
  }).result;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useEntryPhoto', () => {
  it("picks one of the item's photos without uploading anything", async () => {
    const server = setsThePhoto();
    const result = entryPhotoOver(server);

    let landed = false;
    await act(async () => {
      landed = await result.current.pickItemPhoto('photo-2');
    });

    expect(landed).toBe(true);
    expect(server.requestsFor(CreateImageUploadUrlDocument)).toEqual([]);
    expect(server.requestsFor(UpdateHomeItemPhotoDocument)).toEqual([
      {
        input: { homeId: 'home-1', itemId: 'item-1', itemImageId: 'photo-2' },
      },
    ]);
  });

  it('says it needs a connection, and sends nothing, offline', async () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    const server = setsThePhoto();
    const result = entryPhotoOver(server);

    let landed = true;
    await act(async () => {
      landed = await result.current.setOwnPhoto(FILE);
    });

    expect(landed).toBe(false);
    expect(server.requestsFor(CreateImageUploadUrlDocument)).toEqual([]);
    expect(server.requestsFor(UpdateHomeItemPhotoDocument)).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('imageUpload.offlineTitle'),
      t('imageUpload.offlineBody'),
    );
  });

  it('does nothing without a home to set it for', async () => {
    const server = setsThePhoto();
    const result = entryPhotoOver(server, null);

    let landed = true;
    await act(async () => {
      landed = await result.current.pickItemPhoto('photo-2');
    });

    expect(landed).toBe(false);
    expect(server.requestsFor(UpdateHomeItemPhotoDocument)).toEqual([]);
  });
});
