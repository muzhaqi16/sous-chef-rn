/**
 * What a person scans for a pantry, and an API that knows some of it. A test
 * states the products behind the barcodes; every other barcode is unknown.
 */
import { anAccount } from '#/test-utils/builders/account';
import { aHome, type HomeMemberSeed } from '#/test-utils/builders/home';
import {
  addsAnswered,
  addsIn,
  aPantry,
  type AddRefusal,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { aLookupAnswer, type ProductSeed } from '#/test-utils/builders/product';
import { theReference } from '#/test-utils/builders/reference';
import { EdgeServer } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { UnitType } from '#domain/measure';
import { ItemByLookupDocument } from '#features/barcode/hooks/useSearchResults.generated';
import {
  BulkCreatePantryItemsDocument,
  CreatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { isRecord } from '#utils/isRecord';

export const PANTRY_ID = 'p-1';

/** The barcode on each package. */
export const TOMATO_CODE = '051500255162';
export const JAM_CODE = '5601234567890';

const COUNT: UnitType = 'COUNT';
const VOLUME: UnitType = 'VOLUME';

/** A 400 g can of tomatoes, counted in pieces. */
export const TOMATOES: ProductSeed = {
  id: 'item-tomatoes',
  name: 'Tomatoes',
  record: { id: 'record-tomatoes' },
  packageSize: { value: 400, unit: 'g' },
};

/** A pack of six 250 ml cans. */
export const SIX_PACK: ProductSeed = {
  id: 'item-water',
  name: 'Sparkling water',
  record: { id: 'record-water' },
  packageSize: { value: 1500, unit: 'ml', type: VOLUME },
  packs: {
    count: 6,
    each: { value: 250, unit: 'ml', type: VOLUME },
    container: 'can',
  },
};

/** The units the device holds: what packages are counted in, and their sizes. */
export const KITCHEN_UNITS: Seed = theReference({
  units: [
    { id: 'unit-pc', name: 'piece', symbol: 'pc', type: COUNT },
    { id: 'unit-can', name: 'can', symbol: 'can', type: COUNT },
    { id: 'unit-g', name: 'gram', symbol: 'g', type: 'WEIGHT' },
    { id: 'unit-ml', name: 'millilitre', symbol: 'ml', type: VOLUME },
  ],
});

/** A signed-in person's home, and the pantry they have selected in it. */
export const aKitchen = ({
  items = [],
  members = [],
}: {
  items?: readonly PantryItemSeed[];
  members?: readonly HomeMemberSeed[];
} = {}): Seed[] => [
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1', pantries: [PANTRY_ID], members }),
  aPantry({ id: PANTRY_ID, homeId: 'home-1', selected: true, items }),
  KITCHEN_UNITS,
];

const scannedCode = (lookup: unknown): string =>
  isRecord(lookup) && isRecord(lookup.barcode)
    ? String(lookup.barcode.code)
    : '';

/**
 * An API that knows `products` by their barcodes and takes every add but those
 * `refusalOf` refuses.
 */
export const anApiKnowing = (
  products: Readonly<Partial<Record<string, ProductSeed>>>,
  refusalOf: (stack: Record<string, unknown>) => AddRefusal | null = () => null,
) =>
  new EdgeServer()
    .answersFrom(ItemByLookupDocument, ({ lookup }) =>
      aLookupAnswer(products[scannedCode(lookup)]),
    )
    .answersFrom(CreatePantryItemDocument, ({ input }) => {
      const stack = isRecord(input) ? input : {};
      const refusal = refusalOf(stack);
      return {
        createPantryItem: refusal
          ? {
              __typename: 'ValidationError',
              code: refusal.code,
              disposition: 'FAIL',
              message: 'raw server English',
              issues: refusal.path ? [{ path: refusal.path }] : [],
            }
          : {
              __typename: 'CreatePantryItemPayload',
              pantryItem: {
                id: String(stack.id),
                version: 1,
                pantryId: PANTRY_ID,
              },
            },
      };
    })
    .answersFrom(BulkCreatePantryItemsDocument, ({ input }) =>
      addsAnswered(input, refusalOf),
    );

/** The barcodes looked up, in the order asked for. */
export const codesLookedUp = (server: EdgeServer): string[] =>
  server
    .requestsFor(ItemByLookupDocument)
    .map(({ lookup }) => scannedCode(lookup))
    .filter(code => code !== '');

/** The stacks each request added, one or several, in the order received. */
export const addRequests = (server: EdgeServer): Record<string, unknown>[][] =>
  server
    .requestsFor(BulkCreatePantryItemsDocument, CreatePantryItemDocument)
    .map(({ input }) => {
      const several = addsIn(input);
      return several.length === 0 && isRecord(input) ? [input] : several;
    });

/** Each stack added, in the order received. */
export const addsSent = (server: EdgeServer): Record<string, unknown>[] =>
  addRequests(server).flat();
