import { useEffect, useEffectEvent, useState } from 'react';
import {
  skipToken,
  useFragment,
  useMutation,
  useQuery,
} from '@apollo/client/react';

import { CreateItemDocument } from '#operations/item/item.generated';
import {
  ItemByLookupDocument,
  UseSearchResults_ItemFragmentDoc,
  type ItemByLookupQuery,
  type UseSearchResults_ItemFragment,
} from './useSearchResults.generated';
import { UpcFormat } from '#graphql/generated/schemaTypes';
import { useBottomSheetState } from '#features/barcode/store/barcodeScannerStore';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import type { BarcodeSource } from '#features/barcode/types';
import { settleMutation } from '#apollo/utils/settleMutation';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { useTranslation } from '#i18n';
import { useImageUpload } from '#hooks/data/useImageUpload';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { mapFormToCreateItemInput } from '#features/barcode/graphql/createItemInput';
import { errorService } from '#services/errorService';
import { Telemetry } from '#services/telemetry';
import { alertService } from '#services/alertService';
import type {
  AddItemFieldRefusal,
  AddItemSubmitPayload,
  SelectedImage,
} from '#features/catalog/types';
import { isNetworkError } from '#utils/isNetworkError';
import { firstNonBlank } from '#domain/firstNonBlank';
import { toShownNutrition } from '#domain/nutrition';
import { useIsApiUnavailable } from '#store/useAppStore';
import {
  type CategoryIndex,
  useCategoryIndex,
} from '#entities/category/categoryData';
import {
  measureIn,
  type UnitIndex,
  unitOfAmount,
  useUnitIndex,
} from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { useScanHomeId } from './useScanHomeId';

// `format` is the scanner's normalized barcode format; an empty or unknown one
// (a deep link's) falls through to `undefined` and the API auto-detects.
const mapVisionCameraFormatToUpcFormat = (
  format?: string,
): UpcFormat | undefined => {
  switch (format) {
    case 'ean-13':
      return UpcFormat.Ean_13;
    case 'ean-8':
      return UpcFormat.Ean_8;
    case 'upc-a':
      return UpcFormat.UpcA;
    case 'upc-e':
      return UpcFormat.UpcE;
    case undefined:
    default:
      return undefined; // Let API auto-detect
  }
};

type LookupNode = ItemByLookupQuery['itemsConnection']['edges'][number]['node'];
type CreatedItem = UseSearchResults_ItemFragment;

/** A lookup's node, or a created item, which has none of the scanned pack's facts. */
type ResultItem = CreatedItem &
  Partial<Pick<LookupNode, Exclude<keyof LookupNode, keyof CreatedItem>>>;

/**
 * The card's full-width image: the primary photo, first in gallery order, at
 * its original size; else `imageUrl`, the item's only image. Each carries its
 * own credit.
 */
const cardImageOf = ({
  photos,
  imageUrl,
  imageCredit,
}: ResultItem): ScannedItem['image'] => {
  const [photo] = photos ?? [];
  if (photo) return { url: photo.url, credit: photo.imageCredit ?? undefined };
  const url = firstNonBlank(imageUrl);
  return url ? { url, credit: imageCredit ?? undefined } : undefined;
};

/** The item's nutrition under the app's names. */
const nutritionOf = ({
  shownNutrition,
}: ResultItem): ScannedItem['nutrition'] => {
  if (!shownNutrition) return undefined;
  return toShownNutrition(shownNutrition) ?? undefined;
};

/**
 * A lookup's item as a scan result. On a barcode lookup the size, its kind, its
 * unit and `variationBrand` are the scanned barcode's own (API
 * `barcodePackage`), so nothing here borrows another pack's figure or brand.
 */
const convertToScannedItem = (
  item: ResultItem,
  { units, categories }: { units: UnitIndex; categories: CategoryIndex },
  scannedCode: string,
  brandNameOverride?: string,
): ScannedItem => ({
  id: item.id,
  conceptIds: item.ancestors?.map(concept => concept.id) ?? [],
  name: item.name,
  description: firstNonBlank(item.description),
  imageUrl: firstNonBlank(item.imageUrl),
  image: cardImageOf(item),
  nutrition: nutritionOf(item),
  canEdit: item.canEdit,
  canSuggest: item.canSuggest,
  upc: scannedCode,
  variationId: item.matchedVariation?.id,
  source: firstNonBlank(item.matchedVariation?.source),
  netWeight: item.netWeight?.value,
  netWeightKind: item.netWeightKind ?? undefined,
  displayUnit: unitOfAmount(units, item.netWeight) ?? undefined,
  packageSize: item.packageSize
    ? measureIn(units, item.packageSize)
    : undefined,
  packs: item.packs
    ? {
        count: item.packs.count,
        each: measureIn(units, item.packs.each),
        container: heldEntry(units, item.packs.container),
      }
    : undefined,
  trackingUnit: heldEntry(units, item.trackingUnit) ?? undefined,
  preferredUnit: heldEntry(units, item.preferredTrackingUnit) ?? undefined,
  suggestedPackageUnit:
    heldEntry(units, item.suggestedPackageUnit) ?? undefined,
  // The brand typed into the create form is the item's; a scan's is the
  // barcode's own.
  brandName: brandNameOverride ?? item.variationBrand?.name,
  brandId: brandNameOverride ? undefined : item.variationBrand?.id,
  brandParentName: brandNameOverride
    ? undefined
    : item.variationBrand?.parent?.name,
  type: item.type,
  storageState: item.storageState,
  shelfLifeDays: item.shelfLifeDays ?? undefined,
  shelfLifeOpenedDays: item.shelfLifeOpenedDays ?? undefined,
  tags: item.tags,
  categories: item.categories.flatMap(c => {
    const category = categories.get(c.category.id);
    return category
      ? [{ id: category.id, name: category.name, isPrimary: c.isPrimary }]
      : [];
  }),
});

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
 * `pantryId` is where an add from the result lands, so the lookup can report the
 * unit that pantry would count the item in. `list` is the one the scan is for,
 * `withPrices` where store mode shops it with prices shown. `source` is where
 * the scan started, for its count.
 */
export const useSearchResults = (
  barcode: string,
  format?: string,
  pantryId?: string,
  list?: { id: string; withPrices: boolean },
  source?: BarcodeSource,
) => {
  const { t } = useTranslation('barcode');
  const upcFormat = mapVisionCameraFormatToUpcFormat(format);
  const { showBottomSheet, hideBottomSheet } = useBottomSheetState();
  const { uploadItemImages } = useImageUpload();

  const [created, setCreated] = useState<Created | null>(null);
  const createdId = created?.barcode === barcode ? created.id : null;

  const [addNewItem, { loading: addingItem }] = useMutation(CreateItemDocument);
  // The household's dietary alerts ride the lookup when there is a household,
  // and in store mode its prices and the list's store they are compared at.
  const homeId = useScanHomeId(list?.id);
  const withPrices = !!list?.withPrices;
  const homeVariables = homeId
    ? {
        homeId,
        withHome: true,
        withPrices,
      }
    : {};
  // A store's shelf price is no household's, so it rides with or without one.
  const withShelfPrices = useFeatureFlag('storeShelfPrices') && withPrices;

  const {
    data: upcData,
    loading: upcLoading,
    error: upcError,
    refetch: refetchUpc,
  } = useQuery(ItemByLookupDocument, {
    variables: {
      lookup: { barcode: { code: barcode, format: upcFormat } },
      pantryId,
      ...homeVariables,
      withShelfPrices,
    },
    // `itemsConnection` is keyed by `filters`, so another code's result never serves this
    // one; network-only is for a code the catalog has gained or changed since.
    fetchPolicy: 'network-only',
    refetchOn: false,
  });

  // Apollo keeps the previous code's data while the next one loads.
  const upcItem = upcLoading
    ? undefined
    : upcData?.itemsConnection.edges[0]?.node;

  // A failed UPC lookup is not a miss, so an empty SKU answer never follows it.
  const skuSkipped = upcLoading || !!upcItem || !!upcError;
  const {
    data: skuData,
    loading: skuLoading,
    error: skuError,
    refetch: refetchSku,
  } = useQuery(
    ItemByLookupDocument,
    skuSkipped
      ? skipToken
      : {
          variables: {
            lookup: { storeSku: { sku: barcode } },
            pantryId,
            ...homeVariables,
            withShelfPrices,
          },
          fetchPolicy: 'network-only', // As the UPC lookup above.
          refetchOn: false,
        },
  );

  // A skipped query keeps its last run's data, which may be another code's.
  const skuAnswer = skuSkipped || skuLoading ? undefined : skuData;
  const skuItem = skuAnswer?.itemsConnection.edges[0]?.node;
  const lookupError = upcError ?? (skuSkipped ? undefined : skuError);

  // Read live, so an edit of the created item reaches the card.
  const createdRead = useFragment({
    fragment: UseSearchResults_ItemFragmentDoc,
    fragmentName: 'useSearchResults_item',
    from: createdId ? { __typename: 'Item', id: createdId } : null,
  });

  const found: ResultItem | undefined = upcItem ?? skuItem;
  const reference = { units: useUnitIndex(), categories: useCategoryIndex() };
  const item: ScannedItem | null =
    createdRead.complete && created
      ? convertToScannedItem(
          createdRead.data,
          reference,
          barcode,
          created.brandName,
        )
      : found
      ? convertToScannedItem(found, reference, barcode)
      : null;

  // Before the SKU lookup answers, it is running or about to.
  const loading = upcLoading || (!skuSkipped && !skuAnswer && !skuError);
  // A failed lookup may bring the last "none" with it, which is no answer now.
  const unmatched = !!skuAnswer && !skuError && !skuItem;
  const missed = unmatched && !createdId;

  // Null while a lookup runs, so a retry's answer counts as its own.
  const result = found
    ? 'matched'
    : unmatched
    ? 'unmatched'
    : lookupError
    ? 'failed'
    : null;
  const countScan = useEffectEvent((answer: NonNullable<typeof result>) => {
    Telemetry.trackEvent('barcode_scanned', { source, result: answer });
  });
  useEffect(() => {
    if (result) countScan(result);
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

  // Re-runs the query that failed; its outcome reaches the result above, so the
  // promise carries nothing to handle.
  const handleRetry = () => {
    if (upcError) {
      refetchUpc().catch(() => {});
    } else if (skuError) {
      refetchSku().catch(() => {});
    }
  };

  return {
    item,
    loading,
    error: lookupError ? errorCopy : null,
    addingItem,
    handleAddItem,
    handleRetry,
  };
};
