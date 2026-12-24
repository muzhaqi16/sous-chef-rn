'use no memo';

import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { CreateImageUploadUrlDocument } from '#operations/image/imageUpload.generated';
import {
  DeleteHomeItemPhotoDocument,
  UpdateHomeItemPhotoDocument,
} from '#features/catalog/hooks/useEntryPhoto.generated';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { useEntryPhoto } from '#features/catalog/hooks/useEntryPhoto';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { translateIn } from '#i18n';

const t = translateIn('catalog');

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

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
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

  it("shows the catalog's photo again at once offline, and clears the household's once back", async () => {
    const server = new EdgeServer().answers(DeleteHomeItemPhotoDocument, {
      deleteHomeItemPhoto: {
        __typename: 'HomeItemPhotoPayload',
        homeId: 'home-1',
        item: { id: 'item-1' },
        pantryItems: [],
        shoppingListItems: [],
      },
    });
    const { result } = renderHookOnDevice(
      () => ({
        ...useEntryPhoto('home-1', 'item-1'),
        stack: usePantryItem('pi-1'),
      }),
      {
        seed: [
          anAccount({ id: 'user-1' }),
          aPantry({
            id: 'p1',
            homeId: 'home-1',
            items: [
              aPantryItem({
                id: 'pi-1',
                item: { id: 'item-1' },
                photos: ['photo-1', 'photo-2'],
                image: {
                  entryImage: {
                    url: 'https://cdn.test/own.jpg',
                    source: 'HOUSEHOLD',
                  },
                },
              }),
            ],
          }),
        ],
        link: server.link,
        realLinks: true,
      },
    );
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    let landed: boolean | undefined;
    act(() => {
      void result.current.revertToCatalogPhoto().then(outcome => {
        landed = outcome;
      });
    });
    await act(async () => undefined);

    expect(landed).toBe(true);
    expect(result.current.stack?.image.entryImage).toEqual({
      url: 'https://cdn.test/photo-1.jpg',
      source: 'CATALOG',
    });
    expect(server.requestsFor(DeleteHomeItemPhotoDocument)).toEqual([]);

    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    await queueDrained();

    expect(server.requestsFor(DeleteHomeItemPhotoDocument)).toEqual([
      { input: { homeId: 'home-1', itemId: 'item-1' } },
    ]);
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
