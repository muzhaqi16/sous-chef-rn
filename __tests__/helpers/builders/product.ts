/**
 * Products a barcode or a store SKU finds, in the app's terms, as the server
 * answers the scan's lookup. A test states only what it turns on: a product is
 * a public catalog item anyone may suggest an edit to and only its creator
 * edits, counted in pieces, with no photo, size, pack, brand, nutrition or
 * barcode record of its own, and nothing the home avoids in it. Every other
 * field is the server's, completed from the SDL.
 */
import type { Unmasked } from '@apollo/client/masking';
import type { NetWeightKind } from '#domain/items/createItemMapping';
import type { ItemByLookupQuery } from '#features/barcode/hooks/useSearchResults.generated';
import {
  DietaryAlertState,
  ExternalSource,
  RestrictionSeverity,
  type Intolerance,
} from '#graphql/generated/schemaTypes';
import type { PhotoCreditValue } from '#types/attribution';
import type { MockPart } from '../apolloMockProvider';
import { type ItemNames, namesConnection } from './itemNames';
import { namedUnit, theReference, unitIdOf } from './reference';
import type { Seed } from './seed';
import type { FigureSeed, MeasureSeed, UnitSeed } from './pantry';

/** What a product costs on a store's shelf, in US dollars unless said. */
export interface ShelfPriceSeed {
  store: { id: string; name: string };
  price: number;
  currencyCode?: string;
}

/** A licensed photo, by its original's address. */
export interface PhotoSeed {
  url: string;
  credit?: PhotoCreditValue;
}

export interface ProductSeed {
  id: string;
  name?: string;
  /** Its name in other languages. */
  names?: ItemNames;
  /** The concepts above it, nearest first. */
  conceptIds?: readonly string[];
  /** The scanned barcode's own record, and where its facts came from. */
  record?: { id: string; upc?: string; source?: ExternalSource };
  /** The scanned barcode's brand, and the company it is part of. */
  brand?: { id: string; name: string; partOf?: string };
  /** Its only image, which its photos' thumbnail replaces. */
  imageUrl?: string;
  imageCredit?: PhotoCreditValue;
  /** Its photos in gallery order, the primary first. */
  photos?: readonly PhotoSeed[];
  canEdit?: boolean;
  canSuggest?: boolean;
  /** The figure its label states, in that unit, and what it measures. */
  netWeight?: FigureSeed & { kind: NetWeightKind };
  /** The package's size, as each unit system reads it. */
  packageSize?: MeasureSeed;
  /** The pieces its label states, each of a size, in a container by symbol. */
  packs?: { count: number; each: MeasureSeed; container?: string };
  /** The unit an add naming none counts it in; a piece unless said. */
  countsIn?: UnitSeed;
  /** The unit it is counted in by preference; none unless said. */
  preferredUnit?: string;
  /** Its current price at each store, which a store-mode lookup carries. */
  shelfPrices?: readonly ShelfPriceSeed[];
  /** The allergies of the home's members it holds, by their membership. */
  allergyOf?: readonly { memberId: string; intolerance: Intolerance }[];
}

type LookupAnswer = MockPart<Unmasked<ItemByLookupQuery>>;

type LookupNode = NonNullable<
  NonNullable<NonNullable<LookupAnswer['itemsConnection']>['edges']>[number]
>['node'];

type MeasureRow = NonNullable<NonNullable<LookupNode>['packageSize']>;

const unitId = (symbol: string) => `unit-${symbol}`;

// A reading names its unit by id; the device holds the rest.
const readingRow = ({ value, unit }: FigureSeed): MeasureRow['metric'] => ({
  __typename: 'QuantityReading',
  value,
  unitId: unitId(unit),
});

const measureRow = ({
  metric,
  imperial,
  ...stored
}: MeasureSeed): MeasureRow => ({
  __typename: 'Quantity',
  value: stored.value,
  unitId: unitId(stored.unit),
  metric: readingRow(metric ?? stored),
  imperial: readingRow(imperial ?? stored),
});

const creditRow = (
  credit: PhotoCreditValue | undefined,
): NonNullable<LookupNode>['imageCredit'] =>
  credit ? { __typename: 'ImageCredit', ...credit } : null;

const nodeOf = ({
  id,
  name = 'Product',
  names,
  conceptIds = [],
  record,
  brand,
  imageUrl,
  imageCredit,
  photos = [],
  canEdit = false,
  canSuggest = true,
  netWeight,
  packageSize,
  packs,
  countsIn = { symbol: 'pc' },
  preferredUnit,
  shelfPrices,
  allergyOf = [],
}: ProductSeed): LookupNode => ({
  __typename: 'Item',
  id,
  name,
  displayNamesConnection: namesConnection(names),
  ancestors: conceptIds.map(concept => ({
    __typename: 'Item',
    id: concept,
  })),
  matchedVariation: record
    ? {
        __typename: 'ProductVariation',
        id: record.id,
        upc: record.upc ?? null,
        source: record.source ?? ExternalSource.Openfoodfacts,
      }
    : null,
  variationBrand: brand
    ? {
        __typename: 'Brand',
        id: brand.id,
        name: brand.name,
        parent: brand.partOf
          ? {
              __typename: 'Brand',
              id: `brand-${brand.partOf}`,
              name: brand.partOf,
            }
          : null,
      }
    : null,
  imageUrl: imageUrl ?? null,
  imageCredit: creditRow(imageCredit),
  photos: photos.map((photo, index) => ({
    __typename: 'ItemPhoto',
    id: `photo-${id}-${index}`,
    url: photo.url,
    imageCredit: creditRow(photo.credit),
  })),
  canEdit,
  canSuggest,
  netWeight: netWeight ? measureRow(netWeight) : null,
  netWeightKind: netWeight?.kind ?? null,
  packageSize: packageSize ? measureRow(packageSize) : null,
  packs: packs
    ? {
        __typename: 'PackStatement',
        count: packs.count,
        each: measureRow(packs.each),
        container: packs.container ? namedUnit(packs.container) : null,
      }
    : null,
  trackingUnit: namedUnit(countsIn.symbol),
  preferredTrackingUnit: preferredUnit ? namedUnit(preferredUnit) : null,
  suggestedPackageUnit: null,
  shownNutrition: null,
  dietaryAlerts: allergyOf.map(({ memberId, intolerance }) => ({
    __typename: 'DietaryAlert',
    state: DietaryAlertState.Contains,
    membership: { __typename: 'Membership', id: memberId },
    restriction: {
      __typename: 'SharedDietaryRestriction',
      id: `restriction-${memberId}-${intolerance}`,
      diet: null,
      intolerance,
      healthGoal: null,
      religiousDiet: null,
      item: null,
      severity: RestrictionSeverity.Allergy,
    },
  })),
  dietaryAlternatives: [],
  ...(shelfPrices && {
    storePrices: shelfPrices.map(({ store, price, currencyCode = 'USD' }) => ({
      store: { __typename: 'Store', ...store },
      price: {
        __typename: 'UnitPrice',
        money: {
          __typename: 'CurrencyAmount',
          amount: String(price),
          currencyCode,
        },
        per: {
          __typename: 'Quantity',
          value: 1,
          unitId: unitIdOf(countsIn.symbol),
          unit: namedUnit(countsIn.symbol),
        },
      },
      isOnPromotion: false,
      isCurrent: true,
      normalizedPrice: null,
      aisle: null,
    })),
    similarStorePrices: [],
  }),
});

/** The units a lookup of `product` names, as the device's reference data holds them. */
export const productUnits = (
  {
    netWeight,
    packs,
    preferredUnit,
    countsIn = { symbol: 'pc' },
  }: ProductSeed = {
    id: 'none',
  },
): Seed =>
  theReference({
    units: [
      {
        id: unitId(countsIn.symbol),
        name: countsIn.symbol,
        symbol: countsIn.symbol,
        type: countsIn.type ?? 'COUNT',
        isDisplayedAsFraction: countsIn.isDisplayedAsFraction ?? false,
      },
      ...[netWeight?.unit, packs?.container, preferredUnit].flatMap(symbol =>
        symbol ? [{ id: unitId(symbol), name: symbol, symbol }] : [],
      ),
    ],
  });

/** The server's answer to a lookup: the product it found, or none. */
export const aLookupAnswer = (product?: ProductSeed): LookupAnswer => ({
  itemsConnection: {
    totalCount: product ? 1 : 0,
    pageInfo: { hasNextPage: false, endCursor: null },
    edges: product ? [{ cursor: product.id, node: nodeOf(product) }] : [],
  },
});
