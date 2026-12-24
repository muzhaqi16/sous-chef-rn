'use no memo';

import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { ItemPhoto } from '#domain/image';
import { MarkItemImageAsPrimaryDocument } from '#features/catalog/hooks/useMarkPrimaryItemImage.generated';
import { CreateItemReportDocument } from '#operations/item/item.generated';
import { CreateOutcome } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { translateIn } from '#i18n';
import { ItemPhotoViewer } from '../ItemPhotoViewer';

const t = translateIn('catalog');

const photo = (id: string, overrides: Partial<ItemPhoto> = {}): ItemPhoto => ({
  id,
  url: `https://cdn.test/${id}.jpg`,
  perspective: null,
  isPrimary: false,
  status: 'APPROVED',
  imageCredit: null,
  variants: [],
  ...overrides,
});

const OWN_ITEM = { id: 'item-1', canEdit: true, canSuggest: false };
const PUBLIC_ITEM = { id: 'item-1', canEdit: false, canSuggest: true };

const renderViewer = (
  props: Partial<React.ComponentProps<typeof ItemPhotoViewer>> = {},
  server = new EdgeServer(),
) =>
  renderOnDevice(
    <ItemPhotoViewer
      visible
      photos={[photo('photo-1')]}
      initialIndex={0}
      onClose={jest.fn()}
      {...props}
    />,
    { link: server.link },
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ItemPhotoViewer photo names', () => {
  it('names a photo by its perspective', () => {
    renderViewer({ photos: [photo('photo-1', { perspective: 'FRONT' })] });
    expect(
      screen.getByRole('image', { name: t('itemPhotos.perspective.front') }),
    ).toBeOnTheScreen();
  });

  it('names a photo with no perspective as a photo', () => {
    renderViewer();
    expect(
      screen.getByRole('image', { name: t('itemPhotos.photo') }),
    ).toBeOnTheScreen();
  });
});

describe('ItemPhotoViewer set-as-main action', () => {
  // The server gates the mutation on the item's creator or an admin, so a
  // viewer without canEdit must not show an affordance that can only Forbidden.
  it('is hidden without canEdit', () => {
    renderViewer({ item: { id: 'item-1', canEdit: false, canSuggest: false } });
    expect(screen.queryByLabelText('Set as main photo')).toBeNull();
  });

  it('is hidden on a public item, even for an admin', () => {
    renderViewer({ item: { id: 'item-1', canEdit: true, canSuggest: true } });
    expect(screen.queryByLabelText('Set as main photo')).toBeNull();
  });

  it("is offered for an approved, non-primary photo of the viewer's own item", () => {
    renderViewer({ item: OWN_ITEM });
    expect(screen.getByLabelText('Set as main photo')).toBeTruthy();
  });

  // markItemImageAsPrimary refuses anything but an APPROVED photo, so offering it
  // on a pending upload buys the user a ValidationError and nothing else.
  it('is hidden for a pending photo', () => {
    renderViewer({
      item: OWN_ITEM,
      photos: [photo('photo-1', { status: 'PENDING' })],
    });
    expect(screen.queryByLabelText('Set as main photo')).toBeNull();
  });

  it('shows a static badge instead once the photo is the hero', () => {
    renderViewer({
      item: OWN_ITEM,
      photos: [photo('photo-1', { isPrimary: true })],
    });
    expect(screen.queryByLabelText('Set as main photo')).toBeNull();
    expect(screen.getByText('Main photo')).toBeTruthy();
  });

  it('sends the photo id, not the item id', async () => {
    const server = new EdgeServer().answers(MarkItemImageAsPrimaryDocument, {
      markItemImageAsPrimary: {
        __typename: 'MarkItemImageAsPrimaryPayload',
        item: { id: 'item-1' },
      },
    });

    renderViewer({ item: OWN_ITEM }, server);
    fireEvent.press(screen.getByLabelText('Set as main photo'));

    await server.answered(MarkItemImageAsPrimaryDocument);
    expect(server.requestsFor(MarkItemImageAsPrimaryDocument)).toEqual([
      { input: { id: 'photo-1' } },
    ]);
  });
});

describe('ItemPhotoViewer report action', () => {
  it("is offered on a public item's approved photo", () => {
    renderViewer({ item: PUBLIC_ITEM });
    expect(screen.getByLabelText('Report wrong photo')).toBeTruthy();
  });

  // A pending photo is the viewer's own submission.
  it('is hidden for a pending photo', () => {
    renderViewer({
      item: PUBLIC_ITEM,
      photos: [photo('photo-1', { status: 'PENDING' })],
    });
    expect(screen.queryByLabelText('Report wrong photo')).toBeNull();
  });

  it("is hidden on the viewer's own private item", () => {
    renderViewer({ item: OWN_ITEM });
    expect(screen.queryByLabelText('Report wrong photo')).toBeNull();
  });

  it('is hidden when the viewer is read-only', () => {
    renderViewer();
    expect(screen.queryByLabelText('Report wrong photo')).toBeNull();
  });

  it('asks before reporting the item', () => {
    renderViewer({ item: PUBLIC_ITEM });
    fireEvent.press(screen.getByLabelText('Report wrong photo'));
    expect(alertService.alert).toHaveBeenCalledWith(
      'Report this photo?',
      expect.any(String),
      expect.any(Array),
    );
  });

  it('names the photo on screen in the report', async () => {
    const server = new EdgeServer().answers(CreateItemReportDocument, {
      createItemReport: {
        __typename: 'CreateItemReportPayload',
        outcome: CreateOutcome.Created,
        item: { id: 'item-1' },
      },
    });
    renderViewer({ item: PUBLIC_ITEM }, server);

    fireEvent.press(screen.getByLabelText('Report wrong photo'));
    const [, , buttons] = jest.mocked(alertService.alert).mock.calls[0] ?? [];
    act(() => {
      buttons?.find(button => button.text === 'Report')?.onPress?.();
    });

    await server.answered(CreateItemReportDocument);
    expect(server.requestsFor(CreateItemReportDocument)).toEqual([
      {
        input: expect.objectContaining({
          itemId: 'item-1',
          imageId: 'photo-1',
        }),
      },
    ]);
  });
});

describe('ItemPhotoViewer use-this-photo action', () => {
  const choice = (currentPhotoId: string | null, onUse = jest.fn()) => ({
    currentPhotoId,
    onUse,
  });

  it("uses the approved photo on screen for the household's entries", () => {
    const onUse = jest.fn();
    renderViewer({ entryPhoto: choice(null, onUse) });

    fireEvent.press(screen.getByLabelText('Use this photo'));

    expect(onUse).toHaveBeenCalledWith('photo-1');
  });

  it('is hidden on the photo the entries already show', () => {
    renderViewer({ entryPhoto: choice('photo-1') });
    expect(screen.queryByLabelText('Use this photo')).toBeNull();
  });

  it('is hidden for a pending photo, which the server refuses', () => {
    renderViewer({
      photos: [photo('photo-1', { status: 'PENDING' })],
      entryPhoto: choice(null),
    });
    expect(screen.queryByLabelText('Use this photo')).toBeNull();
  });

  it('is not offered without a household choice to make', () => {
    renderViewer({ item: PUBLIC_ITEM });
    expect(screen.queryByLabelText('Use this photo')).toBeNull();
  });
});

describe('ItemPhotoViewer credit', () => {
  it('credits the licensed photo on screen', () => {
    renderViewer({
      photos: [
        photo('photo-1', {
          imageCredit: {
            text: 'Open Food Facts',
            license: 'CC BY-SA 3.0',
            licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
            sourceUrl: 'https://world.openfoodfacts.org/product/1',
          },
        }),
      ],
    });

    expect(screen.getByText('Photo: Open Food Facts')).toBeTruthy();
    expect(screen.getByText('CC BY-SA 3.0')).toBeTruthy();
  });

  it('captions a photo of the label as the nutrition label, with its credit', () => {
    renderViewer({
      photos: [
        photo('photo-1', {
          perspective: 'NUTRITION_LABEL',
          imageCredit: {
            text: 'Open Food Facts',
            license: 'CC BY-SA 3.0',
            licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
            sourceUrl: 'https://world.openfoodfacts.org/product/1',
          },
        }),
      ],
    });

    expect(
      screen.getByText(t('itemPhotos.perspective.nutrition_label')),
    ).toBeOnTheScreen();
    expect(screen.getByText('Photo: Open Food Facts')).toBeOnTheScreen();
  });

  it('shows no credit for a photo that needs none', () => {
    renderViewer();
    expect(screen.queryByText(/^Photo:/)).toBeNull();
  });
});
