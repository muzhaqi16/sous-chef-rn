'use no memo';

import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { ItemPhoto } from '#domain/image';
import { ItemPhotoCarousel } from '#features/catalog/ui/ItemPhotoCarousel';
import { CachedImage } from '#components/atoms/CachedImage';
import { t } from '#i18n';

jest.mock('#components/atoms/Icon', () => ({
  Icon: () => null,
}));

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

// CachedImage takes `uri`; the host node it renders carries `source.uri`. Both
// match the query, so read whichever the node exposes.
const heroUris = (): string[] =>
  screen
    .UNSAFE_queryAllByProps({ resizeMode: 'cover' })
    .map(node => node.props.uri ?? node.props.source?.uri)
    .filter((uri: unknown): uri is string => typeof uri === 'string');

describe('ItemPhotoCarousel', () => {
  it('renders the original of the first photo', () => {
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[photo()]}
        imageHeight={280}
        resizeMode="cover"
      />,
    );

    expect(heroUris()).toContain('https://cdn.example.com/front.jpg');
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

    expect(heroUris()[0]).toBe('https://signed.example.com/own.jpg');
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

    expect(heroUris()[0]).toBe('https://cdn.example.com/a.jpg');
  });

  // Renditions are generated asynchronously, so a just-uploaded photo has none.

  it('renders the fallback url when the item has no photos', () => {
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[]}
        fallbackImageUrl="https://cdn.example.com/legacy.jpg"
        imageHeight={280}
        resizeMode="cover"
      />,
    );

    expect(heroUris()).toContain('https://cdn.example.com/legacy.jpg');
  });

  it('credits a licensed photo on its page', () => {
    renderOnDevice(
      <ItemPhotoCarousel
        photos={[
          photo({
            imageCredit: {
              text: 'Open Food Facts',
              license: 'CC BY-SA 3.0',
              licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
              sourceUrl: 'https://world.openfoodfacts.org/product/1',
            },
          }),
        ]}
        imageHeight={280}
        resizeMode="cover"
      />,
    );

    expect(screen.getByText('Photo: Open Food Facts')).toBeTruthy();
    expect(screen.getByText('CC BY-SA 3.0')).toBeTruthy();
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
  it('reports the page a swipe settles on, once', () => {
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
    const list = screen.UNSAFE_getByProps({ pagingEnabled: true });
    const settle = (x: number) =>
      act(() => {
        list.props.onMomentumScrollEnd({
          nativeEvent: { contentOffset: { x } },
        });
      });

    settle(750);
    settle(750);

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
    expect(heroUris()).not.toContain('https://cdn.example.com/19.jpg');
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

    act(() => {
      screen.UNSAFE_getAllByType(CachedImage)[0]!.props.onError?.();
    });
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

    act(() => {
      screen.UNSAFE_getAllByType(CachedImage)[0]!.props.onError?.();
    });
    expect(onUnrenderable).not.toHaveBeenCalled();
  });
});
