'use no memo';

import React from 'react';
import { Dimensions } from 'react-native';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { ItemPhoto } from '#domain/image';
import { ItemPhotoCarousel } from '#features/catalog/ui/ItemPhotoCarousel';
import { translateIn } from '#i18n';
import { catalogTestIDs } from '#features/catalog/testIDs';

const t = translateIn('catalog');

const photo = (overrides: Partial<ItemPhoto> = {}): ItemPhoto => ({
  id: 'photo-1',
  url: 'https://cdn.example.com/front.jpg',
  perspective: 'FRONT',
  isPrimary: true,
  status: 'APPROVED',
  imageCredit: null,
  variants: [
    {
      id: 'image-1',
      url: 'https://cdn.example.com/front-512.jpg',
      kind: 'SIZE_512',
    },
  ],
  ...overrides,
});

/** The source an image hands the device to draw. */
const drawing = (uri: string) => ({ uri });

describe('ItemPhotoCarousel', () => {
  it('renders the original of the first photo', () => {
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[photo()]}
        imageHeight={280}
        resizeMode="cover"
      />,
    );

    expect(
      screen.getByRole('image', { name: t('itemPhotos.perspective.front') }),
    ).toHaveProp('source', drawing('https://cdn.example.com/front.jpg'));
  });

  // A household's own photo leads the item's. It is no item photo, so it opens
  // no viewer: the viewer's pages are the item's photos alone.
  it("leads with the household's photo, which opens no viewer", () => {
    const onPhotoPress = jest.fn();
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[photo()]}
        leadImageUrl="https://signed.example.com/own.jpg"
        imageHeight={280}
        resizeMode="cover"
        onPhotoPress={onPhotoPress}
      />,
    );

    expect(screen.getAllByRole('image')[0]).toHaveProp(
      'source',
      drawing('https://signed.example.com/own.jpg'),
    );
    expect(screen.getByLabelText("Your home's photo")).toBeTruthy();
    expect(screen.queryByRole('imagebutton')).toBeNull();
  });

  // Inside the button that opens the viewer, the button is what a screen
  // reader stops on; a picture that opens nothing is read as an image.
  it('names a photo through the button that opens it', () => {
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[photo()]}
        imageHeight={280}
        resizeMode="cover"
        onPhotoPress={jest.fn()}
      />,
    );

    expect(
      screen.getByRole('imagebutton', {
        name: t('itemPhotos.viewPhotoLabeled', {
          perspective: t('itemPhotos.perspective.front'),
        }),
      }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('image')).toBeNull();
  });

  it('reads a photo that opens nothing as an image', () => {
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[photo()]}
        imageHeight={280}
        resizeMode="cover"
      />,
    );

    expect(
      screen.getByRole('image', { name: t('itemPhotos.perspective.front') }),
    ).toBeOnTheScreen();
  });

  // The bug this whole change exists to fix: the hero must be the photo the
  // server ordered first (the primary/front one), not the newest upload.
  it('leads with the first photo the server returned', () => {
    const front = photo({ id: 'front', url: 'https://cdn.example.com/a.jpg' });
    const back = photo({
      id: 'back',
      url: 'https://cdn.example.com/b.jpg',
      perspective: 'BACK',
      isPrimary: false,
      variants: [],
    });

    renderOnDevice(
      <ItemPhotoCarousel
        photos={[front, back]}
        imageHeight={280}
        resizeMode="cover"
      />,
    );

    expect(screen.getAllByRole('image')[0]).toHaveProp(
      'source',
      drawing('https://cdn.example.com/a.jpg'),
    );
  });

  describe('on a licensed photo', () => {
    const licensed = photo({
      imageCredit: {
        text: 'Open Food Facts',
        license: 'CC BY-SA 3.0',
        licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
        sourceUrl: 'https://world.openfoodfacts.org/product/1',
      },
    });
    const renderAt = (fontScale: number, onPhotoPress?: () => void) => {
      jest
        .spyOn(Dimensions, 'get')
        .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
      renderOnDevice(
        <ItemPhotoCarousel
          photos={[licensed]}
          imageHeight={280}
          resizeMode="cover"
          onPhotoPress={onPhotoPress}
        />,
      );
    };
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('writes the credit on its page', () => {
      renderAt(1, jest.fn());

      expect(screen.getByText('Photo: Open Food Facts')).toBeTruthy();
      expect(screen.getByText('CC BY-SA 3.0')).toBeTruthy();
    });

    it('opens the viewer for the credit once text is too large for a line', async () => {
      const onPhotoPress = jest.fn();
      renderAt(2, onPhotoPress);

      expect(screen.queryByText('Photo: Open Food Facts')).toBeNull();
      await userEvent.setup().press(
        screen.getByRole('button', {
          name: 'Photo: Open Food Facts · CC BY-SA 3.0',
        }),
      );

      expect(onPhotoPress).toHaveBeenCalledWith(0);
    });

    it('keeps the credit written where no viewer opens', () => {
      renderAt(2);

      expect(screen.getByText('Photo: Open Food Facts')).toBeTruthy();
    });
  });

  it('shows no credit on a photo that needs none', () => {
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[photo()]}
        imageHeight={280}
        resizeMode="cover"
      />,
    );

    expect(screen.queryByText(/^Photo:/)).toBeNull();
  });

  // The header's flag carries a pending photo's state, not the photo.
  it('puts no label on a photo awaiting review', () => {
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[photo({ status: 'PENDING' })]}
        imageHeight={280}
        resizeMode="cover"
      />,
    );

    expect(screen.queryByText('Pending review')).toBeNull();
  });

  // The header's photo action follows the photo on screen.
  it('reports the page a swipe settles on, once', async () => {
    const onPageChange = jest.fn();
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[
          photo(),
          photo({ id: 'photo-2', url: 'https://cdn.example.com/side.jpg' }),
        ]}
        imageHeight={280}
        resizeMode="cover"
        onPageChange={onPageChange}
      />,
    );
    const user = userEvent.setup();
    const pages = screen.getByTestId(catalogTestIDs.photoCarouselPages);

    const { width: page } = Dimensions.get('window');

    // Dragged past half a page, the paging fling lands on the next page.
    await user.scrollTo(pages, { x: page * 0.6, momentumX: page });
    // Nudged on that page, it settles back where it was.
    await user.scrollTo(pages, { x: page + 10, momentumX: page });

    expect(onPageChange.mock.calls).toEqual([[1]]);
  });

  it('renders the capped set for an item with many photos', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      photo({
        id: `p${i}`,
        url: `https://cdn.example.com/${i}.jpg`,
        variants: [],
      }),
    );

    renderOnDevice(
      <ItemPhotoCarousel photos={many} imageHeight={280} resizeMode="cover" />,
    );

    // Well past MAX_GALLERY_PHOTOS, so it can never be a rendered page.
    const images = screen.getAllByRole('image');
    expect(images[0]).toHaveProp(
      'source',
      drawing('https://cdn.example.com/0.jpg'),
    );
    for (const image of images) {
      expect(image).not.toHaveProp(
        'source',
        drawing('https://cdn.example.com/19.jpg'),
      );
    }
  });

  // The hero band is a cover crop, so the 512px rendition is the right asset
  // here — the fullscreen viewer is the one that must reach the original.

  // A lone broken photo leaves nothing to show, so the host can collapse its
  // hero rather than reserve 280pt for a placeholder icon.
  it('reports an unrenderable gallery when its only photo fails', () => {
    const onUnrenderable = jest.fn();
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[photo()]}
        imageHeight={280}
        resizeMode="cover"
        onUnrenderable={onUnrenderable}
      />,
    );

    fireEvent(
      screen.getByRole('image', { name: t('itemPhotos.perspective.front') }),
      'failure',
      { nativeEvent: { error: 'decode failed' } },
    );
    expect(onUnrenderable).toHaveBeenCalled();
  });

  // One bad photo among several is not a dead gallery — the rest still render.
  it('does not report unrenderable when other photos remain', () => {
    const onUnrenderable = jest.fn();
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[photo({ id: 'a' }), photo({ id: 'b', variants: [] })]}
        imageHeight={280}
        resizeMode="cover"
        onUnrenderable={onUnrenderable}
      />,
    );

    fireEvent(screen.getAllByRole('image')[0]!, 'failure', {
      nativeEvent: { error: 'decode failed' },
    });
    expect(onUnrenderable).not.toHaveBeenCalled();
  });
});
