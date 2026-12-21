import type { DocumentNode, OperationVariables } from '@apollo/client';
import { ServerError } from '@apollo/client/errors';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { anAccount } from '#/test-utils/builders/account';
import { deviceClient } from '#/test-utils/builders/deviceClient';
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
import { aRecipe, theSaves } from '#/test-utils/builders/recipe';
import type { Seed } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { aStore } from '#/test-utils/builders/store';
import { FEATURE_DEVICE_UPLOADS } from '#features/registry.data';
import {
  CreatePantryDocument,
  CreatePantryItemDocument,
  RestockPantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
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
} from '#features/shoppingList/graphql/shoppingList.generated';
import { SHOPPING_LIST_DEVICE_UPLOADS } from '#features/shoppingList/offline/deviceUpload';
import { ShoppingListUploadStateDocument } from '#features/shoppingList/offline/deviceUpload.generated';
import {
  PANTRY_ITEM_DEFAULTS,
  PANTRY_ITEM_TABLE,
} from '#entities/pantryItem/pantryRows.generated';
import { localStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { PANTRY_DEVICE_UPLOADS } from '#features/pantry/offline/deviceUpload';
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
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { AddDietaryRestrictionDocument } from '#operations/user/user.generated';
import { encodeRow } from '#replica/rowTables';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { runDeviceUpload } from '../runDeviceUpload';
import { UPLOAD_RETRY_BASE_MS } from '../uploadDeviceRows';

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
      aHome({ id: HOME_ID, pantries: [PANTRY_ID] }),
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
        meals: [aPlannedMeal({ id: 'meal-1', recipe: { id: 'recipe-1' } })],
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

    await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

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

  describe('a stack held in packages', () => {
    const dollars = (amount: number) => ({ amount, currencyCode: 'USD' });

    it('opens with its first package, and each other one joins it under its own id', async () => {
      const server = signedInWithPackages({
        expiresOn: '2027-01-05',
        storeName: 'Market',
        batches: [
          { ...EGGS_SOON, costPerUnit: dollars(0.5) },
          {
            ...EGGS_LATER,
            costPerUnit: dollars(0.25),
            storeName: 'Deli',
          },
          aPantryItemBatch({
            id: 'used-up',
            batchNumber: 3,
            quantity: 0,
            status: 'DEPLETED',
          }),
        ],
      });

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([]);

      expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
        {
          input: expect.objectContaining({
            id: 'eggs',
            stockAmount: amountOf(6),
            expiresOn: '2027-01-05',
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
      ]);
      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
    });

    it('takes a package with notes as a restock, which states them', async () => {
      const server = signedInWithPackages({
        batches: [
          { ...EGGS_SOON, notes: 'From the neighbour' },
          { ...EGGS_LATER, costPerUnit: dollars(0.25), storeName: 'Market' },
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

    it('names a package the account refuses by its food', async () => {
      signedInWithPackages(
        { batches: [EGGS_SOON, EGGS_LATER] },
        refusingLater(accepting(), REFUSED),
      );

      await expect(runDeviceUpload(jest.fn())).resolves.toEqual([
        { table: 'pantry_item_batch', id: 'twelve', label: 'Eggs' },
      ]);
    });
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
      takes: 'keeps its own settings, diet and default list',
      isDefault: false,
      stated: [],
    },
  ])('$account account $takes', async ({ account, isDefault, stated }) => {
    const server = accepting();
    deviceClient({
      server,
      seed: [
        aDeviceProfile(),
        anAccount({
          id: 'device-1',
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
    expect(others).toEqual(
      stated.length === 0
        ? []
        : expect.arrayContaining(stated.map(operationNameOf)),
    );
  });

  it('states each table’s row in variables the account takes', async () => {
    const server = new EdgeServer().answersMatching(
      () => true,
      () => ({}),
    );
    deviceClient({ server, seed: [signedInFromThePhone()] });
    const context = { account: 'new' as const, rowsOf: () => [] };

    for (const upload of Object.values(FEATURE_DEVICE_UPLOADS)) {
      const fields = upload.kind === 'sent' && upload.table.defaults?.fields;
      if (upload.kind === 'leftOut' || !isRecord(fields)) continue;
      const row = encodeRow(upload.table, {
        ...fields,
        id: `${upload.table.name}-1`,
      });
      const sends = [...upload.sends(row, context), ...upload.finish(row)];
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
    for (const send of sends(row, { account: 'new', rowsOf: () => [] })) {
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

  it('states a stack’s category, and a location typed on it by its name', async () => {
    const server = accepting();
    deviceClient({ server, seed: [signedInFromThePhone()] });
    const { fields } = PANTRY_ITEM_DEFAULTS;
    const row = encodeRow(PANTRY_ITEM_TABLE, {
      ...fields,
      id: 'stack-1',
      pantryId: PANTRY_ID,
      itemName: 'Tomato sauce',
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
    for (const send of sends(row, { account: 'new', rowsOf: () => [] })) {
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

    it('sends it again after a wait when the server fails', async () => {
      const server = signedInWithPhoneRows(
        accepting().fails(
          CreatePantryDocument,
          new ServerError('HTTP', {
            response: new Response('', { status: 503 }),
            bodyText: '',
          }),
          { times: 1 },
        ),
      );

      const upload = runDeviceUpload(jest.fn());
      await server.receives(CreatePantryDocument);
      await jest.advanceTimersByTimeAsync(FIRST_RETRY_MS);

      await expect(upload).resolves.toEqual([]);
      const [first, ...again] = server.keysFor(CreatePantryDocument);
      expect(first).toEqual(expect.any(String));
      expect(again).toEqual([first]);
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
        expect.objectContaining({ waiting: true }),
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
  });
});
