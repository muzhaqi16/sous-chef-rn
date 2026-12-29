import { useEffect, useEffectEvent, useState } from 'react';
import { useMutation } from '@apollo/client/react';

import { CreateItemDocument } from '#operations/item/item.generated';
import { useBottomSheetState } from '#features/barcode/store/barcodeScannerStore';
import type { BarcodeSource } from '#features/barcode/types';
import { settleMutation } from '#apollo/utils/settleMutation';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { useTranslation } from '#i18n';
import { useImageUpload } from '#hooks/data/useImageUpload';
import { mapFormToCreateItemInput } from '#features/barcode/graphql/createItemInput';
import { errorService } from '#services/errorService';
import { alertService } from '#services/alertService';
import type {
  AddItemFieldRefusal,
  AddItemSubmitPayload,
  SelectedImage,
} from '#features/catalog/types';
import { isNetworkError } from '#utils/isNetworkError';
import { useIsApiUnavailable } from '#store/useAppStore';
import {
  countScan,
  useCreatedProduct,
  useProductLookup,
  type LookupScope,
} from './useProductLookup';

/** The item the scan's form created, the code it was made for, and its brand. */
interface Created {
  id: string;
  barcode: string;
  brandName?: string;
}

/** A failed lookup, and whether the app was blocking uncached reads when it landed. */
interface LabelledError {
  error: unknown;
  neverAsked: boolean;
}

/**
 * One code's product for the card, and the new-item form for a code nobody
 * knows. `source` is where the scan started, for its count. `isHeld` is a
 * product a list of scans already looked up: it is read, not asked for again.
 */
export const useSearchResults = (
  barcode: string,
  format?: string,
  pantryId?: string,
  list?: LookupScope['list'],
  source?: BarcodeSource,
  isHeld = false,
) => {
  const { t } = useTranslation('barcode');
  const { showBottomSheet, hideBottomSheet } = useBottomSheetState();
  const { uploadItemImages } = useImageUpload();

  const [created, setCreated] = useState<Created | null>(null);
  const createdHere = created?.barcode === barcode ? created : null;

  const [addNewItem, { loading: addingItem }] = useMutation(CreateItemDocument);
  const lookup = useProductLookup(
    barcode,
    format,
    { pantryId, list },
    isHeld ? 'cache-first' : 'network-only',
  );
  const { item: found, unmatched, error: lookupError } = lookup;
  const item = useCreatedProduct(createdHere) ?? found;

  const missed = unmatched && !createdHere;

  // Null while a lookup runs, so a retry's answer counts as its own.
  const result = found
    ? 'matched'
    : unmatched
    ? 'unmatched'
    : lookupError
    ? 'failed'
    : null;
  // The list has counted the ones it holds.
  const count = useEffectEvent((answer: NonNullable<typeof result>) => {
    if (!isHeld) countScan(source, answer);
  });
  useEffect(() => {
    if (result) count(result);
  }, [barcode, result]);

  // Offline, `offlineReadLink` answers the uncached lookup itself. Read when the
  // error lands, so reconnecting doesn't relabel that answer.
  const apiUnavailable = useIsApiUnavailable();
  const [labelled, setLabelled] = useState<LabelledError | null>(null);
  if (lookupError && labelled?.error !== lookupError) {
    setLabelled({ error: lookupError, neverAsked: apiUnavailable });
  }
  const neverAsked =
    labelled !== null && labelled.error === lookupError && labelled.neverAsked;
  // `isNetworkError` covers the request timeout too. The server's own message is
  // unlocalized English, so the copy is always the app's.
  const errorCopy =
    neverAsked || isNetworkError(lookupError)
      ? t('errors.networkError')
      : t('errors.codes.genericRetry');

  // The create sheet stands open while both lookups have missed, and starts
  // closed whatever an earlier scan left it. A failed lookup is not a miss: the
  // product may well exist, so the screen offers a retry instead.
  useEffect(() => {
    if (missed) showBottomSheet();
    else hideBottomSheet();
  }, [missed, showBottomSheet, hideBottomSheet]);

  /**
   * Uploads the form's photos to the item it created; each confirm answers the
   * item, so the card shows the one starred as main, else the first.
   */
  const uploadCreatedItemImages = async (
    itemId: string,
    photos: SelectedImage[],
  ) => {
    if (photos.length === 0) return;
    try {
      // One batch: the presign endpoint caps at 20 a minute, and a call per
      // photo would alert once each after the cap trips.
      await uploadItemImages(photos, itemId);
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Error handling pending image upload:',
      });
    }
  };

  const handleAddItem = async (
    formData: AddItemSubmitPayload,
  ): Promise<AddItemFieldRefusal | undefined> => {
    const settled = await settleMutation(
      () =>
        addNewItem({
          variables: { input: mapFormToCreateItemInput(formData) },
        }),
      {
        document: CreateItemDocument,
        fallback: t('errors.addItemFailed'),
        present: 'none',
      },
    );
    const payload =
      settled.status === 'applied' ? appliedPayload(settled.data) : null;
    if (payload) {
      // The brand typed into the form is the new item's.
      setCreated({
        id: payload.item.id,
        barcode,
        brandName: formData.brandName,
      });
      hideBottomSheet();
      await uploadCreatedItemImages(payload.item.id, formData.selectedImages);
      return undefined;
    }

    const { failure } = settled;
    if (settled.status !== 'failed' || !failure) return undefined;
    // An invalid barcode is the user's to fix, so it lands on the field.
    if (failure.field === 'primaryUpc') {
      return { field: 'upc', message: t('errors.field.primaryUpc') };
    }
    alertService.alert(failure.title, failure.body);
    return undefined;
  };

  return {
    item,
    loading: lookup.loading,
    error: lookupError ? errorCopy : null,
    addingItem,
    handleAddItem,
    handleRetry: lookup.retry,
  };
};
