import {
  skipToken,
  useApolloClient,
  useFragment,
  useQuery,
} from '@apollo/client/react';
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
import { firstNonBlank } from '#domain/firstNonBlank';
import { toShownNutrition } from '#domain/nutrition';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import type { BarcodeSource } from '#features/barcode/types';
import {
  UpcFormat,
  type ItemLookupInput,
} from '#graphql/generated/schemaTypes';
import { type CatalogNameOf, useCatalogName } from '#hooks/data/useCatalogName';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { Telemetry } from '#services/telemetry';
import { heldEntry } from '#utils/heldEntry';
import {
  ItemByLookupDocument,
  UseSearchResults_ItemFragmentDoc,
  type ItemByLookupQuery,
  type ItemByLookupQueryVariables,
  type UseSearchResults_ItemFragment,
} from './useSearchResults.generated';
import { useScanHomeId } from './useScanHomeId';

// `format` is the scanner's normalized barcode format; an empty or unknown one
// (a deep link's) falls through to `undefined` and the API auto-detects.
const upcFormatOf = (format?: string): UpcFormat | undefined => {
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
type FoundProduct = CreatedItem &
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
}: FoundProduct): ScannedItem['image'] => {
  const [photo] = photos ?? [];
  if (photo) return { url: photo.url, credit: photo.imageCredit ?? undefined };
  const url = firstNonBlank(imageUrl);
  return url ? { url, credit: imageCredit ?? undefined } : undefined;
};

/** The item's nutrition under the app's names. */
const nutritionOf = ({
  shownNutrition,
}: FoundProduct): ScannedItem['nutrition'] => {
  if (!shownNutrition) return undefined;
  return toShownNutrition(shownNutrition) ?? undefined;
};

/**
 * A lookup's item as a scan result. On a barcode lookup the size, its kind, its
 * unit and `variationBrand` are the scanned barcode's own (API
 * `barcodePackage`), so nothing here borrows another pack's figure or brand.
 */
const toScannedItem = (
  item: FoundProduct,
  {
    units,
    categories,
    nameOf,
  }: {
    units: UnitIndex;
    categories: CategoryIndex;
    nameOf: CatalogNameOf;
  },
  scannedCode: string,
  brandNameOverride?: string,
): ScannedItem => ({
  id: item.id,
  conceptIds: item.ancestors?.map(concept => concept.id) ?? [],
  name: nameOf(item),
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

/** Where a scan's lookup is made for. */
export interface LookupScope {
  /** Where an add lands, so the lookup reports the unit it would be counted in. */
  pantryId?: string;
  /**
   * The list the scan is for, `withPrices` where store mode shops it with
   * prices shown.
   */
  list?: { id: string; withPrices: boolean };
}

const barcodeLookup = (code: string, format?: string): ItemLookupInput => ({
  barcode: { code, format: upcFormatOf(format) },
});
const storeSkuLookup = (code: string): ItemLookupInput => ({
  storeSku: { sku: code },
});

/** What every lookup for `scope` is asked with, so each reads the others' answers. */
function useLookupVariables({ pantryId, list }: LookupScope) {
  // The household's dietary alerts ride the lookup when there is a household,
  // and in store mode its prices and the list's store they are compared at.
  const homeId = useScanHomeId(list?.id);
  const withPrices = !!list?.withPrices;
  // A store's shelf price is no household's, so it rides with or without one.
  const withShelfPrices = useFeatureFlag('storeShelfPrices') && withPrices;
  return (lookup: ItemLookupInput): ItemByLookupQueryVariables => ({
    lookup,
    pantryId,
    ...(homeId ? { homeId, withHome: true, withPrices } : {}),
    withShelfPrices,
  });
}

const useReference = () => ({
  units: useUnitIndex(),
  categories: useCategoryIndex(),
  nameOf: useCatalogName(),
});

/**
 * The item a scan's form created, as the product scanned: read live, so an edit
 * of it reaches the card. Null with none.
 */
export function useCreatedProduct(
  created: { id: string; barcode: string; brandName?: string } | null,
): ScannedItem | null {
  const reference = useReference();
  const read = useFragment({
    fragment: UseSearchResults_ItemFragmentDoc,
    fragmentName: 'useSearchResults_item',
    from: created ? { __typename: 'Item', id: created.id } : null,
  });
  return read.complete && created
    ? toScannedItem(read.data, reference, created.barcode, created.brandName)
    : null;
}

const productIn = (
  data: ItemByLookupQuery | undefined,
): FoundProduct | undefined => data?.itemsConnection.edges[0]?.node;

/**
 * Looks one code up: by its barcode, then as a store's own code where no
 * barcode matches. `network-only` is for a code the catalog has gained or
 * changed since; `cache-first` reads what was answered for it before. No code
 * asks nothing.
 */
export function useProductLookup(
  code: string | null,
  format: string | undefined,
  scope: LookupScope,
  fetchPolicy: 'network-only' | 'cache-first',
) {
  const reference = useReference();
  const variablesFor = useLookupVariables(scope);
  // `itemsConnection` is keyed by `filters`, so another code's result never
  // serves this one.
  const upc = useQuery(
    ItemByLookupDocument,
    code === null
      ? skipToken
      : {
          variables: variablesFor(barcodeLookup(code, format)),
          fetchPolicy,
          refetchOn: false,
        },
  );
  // Apollo keeps the previous code's data while the next one loads.
  const byBarcode =
    code === null || upc.loading ? undefined : productIn(upc.data);

  // A failed barcode lookup is not a miss, so an empty SKU answer never follows it.
  const skuSkipped = code === null || upc.loading || !!byBarcode || !!upc.error;
  const sku = useQuery(
    ItemByLookupDocument,
    skuSkipped
      ? skipToken
      : {
          variables: variablesFor(storeSkuLookup(code)),
          fetchPolicy,
          refetchOn: false,
        },
  );
  // A skipped query keeps its last run's data, which may be another code's.
  const skuAnswer = skuSkipped || sku.loading ? undefined : sku.data;
  const found = byBarcode ?? productIn(skuAnswer);
  const error: unknown = upc.error ?? (skuSkipped ? undefined : sku.error);

  return {
    item: code !== null && found ? toScannedItem(found, reference, code) : null,
    error,
    // Before the SKU lookup answers, it is running or about to.
    loading: upc.loading || (!skuSkipped && !skuAnswer && !sku.error),
    // A failed lookup may bring the last "none" with it, which is no answer now.
    unmatched: !!skuAnswer && !sku.error && !found,
    /**
     * Asks again for what failed; its outcome reaches the result above, so the
     * promise carries nothing to handle.
     */
    retry: () => {
      const failed = upc.error ? upc : sku.error ? sku : null;
      failed?.refetch().catch(() => {});
    },
  };
}

/**
 * Looks codes up one at a time as they come, as `useProductLookup` does; null
 * where nobody knows the code. A lookup that got no answer rejects.
 */
export function useAskForProduct(scope: LookupScope) {
  const client = useApolloClient();
  const reference = useReference();
  const variablesFor = useLookupVariables(scope);
  return async (
    code: string,
    format: string | undefined,
    fetchPolicy: 'network-only' | 'cache-first',
  ): Promise<ScannedItem | null> => {
    const ask = async (lookup: ItemLookupInput) => {
      const { data, error } = await client.query({
        query: ItemByLookupDocument,
        variables: variablesFor(lookup),
        fetchPolicy,
      });
      const found = productIn(data);
      // A failed lookup is not a miss: nobody has said the code is unknown.
      if (!found && error) throw error;
      return found;
    };
    const found =
      (await ask(barcodeLookup(code, format))) ??
      (await ask(storeSkuLookup(code)));
    return found ? toScannedItem(found, reference, code) : null;
  };
}

/** Counts a code looked up, by where its scan started and what came of it. */
export const countScan = (
  source: BarcodeSource | undefined,
  result: 'matched' | 'unmatched' | 'failed',
) => Telemetry.trackEvent('barcode_scanned', { source, result });
