import type { DocumentNode, OperationVariables } from '@apollo/client';
import { waitFor } from '@testing-library/react-native';
import { ServerError } from '@apollo/client/errors';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { anAccount } from '#/test-utils/builders/account';
import { deviceClient, relaunch } from '#/test-utils/builders/deviceClient';
import {
  aDeviceProfile,
  signedInFromThePhone,
} from '#/test-utils/builders/deviceProfile';
import { takingUploads } from '#/test-utils/builders/deviceUpload';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import { aHome } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  aMealPlan,
  aMealTemplate,
  aPlannedMeal,
  aTemplateMeal,
} from '#/test-utils/builders/mealPlan';
import {
  aRecipe,
  aRemovedRecipe,
  theSaves,
} from '#/test-utils/builders/recipe';
import type { Seed } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { aStorageLocation } from '#/test-utils/builders/storageLocation';
import { aStore, aUsualStore } from '#/test-utils/builders/store';
import { holdingRestrictions } from '#/test-utils/builders/restrictions';
import { sendLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { CreateStorageLocationDocument } from '#features/catalog/graphql/storageLocation.generated';
import { HeldReligiousDietDocument } from '#features/profile/offline/deviceUpload.generated';
import { FEATURE_DEVICE_UPLOADS } from '#features/registry.data';
import { t, translateIn } from '#i18n';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import {
  CreatePantryItemDocument,
  RestockPantryItemDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { UpdateUsualStoreDocument } from '#features/catalog/hooks/useUsualStoreWrites.generated';
import {
  AddRecipeToFavoritesDocument,
  CreateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { CreateMealTemplateItemDocument } from '#features/mealPlan/graphql/mealTemplate.generated';
import {
  AddItemToShoppingListDocument,
  CompleteShoppingListDocument,
  CreateShoppingListDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { addItemsInSlices } from '#features/shoppingList/offline/createShoppingListRow';
import { SHOPPING_LIST_DEVICE_UPLOADS } from '#features/shoppingList/offline/deviceUpload';
import { ShoppingListUploadStateDocument } from '#features/shoppingList/offline/deviceUpload.generated';
import {
  addItemToShoppingListWrite,
  updateShoppingListItemWrite,
} from '#features/shoppingList/offline/localWrites';
import { newLines } from '#features/shoppingList/offline/newLines';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_DEFAULTS,
  PANTRY_ITEM_TABLE,
} from '#entities/pantryItem/pantryRows.generated';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import { localStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { PANTRY_DEVICE_UPLOADS } from '#features/pantry/offline/deviceUpload';
import { PantryItemUploadStateDocument } from '#features/pantry/offline/deviceUpload.generated';
import { localLineQuantity } from '#entities/shoppingList/lineQuantity';
import {
  SHOPPING_LIST_ITEM_DEFAULTS,
  SHOPPING_LIST_ITEM_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { PIECE_REF } from '#entities/unit/domain/unit';
import {
  AddedContext,
  type ErrorCode,
  ListStatus,
} from '#graphql/generated/schemaTypes';
import {
  CompleteOnboardingDocument,
  UpdateUserPreferencesDocument,
  UpdateUserProfileDocument,
} from '#operations/auth/user.generated';
import { CreateHomeDocument } from '#operations/home/home.generated';
import {
  AddDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';
import { heldReplica } from '#replica/heldReplica';
import { encodeRow } from '#replica/rowTables';
import { useStore } from '#store';
import { storedDeviceProfile } from '#store/deviceProfile';
import { isSessionEnding } from '#store/sessionEnding';
import { isRecord } from '#utils/isRecord';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import type { RowSends } from '../deviceUploads';
import { runDeviceUpload } from '../runDeviceUpload';
import { TRIES_UNTIL_STUCK, UPLOAD_RETRY_BASE_MS } from '../uploadDeviceRows';

const tMealPlan = translateIn('mealPlan');

const HOME_ID = 'home-1';
const PANTRY_ID = 'pantry-1';

const accepting = (): EdgeServer => takingUploads(new EdgeServer());

const STACKS = Array.from({ length: 12 }, (_, at) =>
  aPantryItem({ id: `stack-${at + 1}`, name: `Food ${at + 1}` }),
);
const LINES = Array.from({ length: 5 }, (_, at) =>
  aListLine({ id: `line-${at + 1}`, name: `Line ${at + 1}` }),
);

/** A phone used without an account, then signed in to `user-1`. */
function signedInWithPhoneRows(
  server = accepting(),
  more: readonly Seed[] = [],
): EdgeServer {
  deviceClient({
    server,
    seed: [
      aDeviceProfile(),
      aHome({
        id: HOME_ID,
        pantries: [PANTRY_ID],
        // As an edited parent lies: after the locations in it.
        locations: [
          aStorageLocation({ id: 'drawer', parentId: 'shelf' }),
          aStorageLocation({ id: 'shelf', parentId: 'fridge' }),
          aStorageLocation({ id: 'fridge' }),
        ],
      }),
      aPantry({
        id: PANTRY_ID,
        homeId: HOME_ID,
        name: 'Kitchen',
        items: STACKS,
      }),
      aShoppingList({
        id: 'list-1',
        home: { id: HOME_ID, name: 'Home' },
        lines: LINES,
      }),
      aRecipe({
        id: 'recipe-1',
        name: 'Pancakes',
        lines: [
          { id: 'ingredient-1', name: 'Flour', quantity: 200, unit: 'g' },
        ],
      }),
      theSaves({ recipeId: 'recipe-1' }),
      aMealPlan({
        id: 'plan-1',
        homeId: HOME_ID,
        meals: [
          aPlannedMeal({
            id: 'meal-1',
            recipe: { id: 'recipe-1' },
            customMealName: null,
          }),
        ],
      }),
      aMealTemplate({
        id: 'template-1',
        homeId: HOME_ID,
        meals: [aTemplateMeal({ id: 'template-meal-1' })],
      }),
      ...more,
      signedInFromThePhone(),
    ],
  });
  return server;
}

const EGGS_SOON = aPantryItemBatch({
  id: 'six',
  batchNumber: 1,
  quantity: 6,
  expiresOn: '2027-01-05',
});
const EGGS_LATER = aPantryItemBatch({
  id: 'twelve',
  batchNumber: 2,
  quantity: 12,
  expiresOn: '2027-01-20',
});

/** A phone whose pantry holds one food in packages, then signed in to `user-1`. */
function signedInWithPackages(
  stack: Partial<PantryItemSeed>,
  server = accepting(),
): EdgeServer {
  deviceClient({
    server,
    seed: [
      aDeviceProfile(),
      aHome({ id: HOME_ID, pantries: [PANTRY_ID] }),
      aStore({ id: 'store-Market', name: 'Market' }),
      aStore({ id: 'store-Deli', name: 'Deli' }),
      aPantry({
        id: PANTRY_ID,
        homeId: HOME_ID,
        items: [aPantryItem({ id: 'eggs', name: 'Eggs', ...stack })],
      }),
      signedInFromThePhone(),
    ],
  });
  return server;
}

const REFUSED = {
  __typename: 'ValidationError',
  code: 'VALIDATION_FAILED',
} as const;

/** A new account, for a row sent on its own. */
const FRESH = {
  account: 'new' as const,
  rowsOf: () => [],
  isWhole: () => true,
};

const sendsOf = ({ create, details }: RowSends) =>
  create ? [create, ...details] : details;

const isLater = ({ input }: OperationVariables) => idOf(input) === 'twelve';

/** Refuses the later package's create with `code`, and takes every other row. */
const refusingLater = (
  server: EdgeServer,
  refusal: {
    __typename: 'ValidationError' | 'ConflictError';
    code: ErrorCode;
  },
): EdgeServer =>
  server.answersFrom(CreatePantryItemDocument, variables =>
    isLater(variables)
      ? { createPantryItem: { ...refusal, disposition: 'FAIL' } }
      : {},
  );

const amountOf = (value: number, symbol = 'pc') => ({
  measured: { value, unit: { id: `unit-${symbol}` } },
});

const sent = (server: EdgeServer) =>
  server.received.map(({ operation }) => operation);

const idOf = (value: unknown) =>
  isRecord(value) && typeof value.id === 'string' ? value.id : undefined;

/** The id of each row sent, oldest first: its input's, or a list line's. */
const rowsSent = (server: EdgeServer) =>
  server.received.flatMap(({ variables: { input } }) => {
    const lines =
      isRecord(input) && Array.isArray(input.items) ? input.items : [];
    const id = idOf(input) ?? idOf(lines[0]);
    return id === undefined ? [] : [id];
  });

const signIn = (id: string) =>
  useStore.setState({
    user: { id, email: null, isEmailVerified: true, isOnboarded: true },
  });

const keysSent = (server: EdgeServer) =>
  server.received.flatMap(({ key }) => (key === undefined ? [] : [key]));

describe('sending the phone’s rows to an account', () => {
  it('sends each row after the rows it names, under a key of its own', async () => {
    const server = signedInWithPhoneRows();
    const read = jest.spyOn(heldReplica()!, 'read');

    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

    // Each stack looks for its packages, in rows read once for them all.
    const packageReads = read.mock.calls.filter(
      ([sql]) => sql === `SELECT * FROM ${PANTRY_ITEM_BATCH_TABLE.name}`,
    );
    expect(packageReads).toHaveLength(1);
    const rows = rowsSent(server);
    const at = (id: string) => rows.indexOf(id);
    expect(rows).toEqual(
      expect.arrayContaining([
        HOME_ID,
        'pantry-1',
        ...STACKS.map(({ id }) => id),
        'list-1',
        ...LINES.map(({ id }) => id),
        'recipe-1',
        'plan-1',
        'meal-1',
        'template-1',
        'template-meal-1',
      ]),
    );
    const keys = keysSent(server);
    expect(keys).toHaveLength(server.received.length);
    expect(new Set(keys).size).toBe(keys.length);
    for (const [before, after] of [
      [HOME_ID, 'pantry-1'],
      [HOME_ID, 'fridge'],
      ['fridge', 'shelf'],
      ['shelf', 'drawer'],
      ['pantry-1', 'stack-1'],
      [HOME_ID, 'list-1'],
      ['list-1', 'line-1'],
      ['recipe-1', 'meal-1'],
      ['plan-1', 'meal-1'],
      ['template-1', 'template-meal-1'],
    ] as const) {
      expect(at(before)).toBeLessThan(at(after));
    }
    expect(server.requestsFor(CreateHomeDocument)).toEqual([
      {
        input: expect.objectContaining({
          id: HOME_ID,
          shouldCreateDefaultPantry: false,
        }),
      },
    ]);
    expect(server.requestsFor(CreatePantryItemDocument)).toContainEqual({
      input: expect.objectContaining({
        id: 'stack-1',
        pantryId: PANTRY_ID,
        item: { inline: expect.objectContaining({ name: 'Food 1' }) },
        stockAmount: amountOf(1),
      }),
    });
    expect(server.requestsFor(CreateRecipeDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          id: 'recipe-1',
          ingredients: [expect.objectContaining({ name: 'Flour' })],
        }),
      }),
    ]);
    expect(server.requestsFor(AddRecipeToFavoritesDocument)).toEqual([
      { input: expect.objectContaining({ recipeId: 'recipe-1' }) },
    ]);
  });

  it('names a row the account refuses and each row naming it, and sends the rest', async () => {
    const server = signedInWithPhoneRows(
      accepting().answers(CreatePantryDocument, {
        createPantry: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          disposition: 'FAIL',
        },
      }),
    );

    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([
      { table: 'pantry', id: PANTRY_ID, label: 'Kitchen' },
      ...STACKS.map(({ id, name }) => ({
        table: 'pantry_item',
        id,
        label: name,
      })),
    ]);
    expect(sent(server)).not.toContain('CreatePantryItem');
    expect(sent(server)).toContain('AddItemToShoppingList');
  });

  it('names each location in one the account refuses', async () => {
    const server = signedInWithPhoneRows(
      accepting().answersFrom(CreateStorageLocationDocument, ({ input }) =>
        idOf(input) === 'fridge'
          ? { createStorageLocation: { ...REFUSED, disposition: 'FAIL' } }
          : {},
      ),
    );

    const notAdded = await runDeviceUpload(jest.fn());

    expect(notAdded.map(({ id }) => id)).toEqual(['fridge', 'shelf', 'drawer']);
    expect(server.requestsFor(CreateStorageLocationDocument)).toHaveLength(1);
  });

  it('names a list whose budget the account refuses, and sends its lines', async () => {
    const server = accepting()
      .answers(ShoppingListUploadStateDocument, {
        shoppingList: { version: 1, budgetAmount: null, targetStore: null },
      })
      .answersFrom(UpdateShoppingListDocument, ({ input }) =>
        isRecord(input) &&
        isRecord(input.planning) &&
        input.planning.budgetAmount
          ? { updateShoppingList: { ...REFUSED, disposition: 'FAIL' } }
          : {},
      );
    deviceClient({
      server,
      seed: [
        aDeviceProfile(),
        aShoppingList({
          id: 'list-1',
          name: 'Weekend',
          budget: { amount: 50, currencyCode: 'USD' },
          tracksPrices: false,
          lines: LINES,
        }),
        signedInFromThePhone(),
      ],
    });

    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([
      {
        table: 'shopping_list',
        id: 'list-1',
        label: 'Weekend',
        part: 'details',
      },
    ]);
    expect(server.requestsFor(UpdateShoppingListDocument)).toContainEqual({
      input: expect.objectContaining({
        settings: { isPriceTrackingEnabled: false },
      }),
    });
    expect(server.requestsFor(AddItemToShoppingListDocument)).toHaveLength(
      LINES.length,
    );
  });

  describe('a stack held in packages', () => {
    const dollars = (amount: number) => ({ amount, currencyCode: 'USD' });

    // The account notes food as frozen past its date only as it is frozen, so
    // that stack goes in the freezer once it is made, before its other packages.
    it.each<{
      kept: string;
      stack: Partial<PantryItemSeed>;
      madeAs: StorageState;
      freezes: OperationVariables[];
    }>([
      {
        kept: 'on the shelf',
        stack: { storageState: 'AMBIENT' },
        madeAs: 'AMBIENT',
        freezes: [],
      },
      {
        kept: 'in the freezer, its first past its date when frozen',
        stack: { storageState: 'FROZEN', wasPastDateWhenFrozen: true },
        madeAs: 'REFRIGERATED',
        freezes: [
          {
            input: {
              id: 'eggs',
              version: 2,
              storage: { storageState: 'FROZEN' },
            },
          },
        ],
      },
    ])(
      'opens with its first package, and each other one joins it under its own id, $kept',
      async ({ stack, madeAs, freezes }) => {
        const server = signedInWithPackages({
          ...stack,
          expiresOn: '2027-01-05',
          storeName: 'Market',
          batches: [
            {
              ...EGGS_SOON,
              costPerUnit: dollars(0.5),
              totalCost: dollars(3),
              wasPastDateWhenFrozen: stack.wasPastDateWhenFrozen,
            },
            {
              ...EGGS_LATER,
              costPerUnit: dollars(0.25),
              totalCost: dollars(3),
              storeName: 'Deli',
            },
            // A count found it: worth what the rest is, with nothing paid.
            aPantryItemBatch({
              id: 'found',
              batchNumber: 3,
              quantity: 2,
              costPerUnit: dollars(0.5),
            }),
            aPantryItemBatch({
              id: 'used-up',
              batchNumber: 4,
              quantity: 0,
              status: 'DEPLETED',
            }),
          ],
        });
        server.answers(PantryItemUploadStateDocument, {
          pantryItem: { id: 'eggs', version: 2, storageState: madeAs },
        });

        await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

        expect(
          server.requestsFor(UpdatePantryItemDocument).map(({ input }) => ({
            input,
          })),
        ).toEqual(freezes);
        expect(
          sent(server).filter(operation =>
            ['CreatePantryItem', 'UpdatePantryItem'].includes(operation),
          ),
        ).toEqual([
          'CreatePantryItem',
          ...freezes.map(() => 'UpdatePantryItem'),
          'CreatePantryItem',
          'CreatePantryItem',
        ]);
        expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
          {
            input: expect.objectContaining({
              id: 'eggs',
              stockAmount: amountOf(6),
              expiresOn: '2027-01-05',
              storage: expect.objectContaining({ storageState: madeAs }),
              purchase: expect.objectContaining({
                // Its own package names none: the stack's store stays with it.
                storeId: 'store-Market',
                unitPrice: {
                  money: { amount: '0.5', currencyCode: 'USD' },
                  per: { value: 1, unit: { id: 'unit-pc' } },
                },
              }),
            }),
          },
          {
            input: expect.objectContaining({
              id: 'twelve',
              pantryId: PANTRY_ID,
              item: { inline: { id: 'item-eggs', name: 'Eggs' } },
              stockAmount: amountOf(12),
              expiresOn: '2027-01-20',
              purchase: expect.objectContaining({
                storeId: 'store-Deli',
                unitPrice: {
                  money: { amount: '0.25', currencyCode: 'USD' },
                  per: { value: 1, unit: { id: 'unit-pc' } },
                },
              }),
              shouldForceAdd: true,
            }),
          },
          {
            input: expect.objectContaining({
              id: 'found',
              stockAmount: amountOf(2),
              purchase: expect.objectContaining({ unitPrice: null }),
            }),
          },
        ]);
        expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
      },
    );

    it('takes a package with notes as a restock, which states them', async () => {
      const server = signedInWithPackages({
        batches: [
          { ...EGGS_SOON, notes: 'From the neighbour' },
          { ...EGGS_LATER, storeName: 'Market' },
        ],
      });

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
        {
          input: expect.objectContaining({
            id: 'eggs',
            stockAmount: amountOf(12),
            expiresOn: '2027-01-20',
          }),
        },
      ]);
      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
        {
          input: expect.objectContaining({
            id: 'eggs',
            stockAmount: amountOf(6),
            expiresOn: '2027-01-05',
            notes: 'From the neighbour',
          }),
        },
      ]);
    });

    it('takes a package divided its own way as a restock, which states its portions', async () => {
      const server = signedInWithPackages({
        unit: { symbol: 'box' },
        portionUnit: 'pc',
        portionsPerTrackingUnit: 12,
        batches: [
          { ...EGGS_SOON, portionsPerTrackingUnit: 12 },
          { ...EGGS_LATER, portionsPerTrackingUnit: 18 },
        ],
      });

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
        {
          input: expect.objectContaining({
            id: 'eggs',
            stockAmount: amountOf(12, 'box'),
            portionsPerPackage: 18,
          }),
        },
      ]);
    });

    it('opens empty when every package has notes', async () => {
      const server = signedInWithPackages({
        expiresOn: '2027-01-05',
        batches: [
          { ...EGGS_SOON, notes: 'Large' },
          {
            ...EGGS_LATER,
            notes: 'Small',
            costPerUnit: dollars(0.25),
            totalCost: dollars(3),
            storeName: 'Market',
          },
        ],
      });

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
        {
          input: expect.objectContaining({
            id: 'eggs',
            stockAmount: amountOf(0),
            expiresOn: null,
          }),
        },
      ]);
      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
        {
          input: expect.objectContaining({
            stockAmount: amountOf(6),
            notes: 'Large',
          }),
        },
        {
          input: expect.objectContaining({
            stockAmount: amountOf(12),
            expiresOn: '2027-01-20',
            storeId: 'store-Market',
            unitPrice: {
              money: { amount: '0.25', currencyCode: 'USD' },
              per: { value: 1, unit: { id: 'unit-pc' } },
            },
            notes: 'Small',
          }),
        },
      ]);
    });

    it('states the size of a package that differs from its stack’s', async () => {
      const GRAMS = { symbol: 'g', type: 'WEIGHT' } as const;
      const bag = (id: string, batchNumber: number, held: number) =>
        aPantryItemBatch({
          id,
          batchNumber,
          quantity: Math.ceil(held),
          netWeight: 500,
          remainingNetWeight: 500 * held,
          costPerUnit: dollars(2),
          totalCost: dollars(2 * Math.ceil(held)),
        });
      const server = signedInWithPackages({
        unit: { symbol: 'bag' },
        netWeight: 800,
        netWeightUnit: GRAMS,
        batches: [
          bag('half', 1, 0.5),
          { ...bag('noted-two', 2, 2), notes: 'Rye' },
          { ...bag('noted-half', 3, 0.5), notes: 'Spelt' },
        ],
      });

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      const size = { value: 500, unit: { id: 'unit-g' } };
      const [opened, joined] = server.requestsFor(CreatePantryItemDocument);
      expect(opened).toEqual({
        input: expect.objectContaining({
          id: 'eggs',
          stockAmount: amountOf(0, 'bag'),
          packageSize: { ...size, value: 800 },
        }),
      });
      expect(joined).toEqual({
        input: expect.objectContaining({
          id: 'half',
          stockAmount: amountOf(0.5, 'bag'),
          packageSize: size,
        }),
      });
      const money = { amount: '2', currencyCode: 'USD' };
      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
        {
          input: expect.objectContaining({
            stockAmount: {
              packages: { count: 2, size, unit: { id: 'unit-bag' } },
            },
            unitPrice: { money, per: { value: 1, unit: { id: 'unit-bag' } } },
          }),
        },
        {
          // A restock counts whole packages only: the half says what is in it.
          input: expect.objectContaining({
            stockAmount: amountOf(250, 'g'),
            unitPrice: { money, per: size },
          }),
        },
      ]);
    });

    it('is named once when the account refuses it, not for each package', async () => {
      const server = signedInWithPackages(
        { batches: [EGGS_SOON, { ...EGGS_LATER, notes: 'Small' }] },
        accepting().answers(CreatePantryItemDocument, {
          createPantryItem: { ...REFUSED, disposition: 'FAIL' },
        }),
      );

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([
        { table: 'pantry_item', id: 'eggs', label: 'Eggs' },
      ]);
      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
    });

    it.each<{ kept: string; stack: Partial<PantryItemSeed> }>([
      { kept: 'on the shelf', stack: {} },
      {
        kept: 'in the freezer, past its date when frozen',
        stack: { storageState: 'FROZEN', wasPastDateWhenFrozen: true },
      },
    ])(
      'names a package the account refuses by its food, $kept',
      async ({ stack }) => {
        const { wasPastDateWhenFrozen } = stack;
        const server = refusingLater(accepting(), REFUSED).answers(
          PantryItemUploadStateDocument,
          {
            pantryItem: { id: 'eggs', version: 2, storageState: 'FROZEN' },
          },
        );
        signedInWithPackages(
          {
            ...stack,
            batches: [
              { ...EGGS_SOON, wasPastDateWhenFrozen },
              { ...EGGS_LATER, wasPastDateWhenFrozen },
            ],
          },
          server,
        );

        await expect(runDeviceUpload(jest.fn())).resolves.toEqual([
          { table: 'pantry_item_batch', id: 'twelve', label: 'Eggs' },
        ]);
      },
    );
  });

  describe('a list the phone completed', () => {
    const COMPLETED = aShoppingList({
      id: 'list-2',
      home: { id: HOME_ID, name: 'Home' },
      status: ListStatus.Completed,
    });
    const holding = (status: ListStatus) =>
      accepting().answers(ShoppingListUploadStateDocument, {
        shoppingList: { id: 'list-2', version: 3, status },
      });

    it('is completed once every table is sent, at the version the account holds', async () => {
      const server = signedInWithPhoneRows(holding(ListStatus.Active), [
        COMPLETED,
      ]);

      await runDeviceUpload(jest.fn());

      expect(server.requestsFor(CompleteShoppingListDocument)).toEqual([
        { input: expect.objectContaining({ id: 'list-2', version: 3 }) },
      ]);
      const operations = sent(server);
      expect(
        operations.indexOf(operationNameOf(CompleteShoppingListDocument)),
      ).toBeGreaterThan(
        operations.lastIndexOf(operationNameOf(CreateMealTemplateItemDocument)),
      );
    });

    it('sends no completion the account already holds', async () => {
      const server = signedInWithPhoneRows(holding(ListStatus.Completed), [
        COMPLETED,
      ]);

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect(server.requestsFor(CompleteShoppingListDocument)).toEqual([]);
    });
  });

  describe('a list priced in another currency than the account’s', () => {
    const eur = (amount: number) => ({ amount, currencyCode: 'EUR' });
    const PRICED = aShoppingList({
      id: 'list-2',
      home: { id: HOME_ID, name: 'Home' },
      currency: 'EUR',
      budget: eur(50),
      lines: [aListLine({ id: 'priced-1', name: 'Bread', estimate: eur(3.5) })],
    });
    const holding = (currencyCode: string, budgetAmount: object | null) =>
      accepting().answers(ShoppingListUploadStateDocument, {
        shoppingList: { id: 'list-2', version: 1, currencyCode, budgetAmount },
      });

    it('is put in its own before its budget and its lines are stated', async () => {
      const server = signedInWithPhoneRows(holding('USD', null), [PRICED]);

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      const [, created] = server.requestsFor(CreateShoppingListDocument);
      expect(created).toEqual({
        input: expect.not.objectContaining({ budgetAmount: expect.anything() }),
      });
      expect(server.requestsFor(UpdateShoppingListDocument)).toEqual([
        {
          input: {
            id: 'list-2',
            version: 1,
            planning: {
              currencyCode: 'EUR',
              budgetAmount: { amount: '50', currencyCode: 'EUR' },
            },
          },
        },
      ]);
      expect(server.requestsFor(AddItemToShoppingListDocument)).toContainEqual({
        input: expect.objectContaining({
          shoppingListId: 'list-2',
          items: [
            expect.objectContaining({
              id: 'priced-1',
              pricing: {
                unitPrice: expect.objectContaining({
                  money: { amount: '3.5', currencyCode: 'EUR' },
                }),
              },
            }),
          ],
        }),
      });
      const operations = sent(server);
      expect(
        operations.indexOf(operationNameOf(UpdateShoppingListDocument)),
      ).toBeLessThan(
        operations.indexOf(operationNameOf(AddItemToShoppingListDocument)),
      );
    });

    it('is left as it is once the account holds both', async () => {
      const server = signedInWithPhoneRows(
        holding('EUR', { amount: '50', currencyCode: 'EUR' }),
        [PRICED],
      );

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect(server.requestsFor(UpdateShoppingListDocument)).toEqual([]);
    });
  });

  describe('a line moved to the pantry', () => {
    const MOVED = '2026-12-01T09:00:00.000Z';
    const dollars = (amount: number) => ({ amount, currencyCode: 'USD' });
    const statedDollars = (amount: string) => ({
      amount,
      currencyCode: 'USD',
    });
    const PIECE_UNIT = { id: 'unit-pc' };

    /** Milk that opened a stack at $6, and Eggs that joined one already there. */
    const movedLines = (server = accepting()) =>
      signedInWithPhoneRows(
        server.answers(ShoppingListUploadStateDocument, {
          shoppingList: {
            id: 'list-2',
            version: 1,
            currencyCode: 'USD',
            budgetAmount: null,
          },
        }),
        [
          aShoppingList({
            id: 'list-2',
            home: { id: HOME_ID, name: 'Home' },
            lines: [
              aListLine({
                id: 'milk',
                name: 'Milk',
                quantity: 2,
                unit: 'pc',
                stockedAt: MOVED,
              }),
              aListLine({
                id: 'eggs',
                name: 'Eggs',
                quantity: 12,
                unit: 'pc',
                purchase: {
                  quantity: 12,
                  price: dollars(0.25),
                  on: '2026-11-30T18:00:00.000Z',
                  at: { id: 's-aldi', name: 'ALDI' },
                },
                stockedAt: MOVED,
              }),
              aListLine({ id: 'bread', name: 'Bread', bought: true }),
            ],
          }),
          aPantry({
            id: 'pantry-2',
            homeId: HOME_ID,
            name: 'Cellar',
            items: [
              aPantryItem({
                id: 'milk-stack',
                name: 'Milk',
                batches: [
                  aPantryItemBatch({
                    id: 'milk-package',
                    batchNumber: 1,
                    quantity: 2,
                    costPerUnit: dollars(3),
                    totalCost: dollars(6),
                    createdAt: MOVED,
                  }),
                ],
              }),
              aPantryItem({
                id: 'eggs-stack',
                name: 'Eggs',
                batches: [
                  { ...EGGS_SOON, createdAt: '2026-11-01T09:00:00.000Z' },
                  {
                    ...EGGS_LATER,
                    costPerUnit: dollars(0.25),
                    totalCost: dollars(3),
                    createdAt: MOVED,
                  },
                ],
              }),
            ],
          }),
        ],
      );
    const purchaseOf = (server: EdgeServer, id: string) =>
      server
        .requestsFor(CreatePantryItemDocument)
        .flatMap(({ input }) =>
          isRecord(input) && input.id === id ? [input.purchase] : [],
        );

    it('goes as bought and in the pantry, with its price and store, and its stock names it', async () => {
      const server = movedLines();

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect(
        server
          .requestsFor(UpdateShoppingListItemDocument)
          .map(({ input }) => input),
      ).toEqual([
        {
          id: 'milk',
          version: expect.any(Number),
          purchaseTracking: {
            isPurchased: true,
            purchasedQuantity: { value: 2, unit: PIECE_UNIT },
            // Its total was typed as it moved, so only its package holds it.
            unitPrice: {
              money: statedDollars('6'),
              per: { value: 2, unit: PIECE_UNIT },
            },
            purchasedAt: null,
            movedToPantryAt: MOVED,
          },
        },
        {
          id: 'eggs',
          version: expect.any(Number),
          purchaseTracking: {
            isPurchased: true,
            purchasedQuantity: { value: 12, unit: PIECE_UNIT },
            unitPrice: {
              money: statedDollars('0.25'),
              per: { value: 1, unit: PIECE_UNIT },
            },
            purchasedAt: '2026-11-30T18:00:00.000Z',
            movedToPantryAt: MOVED,
            storeId: 's-aldi',
          },
        },
        {
          id: 'bread',
          version: expect.any(Number),
          purchaseTracking: expect.objectContaining({
            isPurchased: true,
            movedToPantryAt: null,
          }),
        },
      ]);
      expect(purchaseOf(server, 'milk-stack')).toEqual([
        expect.objectContaining({ shoppingListItemId: 'milk' }),
      ]);
      expect(purchaseOf(server, 'eggs-stack')).toEqual([
        expect.not.objectContaining({ shoppingListItemId: expect.anything() }),
      ]);
      expect(purchaseOf(server, 'twelve')).toEqual([
        expect.objectContaining({ shoppingListItemId: 'eggs' }),
      ]);
      const rows = rowsSent(server);
      expect(rows.lastIndexOf('milk')).toBeLessThan(rows.indexOf('milk-stack'));
    });

    it('leaves its stock a purchase of its own when the account refuses its tick', async () => {
      const server = movedLines(
        accepting().answersFrom(UpdateShoppingListItemDocument, ({ input }) =>
          idOf(input) === 'milk'
            ? { updateShoppingListItem: { ...REFUSED, disposition: 'FAIL' } }
            : {},
        ),
      );

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([
        {
          table: 'shopping_list_item',
          id: 'milk',
          label: 'Milk',
          part: 'details',
        },
      ]);

      const [purchase] = purchaseOf(server, 'milk-stack');
      expect(purchase).not.toHaveProperty('shoppingListItemId');
      expect(purchase).toMatchObject({
        unitPrice: {
          money: statedDollars('3'),
          per: { value: 1, unit: PIECE_UNIT },
        },
      });
    });
  });

  describe('what the person chose for a list and a store', () => {
    const NEW_LIST = {
      version: 1,
      status: ListStatus.Active,
      isPriceTrackingEnabled: true,
      targetStore: null,
    };
    const CHOSEN = [
      aStore({ id: 'store-1', name: 'Market', home: HOME_ID }),
      aUsualStore({
        store: { id: 'store-1', name: 'Market' },
        home: HOME_ID,
        isPinned: true,
      }),
      aShoppingList({
        id: 'list-2',
        status: ListStatus.Archived,
        store: { id: 'store-1', name: 'Market' },
        tracksPrices: false,
        lines: [aListLine({ id: 'eggs', name: 'Eggs' })],
      }),
    ];

    it('goes with them: its store and price tracking before its lines, archived after', async () => {
      const server = signedInWithPhoneRows(
        accepting().answers(ShoppingListUploadStateDocument, {
          shoppingList: NEW_LIST,
        }),
        CHOSEN,
      );

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect(server.requestsFor(UpdateUsualStoreDocument)).toEqual([
        {
          input: {
            homeId: HOME_ID,
            target: { storeId: 'store-1' },
            isPinned: true,
          },
        },
      ]);
      const stated = server.received
        .filter(({ variables: { input } }) => idOf(input) === 'list-2')
        .map(({ variables: { input } }) => input);
      expect(stated).toEqual([
        expect.objectContaining({ id: 'list-2' }),
        {
          id: 'list-2',
          version: 1,
          planning: { targetStoreId: 'store-1' },
          settings: { isPriceTrackingEnabled: false },
        },
        { id: 'list-2', version: 1, status: ListStatus.Archived },
      ]);
      const operations = sent(server);
      const added = operationNameOf(AddItemToShoppingListDocument);
      const updated = operationNameOf(UpdateShoppingListDocument);
      expect(operations.indexOf(updated)).toBeLessThan(
        operations.indexOf(added),
      );
      expect(operations.lastIndexOf(updated)).toBeGreaterThan(
        operations.lastIndexOf(added),
      );
    });

    it('is not stated again where the account holds it', async () => {
      const server = signedInWithPhoneRows(
        accepting().answers(ShoppingListUploadStateDocument, {
          shoppingList: {
            version: 4,
            status: ListStatus.Archived,
            isPriceTrackingEnabled: false,
            targetStore: { id: 'store-1' },
          },
        }),
        CHOSEN,
      );

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect(server.requestsFor(UpdateShoppingListDocument)).toEqual([]);
    });
  });

  it('sends a food added each week as the one line it is, bought', async () => {
    const server = accepting();
    const client = deviceClient({
      server,
      seed: [aDeviceProfile(), aShoppingList({ id: 'list-1' })],
    });
    const add = (id: string) => {
      const { items, rowOf } = newLines([{ id, name: 'Milk' }], 'list-1');
      return addItemsInSlices(
        client.cache,
        'list-1',
        items,
        rowOf,
        write =>
          client.mutate({ mutation: AddItemToShoppingListDocument, ...write }),
        { write: addItemToShoppingListWrite, fallback: 'not added' },
      );
    };
    const buy = (id: string) =>
      sendLocalWrite(
        client.cache,
        updateShoppingListItemWrite,
        { input: { id, version: 1, purchaseTracking: { isPurchased: true } } },
        write =>
          client.mutate({ mutation: UpdateShoppingListItemDocument, ...write }),
        { fallback: 'not bought' },
        {
          purchase: {
            listId: 'list-1',
            isPurchased: true,
            now: '2026-12-21T09:00:00.000Z',
          },
        },
      );
    for (const week of ['week-1', 'week-2', 'week-3']) {
      await add(week);
      await buy('week-1');
    }
    signedInFromThePhone().land();
    await relaunch();

    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

    expect(rowsSent(server)).toEqual(['list-1', 'week-1', 'week-1']);
    expect(server.requestsFor(UpdateShoppingListItemDocument)).toEqual([
      {
        input: expect.objectContaining({
          id: 'week-1',
          purchaseTracking: expect.objectContaining({ isPurchased: true }),
        }),
      },
    ]);
  });

  it('takes a row the account already holds as sent', async () => {
    const server = signedInWithPhoneRows(
      accepting().answers(CreatePantryDocument, {
        createPantry: {
          __typename: 'ConflictError',
          code: 'ALREADY_EXISTS',
          disposition: 'FAIL',
        },
      }),
    );

    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);
    expect(sent(server)).toContain('CreatePantryItem');
  });

  it('goes on from the row it was sending when its session ended', async () => {
    const server = signedInWithPhoneRows(
      accepting()
        .fails(
          CreatePantryItemDocument,
          {
            message: 'Not signed in',
            extensions: { code: 'UNAUTHENTICATED', disposition: 'FAIL' },
          },
          { times: 1 },
        )
        .holds(CreatePantryItemDocument),
    );
    const first = runDeviceUpload(jest.fn());
    await server.receives(CreatePantryItemDocument);
    useStore.setState({ user: null });
    await server.release(CreatePantryItemDocument);
    await expect(first).rejects.toThrow('The upload stopped');

    signIn('user-1');
    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

    const [cutShort, again] = server.keysFor(CreatePantryItemDocument);
    expect(again).toBe(cutShort);
    const keys = keysSent(server);
    expect(new Set(keys).size).toBe(keys.length - 1);
    expect(rowsSent(server)).toContain('template-meal-1');
  });

  it('goes on from the row it was sending when the server ended its session', async () => {
    const server = signedInWithPhoneRows(
      accepting().fails(
        CreatePantryItemDocument,
        {
          message: 'The account is suspended',
          extensions: { code: 'AUTH_ACCOUNT_SUSPENDED', disposition: 'FAIL' },
        },
        { times: 1 },
      ),
    );

    await expect(runDeviceUpload(jest.fn())).rejects.toThrow(
      'The upload stopped',
    );
    await waitFor(() => expect(isSessionEnding()).toBe(false));
    expect(storedDeviceProfile()?.upload?.notAdded).toEqual([]);

    signIn('user-1');
    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);
    const [cutShort, again] = server.keysFor(CreatePantryItemDocument);
    expect(again).toBe(cutShort);
  });

  it('sends a copy of its rows under ids of its own once an account may hold theirs', async () => {
    const server = signedInWithPhoneRows();
    await runDeviceUpload(jest.fn());
    const own = rowsSent(server);
    const before = server.received.length;

    signIn('user-2');
    server.holds(CreateMealPlanDocument);
    const cutShort = runDeviceUpload(jest.fn());
    await server.receives(CreateMealPlanDocument);
    useStore.setState({ user: null });
    await server.release(CreateMealPlanDocument);
    await expect(cutShort).rejects.toThrow('The upload stopped');
    signIn('user-2');
    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

    const copies = server.received.slice(before);
    const stated = JSON.stringify(copies);
    expect(own.filter(id => stated.includes(`"${id}"`))).toEqual([]);
    // The plan is sent again as the row it was: under one id and one key.
    const ids = copies.flatMap(({ variables: { input } }) => idOf(input) ?? []);
    expect(new Set(ids).size).toBe(ids.length - 1);
    for (const id of ids) expect(id).toMatch(/^[a-z][0-9a-z]{23}$/);

    const inputsOf = (document: DocumentNode) =>
      server
        .requestsFor(document)
        .map(({ input }) => (isRecord(input) ? input : {}));
    const [, home] = inputsOf(CreateHomeDocument);
    const [, pantry] = inputsOf(CreatePantryDocument);
    const [, recipe] = inputsOf(CreateRecipeDocument);
    const [, plan] = inputsOf(CreateMealPlanDocument);
    expect(pantry?.homeId).toBe(home?.id);
    expect(plan?.homeId).toBe(home?.id);
    expect(inputsOf(CreatePantryItemDocument).at(-1)).toMatchObject({
      pantryId: pantry?.id,
      item: {
        inline: {
          id: expect.stringMatching(/^[a-z][0-9a-z]{23}$/),
          name: 'Food 12',
        },
      },
      stockAmount: amountOf(1),
    });
    expect(inputsOf(CreateMealPlanItemDocument).at(-1)).toMatchObject({
      mealPlanId: plan?.id,
      meal: { recipeId: recipe?.id },
    });
  });

  it.each([
    {
      account: 'new' as const,
      takes: 'takes the person’s settings, diet and default list',
      isDefault: true,
      stated: [UpdateUserPreferencesDocument, AddDietaryRestrictionDocument],
    },
    {
      account: 'existing' as const,
      takes: 'takes the person’s diet, and keeps its settings and default list',
      isDefault: false,
      stated: [AddDietaryRestrictionDocument],
    },
  ])('$account account $takes', async ({ account, isDefault, stated }) => {
    const server = accepting();
    holdingRestrictions(server, []);
    deviceClient({
      server,
      seed: [
        aDeviceProfile(),
        anAccount({
          id: 'device-1',
          dietaryProfile: null,
          restrictions: [{ id: 'diet-1', diet: 'KETO' }],
        }),
        aShoppingList({ id: 'list-1', isDefault: true }),
        signedInFromThePhone({ account }),
      ],
    });

    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

    expect(server.requestsFor(CreateShoppingListDocument)).toEqual([
      { input: expect.objectContaining({ id: 'list-1', isDefault }) },
    ]);
    const others = sent(server).filter(
      name => name !== operationNameOf(CreateShoppingListDocument),
    );
    expect(others).toEqual(expect.arrayContaining(stated.map(operationNameOf)));
    expect(
      others.includes(operationNameOf(UpdateUserPreferencesDocument)),
    ).toBe(account === 'new');
  });

  it.each([
    { held: null, does: 'takes the phone’s', adds: 1, notAdded: [] },
    { held: 'HALAL' as const, does: 'holds it already', adds: 0, notAdded: [] },
    {
      held: 'KOSHER' as const,
      does: 'keeps its own, and the person is told',
      adds: 1,
      notAdded: [
        {
          table: 'account',
          id: 'device-1',
          label: t('recipes.religiousDiet.HALAL'),
          part: 'details',
        },
      ],
    },
  ])(
    'an existing account whose religious diet is $held $does',
    async ({ held, adds, notAdded }) => {
      const server = accepting()
        .answers(HeldReligiousDietDocument, {
          me: { dietaryProfile: { religiousDiet: held } },
        })
        .answersFrom(AddDietaryRestrictionDocument, () =>
          held === null
            ? {}
            : { addRestriction: { ...REFUSED, disposition: 'FAIL' } },
        );
      deviceClient({
        server,
        seed: [
          aDeviceProfile(),
          anAccount({
            id: 'device-1',
            dietaryProfile: { id: 'dietary-1', religiousDiet: 'HALAL' },
          }),
          signedInFromThePhone({ account: 'existing' }),
        ],
      });

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual(notAdded);

      expect(server.requestsFor(AddDietaryRestrictionDocument)).toEqual(
        Array.from({ length: adds }, () => ({
          input: {
            restrictionKind: { religiousDiet: 'HALAL' },
            severity: 'PREFERENCE',
          },
        })),
      );
    },
  );

  it.each([
    { held: 'INTOLERANCE', stated: 'ALLERGY', ends: 'ALLERGY' },
    { held: 'PREFERENCE', stated: 'INTOLERANCE', ends: 'INTOLERANCE' },
    { held: 'ALLERGY', stated: 'PREFERENCE', ends: 'ALLERGY' },
  ] as const)(
    'an existing account holding peanuts as $held, stated on the phone as $stated, ends with $ends',
    async ({ held, stated, ends }) => {
      const server = accepting();
      const restrictions = holdingRestrictions(server, [
        { id: 'theirs', intolerance: 'PEANUT', severity: held },
      ]);
      deviceClient({
        server,
        seed: [
          aDeviceProfile(),
          anAccount({
            id: 'device-1',
            dietaryProfile: null,
            restrictions: [
              { id: 'mine', intolerance: 'PEANUT', severity: stated },
            ],
          }),
          signedInFromThePhone({ account: 'existing' }),
        ],
      });

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect([...restrictions.values()]).toEqual([
        expect.objectContaining({ id: 'theirs', severity: ends }),
      ]);
    },
  );

  it('sends a new account each choice of the phone’s person alone, whichever it refuses', async () => {
    const server = accepting().answers(UpdateUserProfileDocument, {
      updateProfile: { ...REFUSED, disposition: 'FAIL' },
    });
    deviceClient({
      server,
      seed: [
        aDeviceProfile(),
        anAccount({
          id: 'device-1',
          profile: { firstName: 'Ada' },
          dietaryProfile: { id: 'dietary-1', cooksFor: 2 },
          restrictions: [{ id: 'diet-1', diet: 'KETO' }],
        }),
        // Signed in to on this phone before, and left without its data.
        anAccount({ id: 'user-2', profile: { firstName: 'Grace' } }),
        signedInFromThePhone(),
      ],
    });

    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([
      expect.objectContaining({ table: 'account', part: 'details' }),
    ]);
    // Only what it holds: a null would clear the name typed at sign-up.
    expect(server.requestsFor(UpdateUserProfileDocument)).toEqual([
      { input: { firstName: 'Ada' } },
    ]);
    expect(sent(server)).toEqual(
      expect.arrayContaining(
        [
          UpdateUserPreferencesDocument,
          UpdateDietaryProfileDocument,
          CompleteOnboardingDocument,
          AddDietaryRestrictionDocument,
        ].map(operationNameOf),
      ),
    );
  });

  it('states each table’s row in variables the account takes', async () => {
    const server = new EdgeServer().answersMatching(
      () => true,
      () => ({}),
    );
    deviceClient({ server, seed: [signedInFromThePhone()] });
    for (const upload of Object.values(FEATURE_DEVICE_UPLOADS)) {
      if (upload.kind !== 'sent') continue;
      const fields = upload.table.defaults?.fields;
      if (!isRecord(fields)) continue;
      const row = encodeRow(upload.table, {
        ...fields,
        id: `${upload.table.name}-1`,
      });
      const sends = [
        ...sendsOf(upload.sends(row, FRESH)),
        ...upload.finish(row, FRESH),
      ];
      await Promise.all(sends.map(send => send.run({})));
    }

    // The API refuses a null setting on a list's create, where its schema
    // allows one: a setting the list lacks is left out.
    const [list] = server.requestsFor(CreateShoppingListDocument);
    expect(list).toEqual({
      input: {
        id: 'shopping_list-1',
        name: expect.any(String),
        tags: [],
        isDefault: false,
      },
    });
  });

  it('counts a line’s amount of no unit in pieces, says how it was added and leaves its place to the account', async () => {
    const server = accepting();
    deviceClient({ server, seed: [signedInFromThePhone()] });
    const row = encodeRow(SHOPPING_LIST_ITEM_TABLE, {
      ...SHOPPING_LIST_ITEM_DEFAULTS.fields,
      id: 'line-1',
      item: null,
      itemName: 'Eggs',
      quantity: localLineQuantity(null, 3, ''),
      positionKey: '',
      sourceInfo: {
        ...SHOPPING_LIST_ITEM_DEFAULTS.fields.sourceInfo,
        addedContext: AddedContext.FromRecipe,
      },
    });

    const { sends } = SHOPPING_LIST_DEVICE_UPLOADS.shopping_list_item;
    for (const send of sendsOf(sends(row, FRESH))) {
      await send.run({ idempotencyKey: 'line-1' });
    }

    const [added] = server.requestsFor(AddItemToShoppingListDocument);
    expect(added).toEqual({
      input: expect.objectContaining({
        items: [
          expect.objectContaining({
            id: 'line-1',
            quantity: { value: 3, unit: PIECE_REF },
            recipeContext: { addedContext: AddedContext.FromRecipe },
          }),
        ],
      }),
    });
    expect(JSON.stringify(added)).not.toContain('positionKey');
  });

  it('states a stack’s category, a location typed on it by its name, and the alert its minimum asks for', async () => {
    const server = accepting().answers(PantryItemUploadStateDocument, {
      pantryItem: { id: 'stack-1', version: 2, isLowStockAlertEnabled: false },
    });
    deviceClient({ server, seed: [signedInFromThePhone()] });
    const { fields } = PANTRY_ITEM_DEFAULTS;
    const row = encodeRow(PANTRY_ITEM_TABLE, {
      ...fields,
      id: 'stack-1',
      pantryId: PANTRY_ID,
      itemName: 'Tomato sauce',
      minQuantity: { __typename: 'Quantity', value: 2, unitId: 'unit-jar' },
      storageLocation: localStorageLocation(null, 'Cellar'),
      item: {
        ...fields.item,
        categories: [
          {
            __typename: 'ItemCategory',
            id: 'item-category-1',
            isPrimary: true,
            category: { __typename: 'Category', id: 'cat-sauces', version: 1 },
          },
        ],
      },
    });

    const { needs, sends } = PANTRY_DEVICE_UPLOADS.pantry_item;
    for (const send of sendsOf(sends(row, FRESH))) {
      await send.run({ idempotencyKey: 'stack-1' });
    }

    // No row of the phone holds a typed location, so the send waits for none.
    expect(needs(row)).toEqual([{ table: 'pantry', id: PANTRY_ID }]);
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
      {
        input: expect.objectContaining({
          item: {
            inline: expect.objectContaining({ category: { id: 'cat-sauces' } }),
          },
          storage: expect.objectContaining({
            storageLocation: { name: 'Cellar' },
          }),
        }),
      },
    ]);
    expect(server.requestsFor(UpdatePantryItemDocument)).toEqual([
      { input: { id: 'stack-1', version: 2, isLowStockAlertEnabled: true } },
    ]);
  });

  it('counts a priced stack of no unit in pieces, which its price is per', async () => {
    const server = accepting();
    deviceClient({ server, seed: [signedInFromThePhone()] });
    const { fields } = PANTRY_ITEM_DEFAULTS;
    const money = { amount: '1.5', currencyCode: 'USD' };
    const row = encodeRow(PANTRY_ITEM_TABLE, {
      ...fields,
      id: 'stack-1',
      heldQuantity: { value: 2, unitId: '' },
      unitCost: { money, per: { value: 1, unitId: '' } },
    });

    await PANTRY_DEVICE_UPLOADS.pantry_item.sends(row, FRESH).create?.run({});

    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
      {
        input: expect.objectContaining({
          stockAmount: { packages: { count: 2, unit: PIECE_REF } },
          purchase: expect.objectContaining({
            unitPrice: { money, per: { value: 1, unit: PIECE_REF } },
          }),
        }),
      },
    ]);
  });

  it('reads every table it sends under that table’s own name', () => {
    const misnamed = Object.entries(FEATURE_DEVICE_UPLOADS).filter(
      ([table, upload]) =>
        upload.kind === 'sent' && upload.table.name !== table,
    );
    expect(misnamed).toEqual([]);
  });

  describe('when a send fails', () => {
    // A backoff's longest first wait: its base and half again at most.
    const FIRST_RETRY_MS = UPLOAD_RETRY_BASE_MS * 1.5;

    beforeEach(() => {
      jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
    });

    it('sends it again after each wait while the server fails, stuck from the third try', async () => {
      const server = signedInWithPhoneRows(
        accepting().fails(
          CreatePantryDocument,
          new ServerError('HTTP', {
            response: new Response('', { status: 503 }),
            bodyText: '',
          }),
          { times: TRIES_UNTIL_STUCK },
        ),
      );
      const progress = jest.fn();
      const states = () => progress.mock.calls.map(([{ state }]) => state);

      const upload = runDeviceUpload(progress);
      await server.receives(CreatePantryDocument);
      await jest.advanceTimersByTimeAsync(FIRST_RETRY_MS);
      expect(states()).not.toContain('stuck');
      await jest.advanceTimersByTimeAsync(FIRST_RETRY_MS * 2);
      expect(states().at(-1)).toBe('stuck');
      await jest.advanceTimersByTimeAsync(FIRST_RETRY_MS * 4);

      await expect(upload).resolves.toEqual([]);
      expect(states().at(-1)).toBe('sending');
      const [first, ...again] = server.keysFor(CreatePantryDocument);
      expect(first).toEqual(expect.any(String));
      expect(again).toEqual(Array(TRIES_UNTIL_STUCK).fill(first));
    });

    it('waits as long as a rate limit says before sending again', async () => {
      const server = signedInWithPhoneRows(
        accepting().fails(
          CreatePantryDocument,
          {
            message: 'Too many requests',
            extensions: {
              code: 'RATE_LIMIT_EXCEEDED',
              retryAfter: 30,
              disposition: 'RETRY',
            },
          },
          { times: 1 },
        ),
      );

      const upload = runDeviceUpload(jest.fn());
      await server.receives(CreatePantryDocument);
      await jest.advanceTimersByTimeAsync(29_000);
      expect(server.requestsFor(CreatePantryDocument)).toHaveLength(1);
      await jest.advanceTimersByTimeAsync(1_000);

      await expect(upload).resolves.toEqual([]);
      expect(server.requestsFor(CreatePantryDocument)).toHaveLength(2);
    });

    it('waits for a connection and goes on from the row it was sending', async () => {
      const server = signedInWithPhoneRows(
        accepting()
          .fails(
            CreatePantryDocument,
            new NetworkRequestError('Network request failed'),
            { times: 1 },
          )
          .holds(CreatePantryDocument),
      );
      const progress = jest.fn();

      const upload = runDeviceUpload(progress);
      await server.receives(CreatePantryDocument);
      server.health('down');
      useStore.setState({ isOnline: false, apiReachable: null });
      await server.release(CreatePantryDocument);
      await jest.advanceTimersByTimeAsync(FIRST_RETRY_MS);
      expect(progress).toHaveBeenLastCalledWith(
        expect.objectContaining({ state: 'offline' }),
      );
      expect(server.requestsFor(CreatePantryDocument)).toHaveLength(1);

      server.health('up');
      useStore.setState({ isOnline: true, apiReachable: true });
      await jest.advanceTimersByTimeAsync(FIRST_RETRY_MS);

      await expect(upload).resolves.toEqual([]);
      const [first, ...again] = server.keysFor(CreatePantryDocument);
      expect(first).toEqual(expect.any(String));
      expect(again).toEqual([first]);
    });

    it('puts each package in the account once, stopped between two of them', async () => {
      // It landed, and its answer was lost with the connection.
      const server = signedInWithPackages(
        { batches: [EGGS_SOON, EGGS_LATER] },
        refusingLater(accepting(), {
          __typename: 'ConflictError',
          code: 'ALREADY_EXISTS',
        }).fails(
          CreatePantryItemDocument,
          new NetworkRequestError('Network request failed'),
          { when: isLater, times: 1 },
        ),
      );
      const { user } = useStore.getState();
      const first = runDeviceUpload(jest.fn());
      await server.receives(CreatePantryItemDocument, 2);
      useStore.setState({ user: null });
      await Promise.all([
        expect(first).rejects.toThrow('The upload stopped'),
        jest.advanceTimersByTimeAsync(FIRST_RETRY_MS),
      ]);

      useStore.setState({ user });
      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      const ids = server
        .requestsFor(CreatePantryItemDocument)
        .map(({ input }) => idOf(input));
      expect(ids).toEqual(['eggs', 'twelve', 'twelve']);
      const [, sentFirst, sentAgain] = server.keysFor(CreatePantryItemDocument);
      expect(sentAgain).toBe(sentFirst);
    });

    it('names a refused recipe and the meal planned with it', async () => {
      const server = signedInWithPhoneRows(
        accepting().answers(CreateRecipeDocument, {
          createRecipe: {
            __typename: 'ValidationError',
            code: 'VALIDATION_FAILED',
            disposition: 'FAIL',
          },
        }),
      );

      const notAdded = await runDeviceUpload(jest.fn());

      expect(notAdded).toEqual(
        expect.arrayContaining([
          { table: 'recipe', id: 'recipe-1', label: 'Pancakes' },
          { table: 'meal_plan_item', id: 'meal-1', label: 'Pancakes' },
        ]),
      );
      expect(sent(server)).not.toContain('CreateMealPlanItem');
      expect(sent(server)).toContain('CreateMealPlan');
    });

    it('leaves out the save of a recipe the person deleted, and names its meal as the plan shows it', async () => {
      const server = signedInWithPhoneRows(
        accepting().answers(CreateMealPlanItemDocument, {
          createMealPlanItem: { ...REFUSED, disposition: 'FAIL' },
        }),
        [aRemovedRecipe('recipe-1')],
      );

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([
        {
          table: 'meal_plan_item',
          id: 'meal-1',
          label: tMealPlan('mealPlanItem.recipeUnavailable'),
        },
      ]);
      expect(server.requestsFor(AddRecipeToFavoritesDocument)).toEqual([]);
    });
  });
});
