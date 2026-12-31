import { useTranslation } from '#i18n';
import { useMutation } from '@apollo/client/react';
import {
  CreateItemEditSuggestionDocument,
  UpdateItemDocument,
} from '#features/catalog/hooks/useSuggestItemEdit.generated';
import { useImageUpload } from '#hooks/data/useImageUpload';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import {
  settleMutation,
  type SettledFailure,
} from '#apollo/utils/settleMutation';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import {
  ErrorCode,
  type ItemClassificationInput,
  type PackageInfoInput,
  type ProductDetailsInput,
  type SuggestibleItemChangesInput,
} from '#graphql/generated/schemaTypes';
import {
  buildItemChanges,
  type EditableItemSnapshot,
  type ItemChanges,
} from '#domain/items/suggestItemChanges';
import { writesItemDirectly } from '#domain/itemWriteAccess';
import type { AddItemSubmitPayload } from '#features/catalog/types';
import { itemUpdateInput } from '#features/catalog/offline/itemEditData';
import { errorService } from '#services/errorService';
import { presentFailure } from '#utils/errors/presentFailure';

export type ItemEditResult =
  | { status: 'suggested' }
  | { status: 'duplicate' }
  | { status: 'updated' }
  | { status: 'imagesOnly' }
  /** Nothing to suggest, which the person was told. */
  | { status: 'noChanges' }
  /** Nothing changed on an item they write themselves: it is saved as it is. */
  | { status: 'unchanged' }
  | { status: 'readOnly' }
  /** The item changed since the form opened; the caller offers a refresh. */
  | { status: 'conflict'; failure: SettledFailure }
  | { status: 'failed' };

const FAILED: ItemEditResult = { status: 'failed' };

const isEmpty = (group: object) => Object.keys(group).length === 0;

/** The API's input for `changes`: a group goes only where a field in it changed. */
function changesInput({
  storageState,
  tags,
  primaryUpc,
  shelfLifeDays,
  shelfLifeOpenedDays,
  netWeight,
  baseDimension,
  replacesBrandId,
  ...item
}: ItemChanges): SuggestibleItemChangesInput {
  const classification: ItemClassificationInput = {
    ...(storageState === undefined ? {} : { storageState }),
    ...(tags === undefined ? {} : { tags: [...tags] }),
  };
  const productDetails: ProductDetailsInput = {
    ...(primaryUpc === undefined ? {} : { primaryUpc }),
    ...(shelfLifeDays === undefined ? {} : { shelfLifeDays }),
    ...(shelfLifeOpenedDays === undefined ? {} : { shelfLifeOpenedDays }),
  };
  const packageInfo: PackageInfoInput = {
    ...(netWeight === undefined
      ? {}
      : {
          netWeight: netWeight && {
            value: netWeight.value,
            unit: netWeight.unit,
          },
          netWeightKind: netWeight?.kind ?? null,
        }),
    ...(baseDimension === undefined ? {} : { baseDimension }),
  };
  return {
    ...item,
    ...(isEmpty(classification) ? {} : { classification }),
    ...(isEmpty(productDetails) ? {} : { productDetails }),
    ...(isEmpty(packageInfo) ? {} : { packageInfo }),
    ...(replacesBrandId === undefined
      ? {}
      : { brandOps: { removeBrandIds: [replacesBrandId] } }),
  };
}

export function useSuggestItemEdit() {
  const { t } = useTranslation('catalog');
  // `uploading` has to be part of the returned `loading`: the photos-only path
  // runs no mutation at all, so without it the submit button stays live for the
  // whole upload and a second tap re-uploads the same files as new image rows.
  const { uploadItemImages, uploading } = useImageUpload();

  const [suggestEdit, { loading: suggesting }] = useMutation(
    CreateItemEditSuggestionDocument,
  );
  const [updateItem, { loading: updating }] = useMutation(UpdateItemDocument);

  const failureCopy = {
    fallback: t('suggestItemEdit.failedBody'),
    title: t('labels.couldnTSendThat'),
    copy: {
      [ErrorCode.NotFound]: {
        title: t('errors.itemNotFound'),
        body: t('labels.thisItemIsnTInTheCatalogAnyMoreItMayHaveBeenRemoved'),
      },
    },
  };

  const submitEdit = async (
    original: EditableItemSnapshot,
    formData: AddItemSubmitPayload,
  ): Promise<ItemEditResult> => {
    const note =
      typeof formData.editReason === 'string' ? formData.editReason.trim() : '';
    const images = Array.isArray(formData.selectedImages)
      ? formData.selectedImages
      : [];
    const { changes, hasChanges } = buildItemChanges(original, formData, {
      mayClear: writesItemDirectly(original),
    });

    // Block a no-op before it reaches the wire: the server answers `{}` with a
    // ValidationError *and* spends one of only 10 suggestions per hour.
    if (!hasChanges) {
      if (images.length === 0) {
        if (writesItemDirectly(original)) return { status: 'unchanged' };
        alertService.alert(
          t('suggestItemEdit.noChangesTitle'),
          t('suggestItemEdit.noChangesBody'),
        );
        return { status: 'noChanges' };
      }
      const uploaded = await uploadImages(
        uploadItemImages,
        images,
        original.id,
      );
      // Photos are the entire submission on this path, so zero uploaded is a
      // failed submission — telling the user it was received would close the
      // form over a batch that never left the device.
      if (uploaded === 0) return FAILED;
      // Only the owner's photo lands APPROVED; a suggester's waits PENDING,
      // seen by them alone until an admin approves it.
      toastService.success(
        writesItemDirectly(original)
          ? t('suggestItemEdit.photosOnlyBody')
          : t('suggestItemEdit.photosForReviewBody'),
      );
      return { status: 'imagesOnly' };
    }

    // Each write path hard-fails when picked wrongly, so route on the server's
    // own predicates, not visibility; an admin on a public item has both and
    // suggests like anyone else.
    if (writesItemDirectly(original)) {
      const input = itemUpdateInput(original, changesInput(changes));
      const settled = await settleMutation(
        () =>
          input
            ? updateItem({ variables: { input } })
            : Promise.reject(new UnreadVersionError('Item')),
        { document: UpdateItemDocument, ...failureCopy, present: 'none' },
      );
      // Forbidden means the cached canEdit was stale (the item was published,
      // or ownership changed). This snapshot offered no suggestion, so the
      // read-only answer below takes it.
      if (settled.failure?.code !== ErrorCode.Forbidden) {
        if (settled.failure) {
          if (settled.failure.refusal?.kind === 'versionConflict') {
            return { status: 'conflict', failure: settled.failure };
          }
          presentFailure(settled.failure);
          return FAILED;
        }
        await uploadImages(uploadItemImages, images, original.id);
        toastService.success(t('suggestItemEdit.updatedBody'));
        return { status: 'updated' };
      }
    }

    // Last line of defence: `createItemEditSuggestion` takes PUBLIC items only, and
    // a rejected attempt still costs one of the 10 per hour. A PRIVATE item
    // this user doesn't own arrives with both flags false.
    if (!original.canSuggest) {
      alertService.alert(
        t('suggestItemEdit.readOnlyTitle'),
        t('suggestItemEdit.readOnlyBody'),
      );
      return { status: 'readOnly' };
    }

    const settled = await settleMutation(
      () =>
        suggestEdit({
          variables: {
            input: {
              itemId: original.id,
              note,
              changes: changesInput(changes),
            },
          },
        }),
      {
        document: CreateItemEditSuggestionDocument,
        ...failureCopy,
        copy: {
          ...failureCopy.copy,
          // The 5-pending cap is the only conflict a suggestion meets.
          [ErrorCode.Conflict]: {
            title: t('suggestItemEdit.pendingCapTitle'),
            body: t('suggestItemEdit.pendingCapBody'),
          },
        },
      },
    );
    const payload = appliedPayload(settled.data);
    if (settled.status === 'failed' || !payload) return FAILED;
    // The server collapses a byte-identical pending suggestion onto the
    // existing one and silently drops the new note, so a note that differs
    // from what we sent is the only signal that nothing new was recorded.
    const collapsed = payload.itemEditSuggestion.note.trim() !== note;

    await uploadImages(uploadItemImages, images, original.id);
    if (collapsed) toastService.info(t('suggestItemEdit.duplicateBody'));
    else toastService.success(t('suggestItemEdit.sentBody'));
    return { status: collapsed ? 'duplicate' : 'suggested' };
  };

  return { submitEdit, loading: suggesting || updating || uploading };
}

/**
 * Returns how many photos actually landed. `uploadItemImages` stops at the
 * first fatal failure and returns a short array, alerting with the specific
 * reason itself — callers only decide what to report.
 */
async function uploadImages(
  upload: ReturnType<typeof useImageUpload>['uploadItemImages'],
  images: AddItemSubmitPayload['selectedImages'],
  itemId: string,
): Promise<number> {
  if (images.length === 0) return 0;
  let result;
  try {
    result = await upload(images, itemId);
  } catch (error) {
    errorService.reportError(error, {
      operation: 'Error uploading item images:',
    });
  }
  return !result ? 0 : result.length;
}
