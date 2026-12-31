import { act } from '@testing-library/react-native';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import {
  CreateItemEditSuggestionDocument,
  UpdateItemDocument,
} from '#features/catalog/hooks/useSuggestItemEdit.generated';
import {
  ConfirmItemImageUploadDocument,
  CreateImageUploadUrlDocument,
} from '#operations/image/imageUpload.generated';
import {
  useSuggestItemEdit,
  type ItemEditResult,
} from '#features/catalog/hooks/useSuggestItemEdit';
import { useItemForEdit } from '#features/catalog/hooks/useItemForEdit';
import { GetItemForEditDocument } from '#features/catalog/hooks/useItemForEdit.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import type { EditableItemSnapshot } from '#domain/items/suggestItemChanges';
import type {
  AddItemSubmitPayload,
  SelectedImage,
} from '#features/catalog/types';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';

const NOTE = 'The net weight on the label is 500g, not 5g.';

const PHOTO: SelectedImage = {
  uri: 'file:///front.jpg',
  type: 'image/jpeg',
  fileName: 'front.jpg',
  fileSize: 120_000,
  perspective: 'front',
};

const snapshot = (
  overrides: Partial<EditableItemSnapshot> = {},
): EditableItemSnapshot => ({
  id: 'item-1',
  // No read saw it, so no direct edit is sent from it.
  seen: { kind: 'Seen' },
  // The default target: a public catalog item this user may propose edits to
  // but not write through — the suggestion path.
  canEdit: false,
  canSuggest: true,
  name: 'Whole Milk',
  type: 'FOOD',
  storageState: 'AMBIENT',
  tags: [],
  ...overrides,
});

const form = (
  overrides: Partial<AddItemSubmitPayload> = {},
): AddItemSubmitPayload => ({
  name: 'Skim Milk',
  type: 'FOOD',
  storageState: 'AMBIENT',
  tags: [],
  editReason: NOTE,
  selectedImages: [],
  ...overrides,
});

/** A server that takes suggestions, echoing `note` as the one it kept. */
const suggesting = (note = NOTE) =>
  new EdgeServer().answers(CreateItemEditSuggestionDocument, {
    createItemEditSuggestion: {
      __typename: 'CreateItemEditSuggestionPayload',
      itemEditSuggestion: { id: 'sug-1', status: 'PENDING', note },
    },
  });

/** `server`, also storing an item photo: presigned, posted and confirmed. */
const storingPhotos = (server: EdgeServer) =>
  server
    .answers(CreateImageUploadUrlDocument, {
      createImageUploadUrl: {
        __typename: 'CreateImageUploadUrlPayload',
        url: 'https://store.example/upload',
        key: 'items/item-1/front.jpg',
        fields: [],
      },
    })
    .answers(ConfirmItemImageUploadDocument, {
      confirmItemImageUpload: {
        __typename: 'ConfirmItemImageUploadPayload',
        url: 'https://cdn.test/item-1.jpg',
        item: { __typename: 'Item', id: 'item-1' },
        pantryItems: [],
        shoppingListItems: [],
      },
    });

/** A server that takes suggestions, and writes the item as one with `rights`. */
const writing = (
  rights: Pick<EditableItemSnapshot, 'canEdit' | 'canSuggest'>,
) =>
  suggesting().answers(UpdateItemDocument, {
    updateItem: {
      __typename: 'UpdateItemPayload',
      item: { id: 'item-1', name: 'Skim Milk', ...rights },
    },
  });

/** The person's own private item as its edit form reads it from `server`, at version 1. */
async function ownItemRead(
  server: EdgeServer,
  description: string | null = null,
): Promise<EditableItemSnapshot> {
  server.answers(GetItemForEditDocument, {
    item: {
      id: 'item-1',
      version: 1,
      name: 'Whole Milk',
      description,
      type: 'FOOD' as const,
      storageState: 'AMBIENT' as const,
      tags: [],
      primaryUpc: null,
      shelfLifeDays: null,
      shelfLifeOpenedDays: null,
      netWeight: null,
      netWeightKind: null,
      baseDimension: null,
      imageUrl: null,
      canEdit: true,
      canSuggest: false,
      brands: [],
    },
  });
  const { result } = renderHookOnDevice(() => useItemForEdit('item-1'), {
    link: server.link,
  });
  await server.answered(GetItemForEditDocument);
  await act(async () => undefined);
  const read = result.current.snapshot;
  if (!read) throw new Error('the item was not read');
  return read;
}

const editorOver = (server: EdgeServer) =>
  renderHookOnDevice(() => useSuggestItemEdit(), { link: server.link }).result;

/** Submits `formData` against `original` over `server`; how it settled. */
async function submit(
  server: EdgeServer,
  original: EditableItemSnapshot = snapshot(),
  formData: AddItemSubmitPayload = form(),
) {
  const result = editorOver(server);
  let outcome: ItemEditResult | undefined;
  await act(async () => {
    outcome = await result.current.submitEdit(original, formData);
  });
  return outcome;
}

let storage: ObjectStorage;

beforeEach(() => {
  jest.clearAllMocks();
  storage = new ObjectStorage();
});

afterEach(() => storage.restore());

describe('useSuggestItemEdit', () => {
  // The submit button's only concurrency guard is this flag. The photos-only
  // path fires no mutation, so without `uploading` folded in the button stays
  // live for the whole upload and a second tap re-uploads the same files as
  // fresh image rows.
  it('reports loading while images are uploading', async () => {
    const server = storingPhotos(suggesting()).holds(
      CreateImageUploadUrlDocument,
    );
    const result = editorOver(server);

    act(() => {
      void result.current.submitEdit(
        snapshot({ name: 'Skim Milk' }),
        form({ selectedImages: [PHOTO] }),
      );
    });
    await server.requested(CreateImageUploadUrlDocument);

    expect(result.current.loading).toBe(true);
    await act(() => server.release(CreateImageUploadUrlDocument));
    await server.answered(ConfirmItemImageUploadDocument);
    await act(async () => undefined);
    expect(result.current.loading).toBe(false);
  });

  it('sends a minimal structured diff for a public item', async () => {
    const server = suggesting();

    const outcome = await submit(server);

    expect(outcome).toEqual({ status: 'suggested' });
    expect(server.requestsFor(CreateItemEditSuggestionDocument)).toEqual([
      {
        input: { itemId: 'item-1', note: NOTE, changes: { name: 'Skim Milk' } },
      },
    ]);
  });

  // A scan returns the product holding the barcode, so a pack correction is an
  // edit to that item like any other, in one suggestion.
  it('sends a scanned pack size and the rest of the edit as one suggestion', async () => {
    const server = suggesting();

    const outcome = await submit(
      server,
      snapshot({ netWeight: 5, displayUnitId: 'unit-g', displayUnitName: 'g' }),
      form({ netWeights: [{ value: 500, unitName: 'g', unitId: 'unit-g' }] }),
    );

    expect(outcome).toEqual({ status: 'suggested' });
    expect(server.requestsFor(CreateItemEditSuggestionDocument)).toEqual([
      {
        input: {
          itemId: 'item-1',
          note: NOTE,
          changes: {
            name: 'Skim Milk',
            packageInfo: {
              netWeight: { value: 500, unit: { id: 'unit-g' } },
              netWeightKind: 'PACKAGE',
            },
          },
        },
      },
    ]);
  });

  it('sends each change under the group the API names it in', async () => {
    const server = suggesting();

    await submit(
      server,
      snapshot({ brandId: 'brand-1', brandName: 'Acme', tags: ['dairy'] }),
      form({
        storageState: 'FROZEN',
        tags: ['organic'],
        primaryUpc: '012345678905',
        shelfLifeOpenedDays: 5,
        baseDimension: 'MASS',
        netWeights: [{ value: 750, unitName: 'ounce', unitId: 'unit-oz' }],
        brandId: 'brand-2',
        brandName: 'Globex',
      }),
    );

    expect(server.requestsFor(CreateItemEditSuggestionDocument)).toEqual([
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
              netWeight: { value: 750, unit: { id: 'unit-oz' } },
              netWeightKind: 'PACKAGE',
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
    const outcome = await submit(suggesting('An older note the server kept'));

    expect(outcome).toEqual({ status: 'duplicate' });
  });

  it('blocks a no-op before it reaches the network', async () => {
    const server = suggesting();

    const outcome = await submit(server, snapshot({ name: 'Skim Milk' }));

    expect(outcome).toEqual({ status: 'noChanges' });
    expect(server.requestsFor(CreateItemEditSuggestionDocument)).toEqual([]);
  });

  // Saved as it stands: there is no suggestion to speak of.
  it("sends and says nothing when the owner's own item is unchanged", async () => {
    const server = new EdgeServer();

    const outcome = await submit(
      server,
      snapshot({ name: 'Skim Milk', canEdit: true, canSuggest: false }),
    );

    expect(outcome).toEqual({ status: 'unchanged' });
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(server.requestsFor(UpdateItemDocument)).toEqual([]);
  });

  it('uploads photos without a mutation when only images changed', async () => {
    const server = storingPhotos(suggesting());

    const outcome = await submit(
      server,
      snapshot({ name: 'Skim Milk' }),
      form({ selectedImages: [PHOTO] }),
    );

    expect(outcome).toEqual({ status: 'imagesOnly' });
    expect(server.requestsFor(CreateItemEditSuggestionDocument)).toEqual([]);
    expect(storage.posted).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(ConfirmItemImageUploadDocument)).toHaveLength(1);
    // A suggester's photo lands PENDING: saying it is on the item is untrue.
    expect(toastService.success).toHaveBeenCalledWith(
      expect.stringContaining('only you can see it'),
    );
  });

  it("says the owner's photo is on their own item", async () => {
    const outcome = await submit(
      storingPhotos(new EdgeServer()),
      snapshot({ name: 'Skim Milk', canEdit: true, canSuggest: false }),
      form({ selectedImages: [PHOTO] }),
    );

    expect(outcome).toEqual({ status: 'imagesOnly' });
    expect(toastService.success).toHaveBeenCalledWith(
      expect.stringContaining('on the item now'),
    );
  });

  // Photos are the whole submission here, so an aborted batch must not close
  // the form behind a "submitted for review" alert the user will believe.
  it('fails the photos-only path when no photo reached the server', async () => {
    const server = storingPhotos(suggesting());
    storage.answersNext(500);

    const outcome = await submit(
      server,
      snapshot({ name: 'Skim Milk' }),
      form({ selectedImages: [PHOTO] }),
    );

    expect(outcome).toEqual({ status: 'failed' });
    expect(server.requestsFor(ConfirmItemImageUploadDocument)).toEqual([]);
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it('reports the 5-pending cap distinctly from other failures', async () => {
    const outcome = await submit(
      new EdgeServer().answers(CreateItemEditSuggestionDocument, {
        createItemEditSuggestion: {
          __typename: 'ConflictError',
          code: ErrorCode.Conflict,
          message: 'Too many pending',
        },
      }),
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
    const outcome = await submit(
      new EdgeServer().answers(CreateItemEditSuggestionDocument, {
        createItemEditSuggestion: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          message: 'Item is not public',
          issues: [{ path: 'itemId' }],
        },
      }),
    );

    expect(outcome).toEqual({ status: 'failed' });
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      // The server's text is English by construction; with no
      // `errors.field.itemId` to resolve, the caller's own copy stands.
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
    const outcome = await submit(
      new EdgeServer().fails(
        CreateItemEditSuggestionDocument,
        new Error('network down'),
      ),
    );

    expect(outcome).toEqual({ status: 'failed' });
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      'Something went wrong sending your suggestion. Please try again.',
    );
  });

  it('still tells the user when a direct write fails outright', async () => {
    const server = new EdgeServer().fails(
      UpdateItemDocument,
      new Error('network down'),
    );

    const outcome = await submit(server, await ownItemRead(server));

    expect(outcome).toEqual({ status: 'failed' });
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      'Something went wrong sending your suggestion. Please try again.',
    );
  });

  // The 10/hour limit is a top-level GraphQL error, not a union member.
  it('recognises the rate limit even though it is not a union member', async () => {
    const outcome = await submit(
      new EdgeServer().fails(
        CreateItemEditSuggestionDocument,
        aRefusal('OPERATION_RATE_LIMITED', { retryAfter: 600 }),
      ),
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
      const server = writing({ canEdit: true, canSuggest: false });

      const outcome = await submit(
        server,
        await ownItemRead(server, 'One gallon'),
      );

      expect(outcome).toEqual({ status: 'updated' });
      // With the version the form opened on, so an edit made since is refused,
      // and the field the form emptied as null, which clears it.
      expect(server.requestsFor(UpdateItemDocument)).toEqual([
        {
          input: {
            id: 'item-1',
            version: 1,
            name: 'Skim Milk',
            description: null,
          },
        },
      ]);
    });

    it('sends no direct edit that no read of the item saw', async () => {
      const server = writing({ canEdit: true, canSuggest: false });

      const outcome = await submit(
        server,
        snapshot({ canEdit: true, canSuggest: false }),
      );

      expect(outcome).toEqual({ status: 'failed' });
      expect(server.requestsFor(UpdateItemDocument)).toEqual([]);
    });

    it('hands a write refused as changed elsewhere back to the form, unalerted', async () => {
      const server = new EdgeServer().answers(UpdateItemDocument, {
        updateItem: {
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
          message: 'stale',
        },
      });

      const outcome = await submit(server, await ownItemRead(server));

      expect(outcome).toMatchObject({
        status: 'conflict',
        failure: { code: ErrorCode.VersionConflict },
      });
      expect(alertService.alert).not.toHaveBeenCalled();
    });

    // canEdit=false does not imply "suggest": a PRIVATE item the user doesn't
    // own — a housemate's pantry entry, a recipe ingredient — reaches the form
    // with both flags false. createItemEditSuggestion takes PUBLIC items only, so
    // sending one would spend one of just 10 per hour to earn a ValidationError.
    it('sends nothing for an item that accepts neither write path', async () => {
      const server = suggesting();

      const outcome = await submit(
        server,
        snapshot({ canEdit: false, canSuggest: false }),
      );

      expect(outcome).toEqual({ status: 'readOnly' });
      expect(server.requestsFor(CreateItemEditSuggestionDocument)).toEqual([]);
      expect(alertService.alert).toHaveBeenCalledWith(
        "This item can't be edited",
        expect.stringContaining('public catalog'),
      );
    });

    // The Forbidden fallback is not unconditional. A stale canEdit tells us the
    // cached rights are wrong, which is no reason to assume the item can take a
    // suggestion — burning the same budget on the same guaranteed rejection.
    it('does not fall back to a suggestion the item cannot take', async () => {
      const server = suggesting().answers(UpdateItemDocument, {
        updateItem: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'Not yours',
        },
      });

      const outcome = await submit(server, await ownItemRead(server));

      expect(outcome).toEqual({ status: 'readOnly' });
      expect(server.requestsFor(UpdateItemDocument)).toHaveLength(1);
      expect(server.requestsFor(CreateItemEditSuggestionDocument)).toEqual([]);
    });

    // An admin on a public item holds both rights. The app uses no admin
    // rights, so the edit goes for review like anyone else's.
    it('suggests on a public item even when the viewer may edit it', async () => {
      const server = writing({ canEdit: true, canSuggest: true });

      const outcome = await submit(
        server,
        snapshot({ canEdit: true, canSuggest: true }),
      );

      expect(outcome).toEqual({ status: 'suggested' });
      expect(server.requestsFor(CreateItemEditSuggestionDocument)).toHaveLength(
        1,
      );
      expect(server.requestsFor(UpdateItemDocument)).toEqual([]);
    });
  });
});
