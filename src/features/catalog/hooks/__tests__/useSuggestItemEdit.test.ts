import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import {
  recordMock,
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  CreateItemSuggestionDocument,
  UpdateItemDocument,
} from '#features/catalog/hooks/useSuggestItemEdit.generated';
import { useSuggestItemEdit } from '#features/catalog/hooks/useSuggestItemEdit';
import {
  ErrorCode,
  ItemSuggestionStatus,
  ItemType,
  StorageState,
} from '#graphql/generated/schemaTypes';
import type { EditableItemSnapshot } from '#domain/items/suggestItemChanges';
import type { AddItemSubmitPayload } from '#features/catalog/types';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';

const mockUploadItemImages = jest
  .fn()
  .mockResolvedValue([{ imageUrl: 'https://cdn.example.com/a.jpg' }]);
// `uploading` is part of the hook's contract, not incidental: the photos-only
// path runs no mutation, so it is the only thing that can gate the submit
// button while bytes are in flight.
let mockUploading = false;
jest.mock('#hooks/data/useImageUpload', () => ({
  useImageUpload: () => ({
    uploadItemImages: mockUploadItemImages,
    get uploading() {
      return mockUploading;
    },
  }),
}));

const NOTE = 'The net weight on the label is 500g, not 5g.';

const snapshot = (
  overrides: Partial<EditableItemSnapshot> = {},
): EditableItemSnapshot => ({
  id: 'item-1',
  version: 1,
  // The default target: a public catalog item this user may propose edits to
  // but not write through — the suggestion path.
  canEdit: false,
  canSuggest: true,
  name: 'Whole Milk',
  type: ItemType.Food,
  storageState: StorageState.Ambient,
  tags: [],
  ...overrides,
});

const form = (
  overrides: Partial<AddItemSubmitPayload> = {},
): AddItemSubmitPayload => ({
  name: 'Skim Milk',
  type: ItemType.Food,
  storageState: StorageState.Ambient,
  tags: [],
  editReason: NOTE,
  selectedImages: [],
  ...overrides,
});

const suggestionPayload = (
  note: string,
): MockDataFor<typeof CreateItemSuggestionDocument> => ({
  createItemSuggestion: {
    __typename: 'CreateItemSuggestionPayload',
    suggestion: {
      id: 'sug-1',
      status: ItemSuggestionStatus.Pending,
      note,
    },
  },
});

const renderHook = (operationMocks: MockedResponse[]) =>
  renderHookWithApollo(() => useSuggestItemEdit(), { operationMocks });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockUploading = false;
});

describe('useSuggestItemEdit', () => {
  // The submit button's only concurrency guard is this flag. The photos-only
  // path fires no mutation, so without `uploading` folded in the button stays
  // live for the whole upload and a second tap re-uploads the same files as
  // fresh image rows.
  it('reports loading while images are uploading', async () => {
    const { mock } = recordMock(CreateItemSuggestionDocument, {
      data: suggestionPayload(NOTE),
    });

    mockUploading = true;
    const { result } = renderHook([mock]);

    expect(result.current.loading).toBe(true);
  });

  it('sends a minimal structured diff for a public item', async () => {
    const { mock, fired } = recordMock(CreateItemSuggestionDocument, {
      data: suggestionPayload(NOTE),
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(snapshot(), form()),
    );

    expect(outcome).toEqual({ status: 'suggested' });
    await drainTimers();
    expect(fired).toContainEqual({
      input: { itemId: 'item-1', note: NOTE, changes: { name: 'Skim Milk' } },
    });
  });

  // A scan returns the product holding the barcode, so a pack correction is an
  // edit to that item like any other, in one suggestion.
  it('sends a scanned pack size and the rest of the edit as one suggestion', async () => {
    const { mock, fired } = recordMock(CreateItemSuggestionDocument, {
      data: suggestionPayload(NOTE),
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(
        snapshot({
          netWeight: 5,
          displayUnitId: 'unit-g',
          displayUnitName: 'g',
        }),
        form({
          netWeights: [{ value: 500, unitName: 'g', unitId: 'unit-g' }],
        }),
      ),
    );

    expect(outcome).toEqual({ status: 'suggested' });
    await drainTimers();
    expect(fired).toEqual([
      {
        input: {
          itemId: 'item-1',
          note: NOTE,
          changes: {
            name: 'Skim Milk',
            packageInfo: { netWeight: 500, netWeightKind: 'PACKAGE' },
          },
        },
      },
    ]);
  });

  it('sends each change under the group the API names it in', async () => {
    const { mock, fired } = recordMock(CreateItemSuggestionDocument, {
      data: suggestionPayload(NOTE),
    });
    const { result } = renderHook([mock]);

    await drained(() =>
      result.current.submitEdit(
        snapshot({ brandId: 'brand-1', brandName: 'Acme', tags: ['dairy'] }),
        form({
          storageState: StorageState.Frozen,
          tags: ['organic'],
          primaryUpc: '012345678905',
          shelfLifeOpenedDays: 5,
          baseDimension: 'MASS',
          netWeights: [{ value: 750, unitName: 'ounce', unitId: 'unit-oz' }],
          brandId: 'brand-2',
          brandName: 'Globex',
        }),
      ),
    );

    await drainTimers();
    expect(fired).toEqual([
      {
        input: {
          itemId: 'item-1',
          note: NOTE,
          changes: {
            name: 'Skim Milk',
            classification: { storageState: 'FROZEN', tags: ['organic'] },
            productDetails: {
              primaryUpc: '012345678905',
              shelfLifeOpenedDays: 5,
            },
            packageInfo: {
              netWeight: 750,
              netWeightKind: 'PACKAGE',
              displayUnit: { id: 'unit-oz' },
              baseDimension: 'MASS',
            },
            brand: { id: 'brand-2' },
            brandOps: { removeBrandIds: ['brand-1'] },
          },
        },
      },
    ]);
  });

  // The server collapses a byte-identical pending suggestion onto the existing
  // one and drops the new note — the echoed note is the only way to tell.
  it('detects the idempotent duplicate collapse via the echoed note', async () => {
    const { mock } = recordMock(CreateItemSuggestionDocument, {
      data: suggestionPayload('An older note the server kept'),
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(snapshot(), form()),
    );

    expect(outcome).toEqual({ status: 'duplicate' });
  });

  it('blocks a no-op before it reaches the network', async () => {
    const { mock, fired } = recordMock(CreateItemSuggestionDocument, {
      data: suggestionPayload(NOTE),
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(snapshot({ name: 'Skim Milk' }), form()),
    );

    expect(outcome).toEqual({ status: 'noChanges' });
    expect(fired).toHaveLength(0);
  });

  it('uploads photos without a mutation when only images changed', async () => {
    const { mock, fired } = recordMock(CreateItemSuggestionDocument, {
      data: suggestionPayload(NOTE),
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(
        snapshot({ name: 'Skim Milk' }),
        form({
          selectedImages: [{ uri: 'file://a.jpg', perspective: 'front' }],
        }),
      ),
    );

    expect(outcome).toEqual({ status: 'imagesOnly' });
    expect(fired).toHaveLength(0);
    expect(mockUploadItemImages).toHaveBeenCalled();
    // A suggester's photo lands PENDING: saying it is on the item is untrue.
    expect(toastService.success).toHaveBeenCalledWith(
      expect.stringContaining('only you can see it'),
    );
  });

  it("says the owner's photo is on their own item", async () => {
    const { result } = renderHook([]);

    const outcome = await drained(() =>
      result.current.submitEdit(
        snapshot({ name: 'Skim Milk', canEdit: true, canSuggest: false }),
        form({
          selectedImages: [{ uri: 'file://a.jpg', perspective: 'front' }],
        }),
      ),
    );

    expect(outcome).toEqual({ status: 'imagesOnly' });
    expect(toastService.success).toHaveBeenCalledWith(
      expect.stringContaining('on the item now'),
    );
  });

  // Photos are the whole submission here, so an aborted batch must not close
  // the form behind a "submitted for review" alert the user will believe.
  it('fails the photos-only path when no photo reached the server', async () => {
    mockUploadItemImages.mockResolvedValueOnce([]);
    const { mock } = recordMock(CreateItemSuggestionDocument, {
      data: suggestionPayload(NOTE),
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(
        snapshot({ name: 'Skim Milk' }),
        form({
          selectedImages: [{ uri: 'file://a.jpg', perspective: 'front' }],
        }),
      ),
    );

    expect(outcome).toEqual({ status: 'failed' });
  });

  it('reports the 5-pending cap distinctly from other failures', async () => {
    const { mock } = recordMock(CreateItemSuggestionDocument, {
      data: {
        createItemSuggestion: {
          __typename: 'ConflictError',
          code: ErrorCode.Conflict,
          message: 'Too many pending',
        },
      },
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(snapshot(), form()),
    );

    expect(outcome).toEqual({ status: 'failed' });
    // Distinct from the rate limit: a state you can clear, not a clock to wait out.
    expect(alertService.alert).toHaveBeenCalledWith(
      '5 suggestions pending',
      expect.stringContaining('waiting for review'),
    );
  });

  // A non-PUBLIC target answers ValidationError, never ForbiddenError.
  it("routes a refusal to localized copy, never the server's text", async () => {
    const { mock } = recordMock(CreateItemSuggestionDocument, {
      data: {
        createItemSuggestion: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          message: 'Item is not public',
          issues: [{ path: 'itemId' }],
        },
      },
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(snapshot(), form()),
    );

    expect(outcome).toEqual({ status: 'failed' });
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      // Not 'Item is not public' — the server's text is English by
      // construction (no `Accept-Language`, no locale on the token), so
      // displaying it puts English in front of every es/it/sq reader. With no
      // `errors.field.itemId` to resolve, this falls back to the caller's own
      // copy: vaguer, but in the reader's language, and the precise sentence is
      // still in the log.
      'Something went wrong sending your suggestion. Please try again.',
    );
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.any(String),
      'Item is not public',
    );
  });

  // A transport failure resolves (errorPolicy 'all') with no union member, so
  // it has to alert from the default branch — returning `failed` silently would
  // leave the sheet open with no explanation at all.
  it('still tells the user when the suggestion fails outright', async () => {
    const { mock } = recordMock(CreateItemSuggestionDocument, {
      error: new Error('network down'),
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(snapshot(), form()),
    );

    expect(outcome).toEqual({ status: 'failed' });
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      'Something went wrong sending your suggestion. Please try again.',
    );
  });

  it('still tells the user when a direct write fails outright', async () => {
    const { mock } = recordMock(UpdateItemDocument, {
      error: new Error('network down'),
    });
    const { result } = renderHook([mock]);

    const outcome = await drained(() =>
      result.current.submitEdit(
        snapshot({ canEdit: true, canSuggest: false }),
        form(),
      ),
    );

    expect(outcome).toEqual({ status: 'failed' });
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      'Something went wrong sending your suggestion. Please try again.',
    );
  });

  // The 10/hour limit is a top-level GraphQL error, not a union member.
  it('recognises the rate limit even though it is not a union member', async () => {
    const { result } = renderHook([
      {
        request: { query: CreateItemSuggestionDocument, variables: () => true },
        error: Object.assign(new Error('rate limited'), {
          errors: [
            {
              message: 'Too many requests',
              extensions: { code: 'OPERATION_RATE_LIMITED', retryAfter: 600 },
            },
          ],
        }),
      },
    ]);

    const outcome = await drained(() =>
      result.current.submitEdit(snapshot(), form()),
    );

    expect(outcome).toEqual({ status: 'failed' });
    // Proves OPERATION_RATE_LIMITED is in RATE_LIMIT_CODES — without it this
    // would fall through to the generic failure copy and lose the retryAfter.
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      expect.stringContaining('10 minute'),
    );
  });

  describe('routing', () => {
    it('writes the user’s own private item straight through', async () => {
      const { mock, fired } = recordMock(UpdateItemDocument, {
        data: {
          updateItem: {
            __typename: 'UpdateItemPayload',
            item: {
              id: 'item-1',
              name: 'Skim Milk',
              description: null,
              type: ItemType.Food,
              storageState: StorageState.Ambient,
              tags: [],
              primaryUpc: null,
              shelfLifeDays: null,
              shelfLifeOpenedDays: null,
              netWeight: null,
              baseDimension: null,
              imageUrl: null,
              canEdit: true,
              canSuggest: false,
              displayUnit: null,
              brands: [],
            },
          },
        },
      });
      const { result } = renderHook([mock]);

      const outcome = await drained(() =>
        result.current.submitEdit(
          snapshot({ canEdit: true, canSuggest: false }),
          form(),
        ),
      );

      expect(outcome).toEqual({ status: 'updated' });
      // With the version the form opened on, so an edit made since is refused.
      await drainTimers();
      expect(fired).toContainEqual({
        input: { id: 'item-1', version: 1, name: 'Skim Milk' },
      });
    });

    it('hands a write refused as changed elsewhere back to the form, unalerted', async () => {
      const { mock } = recordMock(UpdateItemDocument, {
        data: {
          updateItem: {
            __typename: 'ConflictError',
            code: ErrorCode.VersionConflict,
            message: 'stale',
          },
        },
      });
      const { result } = renderHook([mock]);

      const outcome = await drained(() =>
        result.current.submitEdit(
          snapshot({ canEdit: true, canSuggest: false }),
          form(),
        ),
      );

      expect(outcome).toMatchObject({
        status: 'conflict',
        failure: { code: ErrorCode.VersionConflict },
      });
      expect(alertService.alert).not.toHaveBeenCalled();
    });

    // canEdit=false does not imply "suggest": a PRIVATE item the user doesn't
    // own — a housemate's pantry entry, a recipe ingredient — reaches the form
    // with both flags false. createItemSuggestion takes PUBLIC items only, so
    // sending one would spend one of just 10 per hour to earn a ValidationError.
    it('sends nothing for an item that accepts neither write path', async () => {
      const suggest = recordMock(CreateItemSuggestionDocument, {
        data: suggestionPayload(NOTE),
      });
      const { result } = renderHook([suggest.mock]);

      const outcome = await drained(() =>
        result.current.submitEdit(
          snapshot({ canEdit: false, canSuggest: false }),
          form(),
        ),
      );

      expect(outcome).toEqual({ status: 'readOnly' });
      expect(suggest.fired).toHaveLength(0);
      expect(alertService.alert).toHaveBeenCalledWith(
        "This item can't be edited",
        expect.stringContaining('public catalog'),
      );
    });

    // The Forbidden fallback is not unconditional. A stale canEdit tells us the
    // cached rights are wrong, which is no reason to assume the item can take a
    // suggestion — burning the same budget on the same guaranteed rejection.
    it('does not fall back to a suggestion the item cannot take', async () => {
      const update = recordMock(UpdateItemDocument, {
        data: {
          updateItem: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
            message: 'Not yours',
          },
        },
      });
      const suggest = recordMock(CreateItemSuggestionDocument, {
        data: suggestionPayload(NOTE),
      });
      const { result } = renderHook([update.mock, suggest.mock]);

      const outcome = await drained(() =>
        result.current.submitEdit(
          snapshot({ canEdit: true, canSuggest: false }),
          form(),
        ),
      );

      expect(outcome).toEqual({ status: 'readOnly' });
      await drainTimers();
      expect(update.fired).toHaveLength(1);
      expect(suggest.fired).toHaveLength(0);
    });

    // The flags are not mutually exclusive — an admin on a public item has both.
    // The direct write wins: there is nothing to review when you can just write.
    // An admin on a public item holds both rights. The app uses no admin
    // rights, so the edit goes for review like anyone else's.
    it('suggests on a public item even when the viewer may edit it', async () => {
      const update = recordMock(UpdateItemDocument, {
        data: {
          updateItem: {
            __typename: 'UpdateItemPayload',
            item: {
              id: 'item-1',
              name: 'Skim Milk',
              description: null,
              type: ItemType.Food,
              storageState: StorageState.Ambient,
              tags: [],
              primaryUpc: null,
              shelfLifeDays: null,
              shelfLifeOpenedDays: null,
              netWeight: null,
              baseDimension: null,
              imageUrl: null,
              canEdit: true,
              canSuggest: true,
              displayUnit: null,
              brands: [],
            },
          },
        },
      });
      const suggest = recordMock(CreateItemSuggestionDocument, {
        data: suggestionPayload(NOTE),
      });
      const { result } = renderHook([update.mock, suggest.mock]);

      const outcome = await drained(() =>
        result.current.submitEdit(
          snapshot({ canEdit: true, canSuggest: true }),
          form(),
        ),
      );

      expect(outcome).toEqual({ status: 'suggested' });
      await drainTimers();
      expect(suggest.fired).toHaveLength(1);
      expect(update.fired).toHaveLength(0);
    });
  });
});
