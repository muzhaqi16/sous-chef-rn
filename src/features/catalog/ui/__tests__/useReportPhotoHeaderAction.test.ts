import { act } from '@testing-library/react-native';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { translateIn } from '#i18n';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { ItemPhoto, PhotoStatus } from '#domain/image';
import { CreateItemReportDocument } from '#operations/item/item.generated';
import { CreateOutcome } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useReportPhotoHeaderAction } from '../useReportPhotoHeaderAction';

const t = translateIn('catalog');

const PUBLIC_ITEM = {
  id: 'item-1',
  canSuggest: true,
  imageUrl: 'https://cdn.test/primary.jpg',
};

const photo = (id: string, status: PhotoStatus): ItemPhoto => ({
  id,
  url: `https://cdn.test/${id}.jpg`,
  perspective: 'FRONT',
  isPrimary: false,
  status,
  imageCredit: null,
  variants: [],
});

const NO_GALLERY = { leadImageUrl: null, photos: [] };

type Args = Parameters<typeof useReportPhotoHeaderAction>;

let server: EdgeServer;

beforeEach(() => {
  jest.clearAllMocks();
  server = new EdgeServer().answers(CreateItemReportDocument, {
    createItemReport: {
      __typename: 'CreateItemReportPayload',
      outcome: CreateOutcome.Created,
      item: { id: 'item-1' },
    },
  });
});

const renderAction = (
  item: Args[0],
  image: Args[1],
  gallery: Args[2] = NO_GALLERY,
) =>
  renderHookOnDevice(
    () => useReportPhotoHeaderAction(item, image, gallery, 'report-photo'),
    { link: server.link },
  ).result;

const actions = (item: Args[0], image: Args[1], gallery?: Args[2]) =>
  renderAction(item, image, gallery).current.actions;

/** Presses `action` and confirms the report it asks about: what the server received. */
async function reportsSent(action: HeaderAction | undefined) {
  expect(action).toBeDefined();
  action?.onPress?.();
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  act(() => {
    buttons
      ?.find(button => button.text === t('reportItem.wrongPhotoConfirm'))
      ?.onPress?.();
  });
  await server.answered(CreateItemReportDocument);
  return server.requestsFor(CreateItemReportDocument);
}

/** A report of item-1 naming `imageId`, or no photo. */
const reportOf = (imageId?: string) => ({
  input: { itemId: 'item-1', reason: expect.any(String), imageId },
});

describe('useReportPhotoHeaderAction', () => {
  it('reports the catalog photo the entry shows, by its id', async () => {
    const [report] = actions(PUBLIC_ITEM, {
      source: 'CATALOG',
      catalogImageId: 'photo-primary',
    });

    expect(await reportsSent(report)).toEqual([reportOf('photo-primary')]);
  });

  // A pick is still a catalog photo, so it stays reviewable.
  it('reports a catalog photo the household picked, by the picked id', async () => {
    const [report] = actions(PUBLIC_ITEM, {
      source: 'HOUSEHOLD',
      catalogImageId: 'photo-side',
    });

    expect(await reportsSent(report)).toEqual([reportOf('photo-side')]);
  });

  it("offers nothing over the household's own upload", () => {
    expect(
      actions(PUBLIC_ITEM, {
        source: 'HOUSEHOLD',
        catalogImageId: null,
      }),
    ).toEqual([]);
  });

  it('reports the approved main photo when the read names no photo', async () => {
    const [report] = actions(PUBLIC_ITEM, null);

    expect(await reportsSent(report)).toEqual([reportOf()]);
  });

  it('offers nothing with no photo to report', () => {
    expect(actions({ ...PUBLIC_ITEM, imageUrl: null }, null)).toEqual([]);
  });

  it("offers nothing for an item the household can't suggest changes to", () => {
    expect(
      actions(
        { ...PUBLIC_ITEM, canSuggest: false },
        { source: 'CATALOG', catalogImageId: 'photo-primary' },
      ),
    ).toEqual([]);
  });

  // The API returns a PENDING photo to its submitter alone: the flag says so,
  // since the photo itself carries no label.
  describe('on the user’s own photo awaiting review', () => {
    const pendingFirst = {
      leadImageUrl: null,
      photos: [photo('mine', 'PENDING'), photo('approved', 'APPROVED')],
    };

    it('marks the flag and explains instead of reporting', () => {
      const [flag] = actions(PUBLIC_ITEM, null, pendingFirst);

      expect(flag).toMatchObject({
        icon: 'flag-outline',
        mark: 'time-outline',
        accessibilityLabel: t('itemPhotos.pendingReviewAction'),
      });
      flag?.onPress?.();
      expect(toastService.info).toHaveBeenCalledWith(
        t('itemPhotos.pendingReviewBody'),
      );
      expect(alertService.alert).not.toHaveBeenCalled();
    });

    it('marks it where no report is offered', () => {
      const [flag] = actions(
        { ...PUBLIC_ITEM, canSuggest: false, imageUrl: null },
        null,
        pendingFirst,
      );

      expect(flag?.mark).toBe('time-outline');
    });

    it('follows the photo on screen', async () => {
      const result = renderAction(PUBLIC_ITEM, null, pendingFirst);
      expect(result.current.actions[0]?.mark).toBe('time-outline');

      act(() => result.current.onPageChange(1));

      expect(result.current.actions[0]?.mark).toBeUndefined();
      expect(await reportsSent(result.current.actions[0])).toEqual([
        reportOf('approved'),
      ]);
    });
  });

  describe('over a gallery of photos', () => {
    const three = {
      leadImageUrl: null,
      photos: [
        photo('front', 'APPROVED'),
        photo('side', 'APPROVED'),
        photo('back', 'APPROVED'),
      ],
    };

    // Not the entry's lead photo: the one the user swiped to and called wrong.
    it('reports the photo on the page shown', async () => {
      const result = renderAction(
        PUBLIC_ITEM,
        { source: 'CATALOG', catalogImageId: 'front' },
        three,
      );

      act(() => result.current.onPageChange(2));
      expect(await reportsSent(result.current.actions[0])).toEqual([
        reportOf('back'),
      ]);
    });

    it('reports the first photo on the first page', async () => {
      const [report] = actions(PUBLIC_ITEM, null, three);

      expect(await reportsSent(report)).toEqual([reportOf('front')]);
    });

    it("offers nothing over the household's own leading upload, and reports the page after it", async () => {
      const result = renderAction(
        PUBLIC_ITEM,
        { source: 'HOUSEHOLD', catalogImageId: null },
        { ...three, leadImageUrl: 'https://cdn.test/household.jpg' },
      );
      expect(result.current.actions).toEqual([]);

      act(() => result.current.onPageChange(1));
      expect(await reportsSent(result.current.actions[0])).toEqual([
        reportOf('front'),
      ]);
    });
  });
});
