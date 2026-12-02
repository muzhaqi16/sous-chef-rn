/**
 * Local-first invariant: after an optimistic add, the list query that renders
 * the new row must still read COMPLETE from the cache.
 *
 * Why this matters more than it looks. Apollo has no `returnPartialData` on
 * these hooks, so ONE missing field anywhere in the selection makes `useQuery`
 * hand back no data at all and go to the network:
 *
 *  - Online that is invisible. The background refetch returns the full node a
 *    few hundred ms later and the list repaints.
 *  - Offline there is no refetch. `offlineReadLink` re-reads the same
 *    incomplete cache, reports a miss, and `usePantryQuery`'s
 *    `errorPolicy: 'ignore'` + `usePreservedConnection` re-serve the
 *    PRE-ADD snapshot. The item is queued and replays fine on reconnect, but it
 *    is invisible for the whole offline session — the local-first promise
 *    silently broken, with no error anywhere.
 *
 * One field short is enough: a row without `createdAt`, which `GetPantry`
 * selects on every node, strands the whole list.
 *
 * Two writers are covered, because both produce the entity the list reads:
 *  1. the optimistic entity written before the mutation fires, and
 *  2. the mutation's own response shape (`CreatePantryItem`), which a queued
 *     create's replay lands too, possibly while still offline, where a missing
 *     field leaves the row invisible until a full network read.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { graphql, print, Kind, type DocumentNode } from 'graphql';
import type { SelectionSetNode, FragmentDefinitionNode } from 'graphql';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { addMocksToSchema } from '@graphql-tools/mock';
import { gql, type ApolloCache } from '@apollo/client';
import {
  Home_MembershipRowFragmentDoc,
  Home_RowFragmentDoc,
} from '#features/home/cache/home.generated';
import type { Unmasked } from '@apollo/client/masking';
import {
  MealPlanType,
  MealType,
  UnitType,
  type CreateRecipeInput,
} from '#graphql/generated/schemaTypes';
import { MealPlanReadersFragmentDoc } from '#graphql/readers/mealPlanReaders.generated';
import { MealPlanItemReadersFragmentDoc } from '#graphql/readers/mealPlanItemReaders.generated';
import { MealTemplateReadersFragmentDoc } from '#graphql/readers/mealTemplateReaders.generated';
import { MealTemplateItemReadersFragmentDoc } from '#graphql/readers/mealTemplateItemReaders.generated';
import { writeLocalMealPlan } from '#features/mealPlan/cache/mealPlan';
import { showLocalMealPlanItem } from '#features/mealPlan/cache/mealPlanItem';
import { writeLocalMealTemplate } from '#features/mealPlan/cache/mealTemplate';
import {
  addTemplateItemToCache,
  localTemplateItem,
} from '#features/mealPlan/cache/mealTemplateItem';
import { writeLocalFavorite } from '#features/recipes/cache/favorites';
import { makeCache } from '#apollo/cache';
import {
  GetMealPlansDocument,
  MealPlanForEventDocument,
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  GetMealPlanDocument,
  type GetMealPlanQuery,
} from '#features/mealPlan/screens/useMealPlan.generated';
import {
  GetMealTemplatesDocument,
  GetMealTemplateDocument,
  GetMealTemplateForEditDocument,
  MealTemplateForEventDocument,
  CreateMealTemplateDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import {
  readPlanSource,
  readTemplateSource,
} from '#features/mealPlan/cache/derivationSources';
import { MealPlanMain_MealPlanFragmentDoc } from '#features/mealPlan/screens/MealPlanMain.generated';
import { MealPlanSettingsSheet_MealPlanFragmentDoc } from '#features/mealPlan/components/MealPlanSettingsSheet.generated';
import { UseGenerateShoppingList_MealPlanFragmentDoc } from '#features/mealPlan/hooks/useGenerateShoppingList.generated';
import { UseDuplicateMealPlan_MealPlanFragmentDoc } from '#features/mealPlan/hooks/useDuplicateMealPlan.generated';
import { MEALS_PAGE_SIZE } from '#features/mealPlan/utils/mealPlanPaging';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import * as cacheUpdaters from '#apollo/utils/cacheUpdaters';
import {
  GetPantryDocument,
  CreatePantryItemDocument,
  type GetPantryQuery,
} from '#features/pantry/graphql/pantry.generated';
import { GetPantryItemBatchesDocument } from '#entities/pantryItem/batches.generated';
import { GetPantryItemDocument } from '#features/pantry/screens/usePantryItemDetailData.generated';
import { MoveShoppingItemToPantryDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';
import { PantryItemsForEventsDocument } from '#features/pantry/hooks/usePantrySubscriptions.generated';
import { NotificationForEventDocument } from '#features/notifications/hooks/useNotifications.generated';
import { GetNotificationsDocument } from '#features/notifications/graphql/notifications.generated';
import {
  InviteToHomeDocument,
  GetHomesDocument,
  CreateHomeDocument,
  AcceptHomeInviteDocument,
  type GetHomesQuery,
} from '#operations/home/home.generated';
import { GetHomeDocument } from '#features/home/screens/useHomeDetailManagement.generated';
import { writeLocalHome } from '#features/home/cache/optimisticHome';
import {
  CreateStorageLocationDocument,
  GetStorageLocationsDocument,
} from '#features/catalog/graphql/storageLocation.generated';
import {
  ShoppingListItemsForEventsDocument,
  UseShoppingListSubscriptions_ItemFragmentDoc,
} from '#features/shoppingList/hooks/useShoppingListSubscriptions.generated';
import {
  GetShoppingListItemsFilteredDocument,
  GetShoppingListDetailsDocument,
  GetShoppingListsLiteDocument,
  CreateShoppingListDocument,
  AddCollaboratorDocument,
  type GetShoppingListItemsFilteredQuery,
  type GetShoppingListsLiteQuery,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  AddRecipeToFavoritesDocument,
  GetRecipeDocument,
  type GetRecipeQuery,
} from '#features/recipes/graphql/recipe.generated';
import {
  MySavedRecipesDocument,
  type MySavedRecipesQuery,
} from '#features/recipes/screens/useSavedRecipes.generated';
import {
  MyRecipesDocument,
  type MyRecipesQuery,
} from '#features/recipes/screens/useRecipeManagement.generated';
import { writeLocalRecipe } from '#features/recipes/utils/recipeCacheWriters';
import {
  writeLocalPantryItem,
  type LocalPantryItem,
} from '#entities/pantryItem/writeLocalPantryItem';
import {
  addToPantryItemsCache,
  type PantryItemRef,
} from '#entities/pantryItem/items';
import { writeLocalPantry } from '#features/pantry/cache/pantry';
import { AddedShoppingListItemFieldsFragmentDoc } from '#features/shoppingList/graphql/shoppingListFragments.generated';
import { addNewItemToShoppingListCache } from '#entities/shoppingList/connections';
import {
  addLocalShoppingListItem,
  createLocalShoppingListItem,
} from '#entities/shoppingList/items';
import { writeLocalShoppingList } from '#entities/shoppingList/list';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';
import { todayKey } from '#utils/dateUtils';
import { seedFragment, seedQuery } from '#/test-utils/apolloMockProvider';

const NOW = '2026-10-30T10:00:00.000Z';

const mockedSchema = addMocksToSchema({
  schema: makeExecutableSchema({
    typeDefs: fs.readFileSync(
      path.resolve(__dirname, '../../src/graphql/generated/schema.graphql'),
      'utf8',
    ),
  }),
  // Every field resolves to a value, so an executed operation yields a result
  // that is complete BY CONSTRUCTION for its own selection — the baseline the
  // optimistic entity has to match.
  mocks: {
    ID: () => 'mock-id',
    String: () => 'mock-string',
    Int: () => 1,
    Float: () => 1,
    Boolean: () => true,
    DateTime: () => '2026-01-01T00:00:00.000Z',
    LocalDate: () => '2026-01-01',
    Date: () => '2026-01-01',
    JSON: () => ({}),
    BigInt: () => '1',
    FlexibleQuantity: () => '1',
    EmailAddress: () => 'mock@example.com',
    URL: () => 'https://example.com/mock',
    TimeZone: () => 'UTC',
    CountryCode: () => 'US',
    CurrencyCode: () => 'USD',
    // Result unions default to their first member (an error type), which would
    // leave the success inline fragment unmatched and the payload undefined.
    CreatePantryItemResult: () => ({ __typename: 'CreatePantryItemPayload' }),
    MoveShoppingItemToPantryResult: () => ({
      __typename: 'MoveShoppingItemToPantryPayload',
    }),
    CreateReceiptCheckInResult: () => ({
      __typename: 'CreateReceiptCheckInPayload',
    }),
  },
});

/** Adds `__typename` the way InMemoryCache does before reading/writing. */
const typenameTransformer = makeCache();

async function runAgainstSchema<T = Record<string, unknown>>(
  document: DocumentNode,
  variables: Record<string, unknown>,
): Promise<T> {
  const result = await graphql({
    schema: mockedSchema,
    source: print(typenameTransformer.transformDocument(document)),
    variableValues: variables,
  });
  if (result.errors) throw new Error(JSON.stringify(result.errors, null, 2));
  return result.data as T;
}

/**
 * Writes an answer as Apollo does when it arrives, through its own document, so
 * aliased fields land under their field names. Linking a row whose entity was
 * never written would merge the response object by its keys instead.
 */
function landAnswer(
  cache: ApolloCache,
  document: DocumentNode,
  variables: Record<string, unknown>,
  result: object,
): void {
  const operation = document.definitions.find(
    definition => definition.kind === Kind.OPERATION_DEFINITION,
  );
  cache.write({
    query: document,
    variables,
    result,
    dataId:
      operation?.kind === Kind.OPERATION_DEFINITION &&
      operation.operation === 'query'
        ? 'ROOT_QUERY'
        : 'ROOT_MUTATION',
  });
}

/** Renders `diff.missing` as a readable assertion message. */
const describeMissing = (missing: unknown): string =>
  missing ? JSON.stringify(missing, null, 2) : 'none';

/** Union of the unit fields every pantry list consumer reads. */
const TestUnitFragment = gql`
  fragment _TestUnit on Unit {
    id
    name
    symbol
    type
    displayAsFraction
  }
`;

const PANTRY_VARS = { id: 'pantry-1', itemsFirst: 50, today: '2026-09-22' };
const LIST_VARS = { id: 'list-1', first: 20, isPurchased: false };

/** A local create, as production makes one: write the row, then link it. */
function addLocalRow(
  cache: ApolloCache,
  id: string,
  row: LocalPantryItem,
): void {
  writeLocalPantryItem(cache, id, row, NOW);
  addToPantryItemsCache(cache, row.pantryId, { __typename: 'PantryItem', id });
}

async function seedPantryCache() {
  const cache = makeCache();
  // `Unmasked` because writeQuery takes the full shape, fragment spreads
  // included — the masked type hides them behind $fragmentRefs.
  const data = await runAgainstSchema<Unmasked<GetPantryQuery>>(
    GetPantryDocument,
    PANTRY_VARS,
  );
  // The mocked schema resolves every field, so the pantry is always present.
  data.pantry!.id = 'pantry-1';
  seedQuery(cache, { query: GetPantryDocument, variables: PANTRY_VARS, data });
  return cache;
}

const readPantry = (cache: ReturnType<typeof makeCache>) =>
  cache.diff<Unmasked<GetPantryQuery>>({
    query: GetPantryDocument,
    variables: PANTRY_VARS,
    optimistic: true,
    returnPartialData: true,
  });

/**
 * Asserts the diff read complete and hands back the pantry for field-by-field
 * reads. `expect(...).toBe(true)` checks at runtime but doesn't narrow the
 * DiffResult union, and the incomplete arm types every field as optional.
 */
function expectCompletePantry(
  diff: ReturnType<typeof readPantry>,
): NonNullable<Unmasked<GetPantryQuery>['pantry']> {
  expect(describeMissing(diff.missing)).toBe('none');
  expect(diff.complete).toBe(true);
  if (!diff.complete || !diff.result.pantry) {
    throw new Error('pantry diff was incomplete');
  }
  return diff.result.pantry;
}

/** Flattens a selection set to dotted leaf paths, resolving fragment spreads. */
function flattenSelection(
  selectionSet: SelectionSetNode,
  fragmentsByName: Map<string, FragmentDefinitionNode>,
  prefix = '',
  out = new Set<string>(),
  seen = new Set<string>(),
): Set<string> {
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      if (selection.name.value === '__typename') continue;
      const key = prefix
        ? `${prefix}.${selection.name.value}`
        : selection.name.value;
      if (selection.selectionSet) {
        flattenSelection(
          selection.selectionSet,
          fragmentsByName,
          key,
          out,
          seen,
        );
      } else {
        out.add(key);
      }
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const fragment = fragmentsByName.get(selection.name.value);
      if (!fragment)
        throw new Error(`unresolved spread ${selection.name.value}`);
      const guard = `${prefix}|${selection.name.value}`;
      if (seen.has(guard)) continue;
      seen.add(guard);
      flattenSelection(
        fragment.selectionSet,
        fragmentsByName,
        prefix,
        out,
        seen,
      );
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      flattenSelection(
        selection.selectionSet,
        fragmentsByName,
        prefix,
        out,
        seen,
      );
    }
  }
  return out;
}

/**
 * `flattenSelection` skips `__typename`, so a selection of only that flattens to
 * nothing, and an empty side compares clean against anything.
 */
function expectSelected(count: number, label: string): void {
  expect({ label, selectedFields: count }).not.toEqual({
    label,
    selectedFields: 0,
  });
}

const fragmentsOf = (document: DocumentNode) =>
  new Map(
    document.definitions
      .filter(
        (definition): definition is FragmentDefinitionNode =>
          definition.kind === Kind.FRAGMENT_DEFINITION,
      )
      .map(definition => [definition.name.value, definition]),
  );

/** Finds the first field named `name` anywhere in a document. */
function findFieldSelection(
  document: DocumentNode,
  name: string,
): SelectionSetNode {
  let found: SelectionSetNode | undefined;
  const walk = (selectionSet: SelectionSetNode) => {
    for (const selection of selectionSet.selections) {
      if (!('selectionSet' in selection) || !selection.selectionSet) continue;
      if (selection.kind === Kind.FIELD && selection.name.value === name) {
        found ??= selection.selectionSet;
      }
      walk(selection.selectionSet);
    }
  };
  for (const definition of document.definitions) {
    if ('selectionSet' in definition) walk(definition.selectionSet);
  }
  if (!found) throw new Error(`no field ${name} in document`);
  return found;
}

/** The `edges { node { … } }` selection under a named connection field. */
function findConnectionNode(
  document: DocumentNode,
  connectionField?: string,
): SelectionSetNode {
  if (!connectionField) return findFieldSelection(document, 'node');
  const fragmentsByName = fragmentsOf(document);
  let found: SelectionSetNode | undefined;
  const walk = (selectionSet: SelectionSetNode, seen: Set<string>) => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FRAGMENT_SPREAD) {
        const fragment = fragmentsByName.get(selection.name.value);
        if (fragment && !seen.has(selection.name.value)) {
          seen.add(selection.name.value);
          walk(fragment.selectionSet, seen);
        }
        continue;
      }
      if (!('selectionSet' in selection) || !selection.selectionSet) continue;
      if (
        selection.kind === Kind.FIELD &&
        selection.name.value === connectionField
      ) {
        found ??= findFieldSelection(
          {
            kind: Kind.DOCUMENT,
            definitions: [
              {
                ...document.definitions[0]!,
                selectionSet: selection.selectionSet,
              },
            ],
          } as DocumentNode,
          'node',
        );
      }
      walk(selection.selectionSet, seen);
    }
  };
  for (const definition of document.definitions) {
    if ('selectionSet' in definition) walk(definition.selectionSet, new Set());
  }
  if (!found) throw new Error(`no connection ${connectionField} in document`);
  return found;
}

/**
 * Asserts a writing document selects everything the reading query reads off a
 * connection node. A path the writer omits is a field the cache will not hold,
 * which under `returnPartialData: false` empties the reader entirely.
 */
function expectWriterCoversReader(
  writerDocument: DocumentNode,
  writerField: string,
  readerDocument: DocumentNode,
  label: string,
  connectionField?: string,
): void {
  const required = flattenSelection(
    findConnectionNode(readerDocument, connectionField),
    fragmentsOf(readerDocument),
  );
  const written = flattenSelection(
    findFieldSelection(writerDocument, writerField),
    fragmentsOf(writerDocument),
  );
  expectSelected(required.size, label);
  expect({
    label,
    missing: [...required].filter(field => !written.has(field)).sort(),
  }).toEqual({ label, missing: [] });
}

/**
 * Asserts two writers of the same entity select the identical field set. A
 * reader comparison catches both drifting below what a screen reads; it does
 * not catch one being edited and its twin forgotten, which is the shape a
 * per-feature copy of a mutation actually fails in.
 */
function expectWritersAgree(
  a: { document: DocumentNode; field: string; label: string },
  b: { document: DocumentNode; field: string; label: string },
): void {
  const fieldsOf = (writer: typeof a): string[] =>
    [
      ...flattenSelection(
        findFieldSelection(writer.document, writer.field),
        fragmentsOf(writer.document),
      ),
    ].sort();
  const left = fieldsOf(a);
  const right = fieldsOf(b);
  expectSelected(left.length, a.label);
  expect({
    [`only in ${a.label}`]: left.filter(field => !right.includes(field)),
    [`only in ${b.label}`]: right.filter(field => !left.includes(field)),
  }).toEqual({ [`only in ${a.label}`]: [], [`only in ${b.label}`]: [] });
}

describe('optimistic entity completeness', () => {
  describe('pantry', () => {
    it('seeded pantry reads complete (baseline)', async () => {
      const cache = await seedPantryCache();
      expect(readPantry(cache).complete).toBe(true);
    });

    // A pantry created OFFLINE has never been fetched, so the optimistic write
    // is the only thing in the cache. One field short and `GetPantry` returns
    // nothing at all, which shows as an empty pantry the user cannot add to.
    it('an optimistic-only pantry reads complete for GetPantry', () => {
      const cache = makeCache();
      writeLocalPantry(
        cache,
        'pantry-1',
        {
          homeId: 'home-1',
          name: 'Kitchen Pantry',
          isDefault: true,
        },
        todayKey(),
      );

      const diff = readPantry(cache);
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });

    // The pantry's locations are its home's: the create writes back what the
    // home holds, never an empty list over it.
    it("an optimistic pantry reads its home's held locations and keeps them", () => {
      const cache = makeCache();
      seedQuery(cache, {
        query: GetStorageLocationsDocument,
        variables: { homeId: 'home-1' },
        data: {
          home: {
            id: 'home-1',
            storageLocationsConnection: {
              edges: [
                { node: { __typename: 'StorageLocation', id: 'loc-1' } },
                { node: { __typename: 'StorageLocation', id: 'loc-2' } },
              ],
            },
          },
        },
      });

      writeLocalPantry(
        cache,
        'pantry-1',
        { homeId: 'home-1', name: 'Kitchen Pantry' },
        todayKey(),
      );

      const locationIds = (
        connection: { edges: { node: { id: string } }[] } | undefined,
      ) => connection?.edges.map(({ node }) => node.id);
      expect(
        locationIds(
          expectCompletePantry(readPantry(cache)).home
            .storageLocationsConnection,
        ),
      ).toEqual(['loc-1', 'loc-2']);
      expect(
        locationIds(
          cache.readQuery({
            query: GetStorageLocationsDocument,
            variables: { homeId: 'home-1' },
          })?.home?.storageLocationsConnection,
        ),
      ).toEqual(['loc-1', 'loc-2']);
    });

    it('keeps GetPantry complete after an optimistic add', async () => {
      const cache = await seedPantryCache();

      addLocalRow(cache, 'client-cuid-1', {
        pantryId: 'pantry-1',
        itemName: 'Offline Milk',
        quantity: 2,
      });

      expectCompletePantry(readPantry(cache));
    });

    it('keeps GetPantry complete when the item carries a cached unit', async () => {
      const cache = await seedPantryCache();
      // A unit id at an add site always comes from something already fetched
      // (unit autocomplete, an item's defaultUnit), so model that.
      seedFragment(cache, {
        id: cache.identify({ __typename: 'Unit', id: 'unit-1' }),
        fragment: TestUnitFragment,
        fragmentName: '_TestUnit',
        data: asAbbreviation({
          __typename: 'Unit',
          id: 'unit-1',
          name: 'liter',
          symbol: 'L',
          type: UnitType.Volume,
          displayAsFraction: false,
        }),
      });

      addLocalRow(cache, 'client-cuid-2', {
        pantryId: 'pantry-1',
        itemName: 'Offline Milk',
        quantity: 2,
        unitId: 'unit-1',
      });

      const pantry = expectCompletePantry(readPantry(cache));
      // The cached unit is referenced, not overwritten with placeholders.
      const edge = pantry.itemsConnection.edges.find(
        e => e.node.id === 'client-cuid-2',
      );
      expect(edge?.node.unit?.symbol).toBe('L');
    });

    it('keeps GetPantry complete when the unit is NOT cached', async () => {
      const cache = await seedPantryCache();

      addLocalRow(cache, 'client-cuid-3', {
        pantryId: 'pantry-1',
        itemName: 'Offline Milk',
        unitId: 'never-fetched-unit',
      });

      // No complete Unit to reference → no unit at all, rather than a stub that
      // would strand the read.
      expectCompletePantry(readPantry(cache));
    });

    it('keeps GetPantry complete after the CreatePantryItem response lands', async () => {
      const cache = await seedPantryCache();
      // The mocks resolve every field regardless of the input, so this only
      // has to satisfy the required-variable check.
      const variables = {
        input: {
          pantryId: 'pantry-1',
          item: { id: 'item-1' },
          amount: { measured: { quantity: 1 } },
        },
        today: '2026-09-22',
      };
      const created = await runAgainstSchema<{
        createPantryItem: { pantryItem: PantryItemRef & { pantryId: string } };
      }>(CreatePantryItemDocument, variables);
      const pantryItem = created.createPantryItem.pantryItem;
      pantryItem.id = 'server-item-1';
      pantryItem.pantryId = 'pantry-1';

      landAnswer(cache, CreatePantryItemDocument, variables, created);
      addToPantryItemsCache(cache, 'pantry-1', pantryItem);

      expectCompletePantry(readPantry(cache));
    });

    it('keeps GetPantry complete after a MoveShoppingItemToPantry response lands', async () => {
      // A move that RESTOCKS an existing stack returns that stack's id, and
      // this response is the only field source for the row linked into the
      // connection — on the online update and on the offline replay alike.
      const cache = await seedPantryCache();
      const variables = {
        input: {
          id: 'list-item-1',
          pantryId: 'pantry-1',
          amount: { measured: { quantity: 1 } },
        },
        today: '2026-09-22',
      };
      const moved = await runAgainstSchema<{
        moveShoppingItemToPantry: {
          pantryItem: PantryItemRef & { pantryId: string };
        };
      }>(MoveShoppingItemToPantryDocument, variables);
      const pantryItem = moved.moveShoppingItemToPantry.pantryItem;
      pantryItem.id = 'server-item-restocked';
      pantryItem.pantryId = 'pantry-1';

      landAnswer(cache, MoveShoppingItemToPantryDocument, variables, moved);
      addToPantryItemsCache(cache, 'pantry-1', pantryItem);

      expectCompletePantry(readPantry(cache));
    });

    it('keeps GetPantry complete after a CreateReceiptCheckIn response lands', async () => {
      // A checked-in line answers with the stack it recorded, the held one on a
      // restock: the only field source for the row the reconcile links.
      const cache = await seedPantryCache();
      const variables = {
        input: {
          id: 'checkin-1',
          pantryId: 'pantry-1',
          purchasedOn: '2026-10-15',
          lines: [],
        },
        today: '2026-10-15',
      };
      const checkedIn = await runAgainstSchema<{
        createReceiptCheckIn: {
          results: { pantryItem: PantryItemRef & { pantryId: string } }[];
        };
      }>(CreateReceiptCheckInDocument, variables);
      const [first] = checkedIn.createReceiptCheckIn.results;
      expect(first).toBeDefined();
      const pantryItem = first!.pantryItem;
      pantryItem.id = 'server-item-checked-in';
      pantryItem.pantryId = 'pantry-1';

      landAnswer(cache, CreateReceiptCheckInDocument, variables, checkedIn);
      addToPantryItemsCache(cache, 'pantry-1', pantryItem);

      expectCompletePantry(readPantry(cache));
    });

    it('keeps GetPantry complete after a pantry event read-back lands', async () => {
      // A housemate's add arrives as an envelope plus an id; the handler reads
      // the values back with PantryItemsForEvents and links the row. A cache
      // write triggers no fetch on a mounted watcher, so a field this misses
      // blanks the viewer's list until the screen is remounted.
      const cache = await seedPantryCache();
      const variables = { ids: ['server-item-from-event'] };
      const event = await runAgainstSchema<{
        pantryItemsByIds: Array<PantryItemRef & { pantryId: string }>;
      }>(PantryItemsForEventsDocument, variables);
      const [item] = event.pantryItemsByIds;
      if (!item) throw new Error('the schema answered no row');
      item.id = 'server-item-from-event';
      item.pantryId = 'pantry-1';

      landAnswer(cache, PantryItemsForEventsDocument, variables, event);
      addToPantryItemsCache(cache, 'pantry-1', item);

      expectCompletePantry(readPantry(cache));
    });

    // The LIST cases above are the only completeness this file ever asserted,
    // which is exactly why the DETAIL gap survived: an optimistic item was
    // list-complete and detail-incomplete, so tapping a freshly created row
    // sent `GetPantryItem` to a server that had no such id yet. Offline that
    // has no recovery at all.
    describe('detail queries', () => {
      it('keeps GetPantryItem complete after an optimistic add', async () => {
        const cache = await seedPantryCache();
        addLocalRow(cache, 'client-cuid-detail', {
          pantryId: 'pantry-1',
          itemName: 'Offline Milk',
          quantity: 2,
        });

        const diff = cache.diff({
          query: GetPantryItemDocument,
          variables: { id: 'client-cuid-detail' },
          optimistic: true,
          returnPartialData: true,
        });
        expect(describeMissing(diff.missing)).toBe('none');
        expect(diff.complete).toBe(true);
      });

      it('keeps GetPantryItem complete for a row carrying a unit', async () => {
        // A unit cached with the five fields the LIST selects, while the detail
        // selects eleven: the local row must complete the unit, or the detail
        // read reports `Can't find field 'isMetric'` and blanks offline. It
        // bites precisely when the Unit IS cached, which no case above covers.
        const cache = await seedPantryCache();
        seedFragment(cache, {
          id: 'Unit:unit-1',
          fragment: gql`
            fragment _SeedListShapedUnit on Unit {
              id
              name
              symbol
              type
              displayAsFraction
            }
          `,
          data: asAbbreviation({
            __typename: 'Unit',
            id: 'unit-1',
            name: 'gram',
            symbol: 'g',
            type: 'WEIGHT',
            displayAsFraction: false,
          }),
        });

        addLocalRow(cache, 'client-cuid-unit', {
          pantryId: 'pantry-1',
          itemName: 'Offline Flour',
          quantity: 2,
          unitId: 'unit-1',
        });

        const diff = cache.diff({
          query: GetPantryItemDocument,
          variables: { id: 'client-cuid-unit' },
          optimistic: true,
          returnPartialData: true,
        });
        expect(describeMissing(diff.missing)).toBe('none');
        expect(diff.complete).toBe(true);
      });

      it('writes the measurement profile a stack has not been given yet', () => {
        // A stack seeds its portion profile from the catalog server-side, so an
        // offline create has none. The fields must still be WRITTEN as null:
        // absent is not null to `cache.diff`, and one missing field makes the
        // whole detail read incomplete, which blanks the screen offline.
        const cache = makeCache();
        writeLocalPantryItem(
          cache,
          'client-cuid-profile',
          { pantryId: 'pantry-1', itemName: 'Offline Garlic', quantity: 1 },
          NOW,
        );
        const row = cache.extract()['PantryItem:client-cuid-profile'];

        expect(row).toHaveProperty('portionUnitId', null);
        expect(row).toHaveProperty('portionUnit', null);
        expect(row).toHaveProperty('remainingPortions', null);
      });

      it('keeps GetPantryItemBatches complete after an optimistic add', async () => {
        const cache = await seedPantryCache();
        addLocalRow(cache, 'client-cuid-batches', {
          pantryId: 'pantry-1',
          itemName: 'Offline Milk',
          quantity: 1,
        });

        const diff = cache.diff({
          query: GetPantryItemBatchesDocument,
          variables: { pantryItemId: 'client-cuid-batches' },
          optimistic: true,
          returnPartialData: true,
        });
        expect(describeMissing(diff.missing)).toBe('none');
        expect(diff.complete).toBe(true);
      });

      // The stub supplies neutral values for catalog fields the client cannot
      // know. It must never supply them for an item that HAS them: the user
      // usually picks from the catalog, and defaulting `photos` or
      // `nutritionFacts` onto a real `Item` would blank the detail screen's
      // carousel and nutrition panel until a refetch. Group-at-a-time reads are what make
      // that safe, so this is the test that keeps the grouping honest.
      it('never overwrites catalog fields an Item already has', async () => {
        const cache = await seedPantryCache();
        const realItem = {
          __typename: 'Item',
          version: 1,
          id: 'catalog-item-1',
          name: 'Whole Milk',
          canEdit: true,
          imageUrl: 'https://example.test/milk.png',
          images: [
            {
              __typename: 'ItemImage',
              id: 'image-1',
              url: 'https://a',
              kind: null,
            },
          ],
          photos: [
            {
              __typename: 'ItemPhoto',
              id: 'photo-1',
              url: 'https://p',
              perspective: 'FRONT',
              isPrimary: true,
              status: 'READY',
              credit: null,
              variants: [],
            },
          ],
          shelfLifeDays: 7,
          shelfLifeOpenedDays: 3,
          shownNutrition: {
            __typename: 'ShownNutrition',
            facts: {
              __typename: 'NutritionFacts',
              id: 'facts-1',
              calories: 42,
              totalFat: 1,
              saturatedFat: null,
              transFat: null,
              cholesterol: null,
              sodium: null,
              totalCarbs: 5,
              dietaryFiber: null,
              totalSugars: null,
              addedSugars: null,
              protein: 3,
              vitaminD: null,
              calcium: null,
              iron: null,
              potassium: null,
              servingSize: 100,
              servingUnit: 'ml',
            },
            typicalOf: null,
          },
          categories: [
            {
              __typename: 'ItemCategory',
              id: 'item-cat-1',
              isPrimary: true,
              category: {
                __typename: 'Category',
                version: 1,
                id: 'cat-1',
                name: 'Dairy',
              },
            },
          ],
        };
        seedFragment(cache, {
          id: cache.identify(realItem),
          fragment: gql`
            fragment _SeedCatalogItem on Item {
              id
              version
              name
              canEdit
              imageUrl
              images {
                id
                url
                kind
              }
              photos {
                id
                url
                perspective
                isPrimary
                status
                credit {
                  license
                  licenseUrl
                  sourceUrl
                  text
                }
                variants {
                  id
                  url
                  kind
                }
              }
              shelfLifeDays
              shelfLifeOpenedDays
              shownNutrition {
                facts {
                  id
                  calories
                  totalFat
                  saturatedFat
                  transFat
                  cholesterol
                  sodium
                  totalCarbs
                  dietaryFiber
                  totalSugars
                  addedSugars
                  protein
                  vitaminD
                  calcium
                  iron
                  potassium
                  servingSize
                  servingUnit
                }
                typicalOf {
                  id
                  name
                }
              }
              categories {
                id
                isPrimary
                category {
                  id
                  version
                  name
                }
              }
            }
          `,
          data: realItem,
        });

        addLocalRow(cache, 'client-cuid-catalog', {
          pantryId: 'pantry-1',
          itemName: 'Whole Milk',
          itemId: 'catalog-item-1',
          quantity: 1,
        });

        const diff = cache.diff<{
          pantryItem: { item: typeof realItem } | null;
        }>({
          query: GetPantryItemDocument,
          variables: { id: 'client-cuid-catalog' },
          optimistic: true,
          returnPartialData: true,
        });
        expect(diff.complete).toBe(true);

        const readItem = diff.result?.pantryItem?.item;
        expect(readItem?.name).toBe('Whole Milk');
        expect(readItem?.canEdit).toBe(true);
        expect(readItem?.imageUrl).toBe('https://example.test/milk.png');
        expect(readItem?.photos).toHaveLength(1);
        expect(readItem?.shelfLifeDays).toBe(7);
        expect(readItem?.shownNutrition?.facts?.calories).toBe(42);
        expect(readItem?.categories?.[0]?.category?.name).toBe('Dairy');
      });
    });
  });

  describe('shopping list', () => {
    const seedListCache = async () => {
      const cache = makeCache();
      const data = await runAgainstSchema<
        Unmasked<GetShoppingListItemsFilteredQuery>
      >(GetShoppingListItemsFilteredDocument, LIST_VARS);
      // The mocked schema resolves every field, so the list is always present.
      data.shoppingList!.id = 'list-1';
      seedQuery(cache, {
        query: GetShoppingListItemsFilteredDocument,
        variables: LIST_VARS,
        data,
      });
      // Stats the optimistic updater recomputes; not part of this query.
      cache.modify({
        id: cache.identify({ __typename: 'ShoppingList', id: 'list-1' })!,
        fields: {
          totalItems: () => 1,
          completedItems: () => 0,
          remainingItems: () => 1,
          completionRate: () => 0,
        },
      });
      return cache;
    };

    /**
     * The optimistic builder is not the only writer that CREATES a
     * `ShoppingListItem`. The recipe→list mutation creates them from its own
     * selection, and the purchase record's merge policy backfills omitted
     * fields only when a previous value exists — so a field that selection
     * misses is genuinely absent, the list read goes incomplete, and the whole
     * screen blanks rather than showing a missing value.
     *
     * Written through that mutation's OWN fragment, so a field added to the
     * list query has to reach it too.
     */
    it('keeps GetShoppingListItemsFiltered complete after a recipe-created add', async () => {
      const cache = await seedListCache();

      // Written through the fragment `AddItemsToShoppingListFromRecipe` spreads
      // on each added line, so this test tracks that selection: narrow it and
      // the list read goes incomplete here.
      const created = await runAgainstSchema<
        Unmasked<GetShoppingListItemsFilteredQuery>
      >(GetShoppingListItemsFilteredDocument, LIST_VARS);
      const sample = created.shoppingList!.itemsConnection.edges[0]!.node;

      seedFragment(cache, {
        id: 'ShoppingListItem:from-recipe',
        fragment: AddedShoppingListItemFieldsFragmentDoc,
        fragmentName: 'AddedShoppingListItemFields',
        data: {
          ...sample,
          id: 'from-recipe',
          shoppingList: {
            __typename: 'ShoppingList',
            version: 1,
            id: 'list-1',
            totalItems: 1,
            completedItems: 0,
            remainingItems: 1,
            completionRate: 0,
          },
        } as never,
      });
      addNewItemToShoppingListCache(cache, 'list-1', { id: 'from-recipe' });

      const diff = cache.diff({
        query: GetShoppingListItemsFilteredDocument,
        variables: LIST_VARS,
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });

    it('keeps GetShoppingListItemsFiltered complete after a list event read-back lands', async () => {
      // The pantry's sibling writer. A collaborator's change arrives as an
      // envelope plus an id, is read back over HTTP and written to the entity;
      // the list query selects `shoppingList { id }` on every node, so a
      // fragment that omits the parent back-reference blanks the list.
      const cache = await seedListCache();
      const event = await runAgainstSchema<{
        shoppingListItemsByIds: Array<{ id: string }>;
      }>(ShoppingListItemsForEventsDocument, { ids: ['item-from-event'] });
      const [item] = event.shoppingListItemsByIds;
      if (!item) throw new Error('the schema answered no row');
      item.id = 'item-from-event';

      seedFragment(cache, {
        id: 'ShoppingListItem:item-from-event',
        fragment: UseShoppingListSubscriptions_ItemFragmentDoc,
        fragmentName: 'useShoppingListSubscriptions_item',
        data: item,
      });
      addNewItemToShoppingListCache(cache, 'list-1', { id: 'item-from-event' });

      const diff = cache.diff({
        query: GetShoppingListItemsFilteredDocument,
        variables: LIST_VARS,
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });

    it('keeps GetShoppingListItemsFiltered complete after an optimistic add', async () => {
      const cache = await seedListCache();

      addLocalShoppingListItem(
        cache,
        'list-1',
        createLocalShoppingListItem('client-cuid-4', {
          shoppingListId: 'list-1',
          itemName: 'Offline Bread',
          quantity: 1,
          category: 'Bakery',
          itemId: 'catalog-1',
          unitId: 'unit-2',
        }),
        '2026-10-30T10:00:00.000Z',
      );

      const diff = cache.diff({
        query: GetShoppingListItemsFilteredDocument,
        variables: LIST_VARS,
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });

    it('keeps GetShoppingListsLite complete after an optimistic list create', async () => {
      const cache = makeCache();
      const vars = { homeId: 'home-1', first: 20 };
      const data = await runAgainstSchema<Unmasked<GetShoppingListsLiteQuery>>(
        GetShoppingListsLiteDocument,
        vars,
      );
      seedQuery(cache, {
        query: GetShoppingListsLiteDocument,
        variables: vars,
        data,
      });

      writeLocalShoppingList(
        cache,
        'client-list-1',
        { name: 'Offline list', homeId: 'home-1' },
        { id: 'user-1', email: 'user@example.com' },
        '2026-10-30T10:00:00.000Z',
      );

      const diff = cache.diff({
        query: GetShoppingListsLiteDocument,
        variables: vars,
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });

    // The overview fragment and the DETAIL query select different things, so an
    // optimistic row satisfying only the first makes the list appear and then
    // dead-end when opened: Apollo serves no partial data and goes to the
    // network for an id the server does not have yet.
    it('keeps GetShoppingListDetails complete after an optimistic list create', async () => {
      const cache = makeCache();
      writeLocalShoppingList(
        cache,
        'client-list-detail',
        { name: 'Offline list', homeId: 'home-1' },
        { id: 'user-1', email: 'user@example.com' },
        '2026-10-30T10:00:00.000Z',
      );

      const diff = cache.diff({
        query: GetShoppingListDetailsDocument,
        variables: { id: 'client-list-detail' },
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });
  });

  /**
   * A readers fragment is the union of what every query reads on its type, so
   * a row that reads it complete leaves no query reading that row incomplete.
   */
  describe('meal plans, templates and saved recipes', () => {
    const readsComplete = (
      cache: ApolloCache,
      fragment: DocumentNode,
      entity: { __typename: string; id: string },
    ) => cache.readFragment({ id: cache.identify(entity), fragment }) !== null;

    const PLAN = {
      name: 'Offline week',
      planType: MealPlanType.Weekly,
      startDate: '2026-10-05',
      endDate: '2026-10-11',
      homeId: 'home-uncached',
    };
    const PLAN_VARS = {
      id: 'plan-1',
      mealsFirst: MEALS_PAGE_SIZE,
      ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
    };
    const TEMPLATE_VARS = { id: 'tpl-1', itemsFirst: MEALS_PAGE_SIZE };

    /** The ids of a plan's meals as the detail screen reads them, or null. */
    const mealsOnScreen = (cache: ApolloCache, planId: string) =>
      cache
        .readFragment({
          id: cache.identify({ __typename: 'MealPlan', id: planId }),
          fragment: MealPlanMain_MealPlanFragmentDoc,
          fragmentName: 'MealPlanMain_mealPlan',
        })
        ?.mealPlanItemsConnection.edges.map(edge => edge.node.id) ?? null;

    it('a local plan reads complete for every query', () => {
      const cache = makeCache();
      writeLocalMealPlan(cache, 'plan-1', PLAN, 'user-1', NOW);

      expect(
        readsComplete(cache, MealPlanReadersFragmentDoc, {
          __typename: 'MealPlan',
          id: 'plan-1',
        }),
      ).toBe(true);
    });

    // Readers leave a plan's two lists to their edge writers, so a new plan
    // states both empty: its detail query is skipped until the create is
    // acknowledged, and the screen reads the plan by entity meanwhile.
    it('a local plan reads complete for the detail screen, holding no meals and no generated lists', () => {
      const cache = makeCache();
      writeLocalMealPlan(cache, 'plan-1', PLAN, 'user-1', NOW);
      const plan = { __typename: 'MealPlan', id: 'plan-1' };
      const id = cache.identify(plan);

      // Every fragment `GetMealPlan` spreads on the plan.
      const incomplete = Object.entries({
        MealPlanMain_mealPlan: MealPlanMain_MealPlanFragmentDoc,
        MealPlanSettingsSheet_mealPlan:
          MealPlanSettingsSheet_MealPlanFragmentDoc,
        useGenerateShoppingList_mealPlan:
          UseGenerateShoppingList_MealPlanFragmentDoc,
        useDuplicateMealPlan_mealPlan: UseDuplicateMealPlan_MealPlanFragmentDoc,
      })
        .filter(
          ([fragmentName, fragment]) =>
            cache.readFragment({ id, fragment, fragmentName }) === null,
        )
        .map(([fragmentName]) => fragmentName);
      expect(incomplete).toEqual([]);

      expect(mealsOnScreen(cache, 'plan-1')).toEqual([]);
      // Whole, with no page left to read: it can be copied straight away.
      expect(readPlanSource(cache, 'plan-1')?.mealPlanItems).toEqual([]);
      expect(
        cache.readFragment({
          id,
          fragment: MealPlanSettingsSheet_MealPlanFragmentDoc,
          fragmentName: 'MealPlanSettingsSheet_mealPlan',
        })?.generatedShoppingListsConnection.edges,
      ).toEqual([]);
    });

    it('a local meal reads complete, and so does the plan listing it', () => {
      const cache = makeCache();
      writeLocalMealPlan(cache, 'plan-2', PLAN, 'user-1', NOW);
      showLocalMealPlanItem(cache, {
        id: 'meal-1',
        mealPlanId: 'plan-2',
        date: '2026-10-06',
        mealType: MealType.Dinner,
        meal: { customMealName: 'Soup' },
      });

      expect(
        readsComplete(cache, MealPlanItemReadersFragmentDoc, {
          __typename: 'MealPlanItem',
          id: 'meal-1',
        }),
      ).toBe(true);
      expect(
        readsComplete(cache, MealPlanReadersFragmentDoc, {
          __typename: 'MealPlan',
          id: 'plan-2',
        }),
      ).toBe(true);
      // Listed as an edge of the plan's meals, where the screen and a copy
      // of the plan both read it.
      expect(mealsOnScreen(cache, 'plan-2')).toEqual(['meal-1']);
      expect(
        readPlanSource(cache, 'plan-2')?.mealPlanItems.map(meal => [
          meal.id,
          meal.date,
        ]),
      ).toEqual([['meal-1', '2026-10-06']]);
    });

    it('keeps GetMealPlan complete after a local meal is added to a loaded plan', async () => {
      const cache = makeCache();
      const data = await runAgainstSchema<Unmasked<GetMealPlanQuery>>(
        GetMealPlanDocument,
        PLAN_VARS,
      );
      data.mealPlan!.id = 'plan-1';
      seedQuery(cache, {
        query: GetMealPlanDocument,
        variables: PLAN_VARS,
        data,
      });
      const loaded = data.mealPlan!.mealPlanItemsConnection.edges.map(
        edge => edge.node.id,
      );

      showLocalMealPlanItem(cache, {
        id: 'meal-local',
        mealPlanId: 'plan-1',
        date: '2026-10-06',
        mealType: MealType.Dinner,
        meal: { customMealName: 'Soup' },
      });

      const diff = cache.diff<Unmasked<GetMealPlanQuery>>({
        query: GetMealPlanDocument,
        variables: PLAN_VARS,
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
      // Appended as an edge: the meals the server sent stay where they were.
      expect(
        diff.result?.mealPlan?.mealPlanItemsConnection?.edges?.map(
          edge => edge?.node?.id,
        ),
      ).toEqual([...loaded, 'meal-local']);
    });

    it('a local template reads complete with the items it was created with', () => {
      const cache = makeCache();
      writeLocalMealTemplate(
        cache,
        'tpl-1',
        {
          name: 'Weekdays',
          items: [
            {
              id: 'tpl-item-1',
              dayOffset: 0,
              mealType: MealType.Breakfast,
              meal: { customMealName: 'Oats' },
            },
          ],
        },
        'user-1',
        NOW,
      );

      expect(
        readsComplete(cache, MealTemplateReadersFragmentDoc, {
          __typename: 'MealTemplate',
          id: 'tpl-1',
        }),
      ).toBe(true);
      expect(
        readsComplete(cache, MealTemplateItemReadersFragmentDoc, {
          __typename: 'MealTemplateItem',
          id: 'tpl-item-1',
        }),
      ).toBe(true);
      // Its meals are edges of the template, with no page left to read: a
      // template cut from a plan can be copied or laid onto dates at once.
      expect(
        readTemplateSource(cache, 'tpl-1')?.items.map(item => [
          item.id,
          item.dayOffset,
          item.customMealName,
        ]),
      ).toEqual([['tpl-item-1', 0, 'Oats']]);
    });

    it('a local template with no items holds an empty list, not a missing one', () => {
      const cache = makeCache();
      writeLocalMealTemplate(cache, 'tpl-0', { name: 'Blank' }, 'user-1', NOW);

      expect(readTemplateSource(cache, 'tpl-0')?.items).toEqual([]);
    });

    // The preview's query and the editor's, each a reader of the same list.
    const TEMPLATE_READERS: Array<[string, DocumentNode]> = [
      ['GetMealTemplate', GetMealTemplateDocument],
      ['GetMealTemplateForEdit', GetMealTemplateForEditDocument],
    ];
    type TemplateRead = {
      mealTemplate: {
        id: string;
        itemsConnection: { edges: Array<{ node: { id: string } }> };
      } | null;
    };

    it.each(TEMPLATE_READERS)(
      'keeps %s complete after a local item is added to a loaded template',
      async (_name, query) => {
        const cache = makeCache();
        const data = await runAgainstSchema<TemplateRead>(query, TEMPLATE_VARS);
        data.mealTemplate!.id = 'tpl-1';
        seedQuery(cache, { query, variables: TEMPLATE_VARS, data });
        const loaded = data.mealTemplate!.itemsConnection.edges.map(
          edge => edge.node.id,
        );

        addTemplateItemToCache(
          cache,
          'tpl-1',
          localTemplateItem(cache, 'tpl-item-local', {
            dayOffset: 1,
            mealType: MealType.Lunch,
            meal: { customMealName: 'Salad' },
          }),
        );

        const diff = cache.diff<TemplateRead>({
          query,
          variables: TEMPLATE_VARS,
          optimistic: true,
          returnPartialData: true,
        });
        expect(describeMissing(diff.missing)).toBe('none');
        expect(diff.complete).toBe(true);
        expect(
          diff.result?.mealTemplate?.itemsConnection?.edges?.map(
            edge => edge?.node?.id,
          ),
        ).toEqual([...loaded, 'tpl-item-local']);
      },
    );

    it('an added item and a restored one read complete', () => {
      const cache = makeCache();
      writeLocalMealTemplate(
        cache,
        'tpl-2',
        { name: 'Weekend' },
        'user-1',
        NOW,
      );
      addTemplateItemToCache(
        cache,
        'tpl-2',
        localTemplateItem(cache, 'tpl-item-2', {
          dayOffset: 1,
          mealType: MealType.Lunch,
          meal: { customMealName: 'Salad' },
        }),
      );
      // A remove's snapshot may carry only what the editor's query selected.
      addTemplateItemToCache(cache, 'tpl-2', {
        __typename: 'MealTemplateItem',
        id: 'tpl-item-3',
        dayOffset: 2,
      });

      for (const id of ['tpl-item-2', 'tpl-item-3']) {
        expect(
          readsComplete(cache, MealTemplateItemReadersFragmentDoc, {
            __typename: 'MealTemplateItem',
            id,
          }),
        ).toBe(true);
      }
      expect(
        readsComplete(cache, MealTemplateReadersFragmentDoc, {
          __typename: 'MealTemplate',
          id: 'tpl-2',
        }),
      ).toBe(true);
    });

    it('keeps MySavedRecipes complete after a local save', async () => {
      const cache = makeCache();
      const data = await runAgainstSchema<Unmasked<MySavedRecipesQuery>>(
        MySavedRecipesDocument,
        {},
      );
      seedQuery(cache, { query: MySavedRecipesDocument, data });

      writeLocalFavorite(
        cache,
        'saved-1',
        'recipe-uncached',
        { folder: 'Soups' },
        NOW,
      );

      const diff = cache.diff({
        query: MySavedRecipesDocument,
        variables: {},
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });
  });

  describe('recipes', () => {
    const RECIPE_INPUT: CreateRecipeInput = {
      id: 'client-recipe-1',
      name: 'Offline Stew',
      instructions: [{ text: 'Simmer' }],
      ingredients: [{ name: 'Onion', quantity: 1 }],
    };

    it('keeps MyRecipes complete after an optimistic create', async () => {
      const cache = makeCache();
      const data = await runAgainstSchema<Unmasked<MyRecipesQuery>>(
        MyRecipesDocument,
        {},
      );
      seedQuery(cache, { query: MyRecipesDocument, data });

      writeLocalRecipe(
        cache,
        'client-recipe-1',
        RECIPE_INPUT,
        null,
        RECIPE_INPUT.ingredients.map((_, index) => `ingredient-${index}`),
      );

      const diff = cache.diff({
        query: MyRecipesDocument,
        variables: {},
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });

    it('keeps GetRecipe complete after an optimistic create', async () => {
      // GetRecipe spreads useRecipeData_recipe AND useRecipeFormWrites_recipe;
      // the create has to materialize both or the detail screen (and the edit
      // form) are blank offline.
      const cache = makeCache();
      writeLocalRecipe(
        cache,
        'client-recipe-1',
        RECIPE_INPUT,
        null,
        RECIPE_INPUT.ingredients.map((_, index) => `ingredient-${index}`),
      );

      const diff = cache.diff<Unmasked<GetRecipeQuery>>({
        query: GetRecipeDocument,
        variables: {
          id: 'client-recipe-1',
          ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
        },
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
      // A create states every ingredient, so the list is counted and whole:
      // adding all, copying and editing refuse one with pages left to read.
      expect(diff.result?.recipe?.ingredientsConnection).toMatchObject({
        totalCount: 1,
        pageInfo: { hasNextPage: false, endCursor: null },
      });
    });
  });

  describe('home', () => {
    const HOME_INPUT = {
      name: 'Offline Home',
      description: 'Made with no network',
      allowJoinCode: false,
      // The client mints the pantry itself, through the local-first
      // `CreatePantry`, because a server-minted pantry id is one no offline
      // pantry write can name as its parent.
      createDefaultPantry: false,
    };
    const CREATOR = {
      id: 'user-1',
      email: 'user@example.com',
      displayName: 'Tani',
    };

    it('keeps GetHomes complete after an optimistic home create', async () => {
      const cache = makeCache();
      const vars = { first: 20 };
      const data = await runAgainstSchema<Unmasked<GetHomesQuery>>(
        GetHomesDocument,
        vars,
      );
      seedQuery(cache, { query: GetHomesDocument, variables: vars, data });

      writeLocalHome(
        cache,
        'client-home-1',
        { ...HOME_INPUT, id: 'client-home-1' },
        CREATOR,
        NOW,
      );

      const diff = cache.diff({
        query: GetHomesDocument,
        variables: vars,
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });

    // The list node and the DETAIL query select different things, so a home
    // satisfying only the first appears and then dead-ends when opened.
    it('keeps GetHome complete after an optimistic home create', () => {
      const cache = makeCache();
      writeLocalHome(
        cache,
        'client-home-detail',
        { ...HOME_INPUT, id: 'client-home-detail' },
        CREATOR,
        NOW,
      );

      const diff = cache.diff({
        query: GetHomeDocument,
        variables: { homeId: 'client-home-detail' },
        optimistic: true,
        returnPartialData: true,
      });
      expect(describeMissing(diff.missing)).toBe('none');
      expect(diff.complete).toBe(true);
    });

    // Every permission gate reads the cache, so the placeholder has to grant
    // what the server grants an owner or the creator cannot use their own home.
    it('writes the creator an Owner membership with every capability', () => {
      const cache = makeCache();
      writeLocalHome(
        cache,
        'client-home-2',
        { ...HOME_INPUT, id: 'client-home-2' },
        CREATOR,
        NOW,
      );
      const home = cache.readFragment({
        id: 'Home:client-home-2',
        fragment: Home_RowFragmentDoc,
        fragmentName: 'home_row',
      });
      if (!home) throw new Error('the local home did not resolve');

      expect(home.myMembership).toMatchObject({
        role: 'OWNER',
        status: 'ACTIVE',
        canManageHome: true,
        canViewPantry: true,
        canEditPantry: true,
        canAddItems: true,
        canRemoveItems: true,
        canInviteOthers: true,
      });
      // The same row is the home's only member, so the members list shows the
      // creator rather than an empty home.
      expect(home.membersConnection.totalCount).toBe(1);
      const [member] = home.membersConnection.edges;
      expect(
        cache.readFragment({
          id: `Membership:${member?.node.id ?? ''}`,
          fragment: Home_MembershipRowFragmentDoc,
          fragmentName: 'home_membershipRow',
        })?.userId,
      ).toBe('user-1');
    });
  });

  describe('notifications', () => {
    // Notifications are never created locally, so there is no optimistic
    // entity here. The same failure mode still reaches them by a different
    // route: a live event's row is read back by `NotificationForEvent`, and
    // then an edge for it is added to the feed connection. If that read
    // selects less than the feed query reads off a node, the new edge points
    // at an incomplete entity — and one incomplete node makes the WHOLE
    // `GetNotifications` read incomplete, so the list goes blank on arrival
    // rather than gaining a row.
    it("an event's read-back writes every field the feed reads off a node", () => {
      expectWriterCoversReader(
        NotificationForEventDocument,
        'notification',
        GetNotificationsDocument,
        'NotificationForEvent',
        'notificationsConnection',
      );
    });
  });

  /**
   * The cases above each name their writer. This block asks the opposite
   * question — is every writer named? — by deriving the subject list from the
   * tree, so a new one cannot ship without the decision being made.
   */
  describe('every connection-linking writer is accounted for', () => {
    const LINKING_MODULES: Record<string, string> = {
      'src/entities/pantryItem/items.ts':
        'covered: the GetPantry cases above (optimistic, CreatePantryItem, MoveShoppingItemToPantry, CreateReceiptCheckIn, PantryItemsForEvents)',
      'src/features/pantry/hooks/usePantrySubscriptions.ts':
        'covered: the pantry event read-back case, and the fragment comparison below',
      'src/features/notifications/utils/notificationCacheWrites.ts':
        'covered: the notification event read-back case above',
      'src/entities/storageLocation/storageLocations.ts':
        'covered: the GetStorageLocations reader is compared below',
      'src/features/home/hooks/useHomeInvitations.ts':
        'covered: InviteToHome is compared below',
      'src/features/shoppingList/hooks/useInviteCollaborator.ts':
        'covered: AddCollaborator is compared below',
      'src/features/home/hooks/homeCacheUpdaters.ts':
        'covered: the optimistic home create case above, and CreateHome is compared below',
      'src/features/notifications/hooks/useInvitationActions.ts':
        'covered: AcceptHomeInvite is compared below',
      'src/entities/shoppingList/list.ts':
        'covered: the optimistic list create case above, and CreateShoppingList (and its recipe twin) is compared below against all three lite readers',
      'src/features/mealPlan/cache/mealPlan.ts':
        'covered: CreateMealPlan is compared below against GetMealPlans',
      'src/features/mealPlan/cache/mealTemplate.ts':
        'covered: CreateMealTemplate is compared below',
      'src/features/mealPlan/cache/mealPlanItem.ts':
        'covered: the local meal cases above (the plan listing it, GetMealPlan after an add), and CreateMealPlanItem is compared below against the meals GetMealPlan reads',
      'src/features/mealPlan/cache/mealTemplateItem.ts':
        'covered: the local item cases above (GetMealTemplate and GetMealTemplateForEdit after an add), and UpdateMealTemplateItem is compared below against both',
      'src/features/mealPlan/hooks/useMealPlanSubscriptions.ts':
        'covered: both event read-backs (MealPlanForEvent, MealTemplateForEvent) are compared below — it links a bare ref, so completeness rests entirely on the read-back',
      'src/features/recipes/cache/favorites.ts':
        'covered: AddRecipeToFavorites is compared below against MySavedRecipes; the optimistic row spreads SavedRecipeReaders',
      'src/features/recipes/utils/recipeCacheWriters.ts':
        'covered: "keeps MyRecipes complete after an optimistic create"; the row spreads RecipeReaders',
    };

    // Every way the app links an entity into a collection a screen reads: a
    // connection on a parent entity, at the query root, or on `me`.
    // `Query` is the root one — a regex naming a `Root` factory that does not
    // exist matched nothing and passed vacuously.
    const LINKING_FACTORIES = [
      'createAddToQueryConnectionUpdater',
      'createAddToParentConnectionUpdater',
      'createAddToMeConnectionUpdater',
    ];

    const CACHE_UPDATERS_MODULE = 'src/apollo/utils/cacheUpdaters.ts';

    const productionModules = (): string[] => {
      const srcRoot = path.resolve(__dirname, '../../src');
      const walk = (dir: string, out: string[] = []): string[] => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name !== '__tests__') walk(full, out);
          } else if (entry.name.endsWith('.ts')) out.push(full);
        }
        return out;
      };
      return walk(srcRoot)
        .map(file => path.relative(path.resolve(__dirname, '../..'), file))
        .sort();
    };

    const callersOf = (factory: string): string[] =>
      productionModules().filter(
        rel =>
          rel !== CACHE_UPDATERS_MODULE &&
          new RegExp(`\\b${factory}\\b`).test(
            fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf8'),
          ),
      );

    const linkingModules = (): string[] =>
      [...new Set(LINKING_FACTORIES.flatMap(callersOf))].sort();

    // A discovery expression that finds nothing reports "every writer is
    // covered" just as loudly as one that finds them all, so the discovery
    // has to be falsifiable before its result means anything.
    it('can still find the writers it claims to enumerate', () => {
      expect(
        LINKING_FACTORIES.filter(
          factory => !(factory in (cacheUpdaters as Record<string, unknown>)),
        ),
      ).toEqual([]);
      expect(
        LINKING_FACTORIES.filter(factory => callersOf(factory).length === 0),
      ).toEqual([]);
    });

    it('names every module that links an entity into a connection or list', () => {
      const linking = linkingModules();

      expect(linking.filter(rel => !(rel in LINKING_MODULES))).toEqual([]);
      expect(
        Object.keys(LINKING_MODULES).filter(rel => !linking.includes(rel)),
      ).toEqual([]);
    });

    it('each covered writer selects everything its readers read off a node', () => {
      expectWriterCoversReader(
        MoveShoppingItemToPantryDocument,
        'pantryItem',
        GetPantryDocument,
        'PantryItem',
      );
      expectWriterCoversReader(
        PantryItemsForEventsDocument,
        'pantryItemsByIds',
        GetPantryDocument,
        'PantryItem',
      );
      expectWriterCoversReader(
        ShoppingListItemsForEventsDocument,
        'shoppingListItemsByIds',
        GetShoppingListItemsFilteredDocument,
        'ShoppingListItem',
      );
      expectWriterCoversReader(
        CreateStorageLocationDocument,
        'storageLocation',
        GetStorageLocationsDocument,
        'StorageLocation',
      );
      // The pantry's home's list feeds the add/edit storage picker, and a
      // refused delete restores the `GetStorageLocations` node into it.
      expectWriterCoversReader(
        CreateStorageLocationDocument,
        'storageLocation',
        GetPantryDocument,
        'StorageLocation in Home.storageLocationsConnection',
        'storageLocationsConnection',
      );
      expectWriterCoversReader(
        GetStorageLocationsDocument,
        'node',
        GetPantryDocument,
        'restored StorageLocation in Home.storageLocationsConnection',
        'storageLocationsConnection',
      );
      expectWriterCoversReader(
        InviteToHomeDocument,
        'homeInvite',
        GetHomeDocument,
        'HomeInvite',
        'invitesConnection',
      );
      expectWriterCoversReader(
        AddCollaboratorDocument,
        'collaborator',
        GetShoppingListDetailsDocument,
        'ShoppingListCollaborator',
        'collaboratorsConnection',
      );
      expectWriterCoversReader(
        CreateHomeDocument,
        'home',
        GetHomesDocument,
        'Home (createHome)',
        'homesConnection',
      );
      expectWriterCoversReader(
        AcceptHomeInviteDocument,
        'home',
        GetHomesDocument,
        'Home (acceptHomeInvite)',
        'homesConnection',
      );
      expectWriterCoversReader(
        AddRecipeToFavoritesDocument,
        'savedRecipe',
        MySavedRecipesDocument,
        'SavedRecipe (addRecipeToFavorites)',
        'savedRecipesConnection',
      );
      // Every feature's list picker reads `me.shoppingListsConnection` through
      // `GetShoppingListsLite`, so each creator must cover it. The
      // templates-only variant is deliberately not here: `list.ts` skips it,
      // because a created list is never a template.
      expectWriterCoversReader(
        CreateShoppingListDocument,
        'shoppingList',
        GetShoppingListsLiteDocument,
        'ShoppingList (createShoppingList)',
        'shoppingListsConnection',
      );
    });

    // The subscription links a bare `{ __typename, id }` after its read-back
    // has normalized the entity, so what makes the connection readable is the
    // read-back's selection, not the link.
    it('the mealPlan writers cover what the list queries read', () => {
      expectWriterCoversReader(
        CreateMealPlanDocument,
        'mealPlan',
        GetMealPlansDocument,
        'MealPlan (createMealPlan)',
        'mealPlans',
      );
      expectWriterCoversReader(
        MealPlanForEventDocument,
        'mealPlan',
        GetMealPlansDocument,
        'MealPlan (event read-back)',
        'mealPlans',
      );
      expectWriterCoversReader(
        CreateMealTemplateDocument,
        'mealTemplate',
        GetMealTemplatesDocument,
        'MealTemplate (createMealTemplate)',
        'mealTemplates',
      );
      expectWriterCoversReader(
        MealTemplateForEventDocument,
        'mealTemplate',
        GetMealTemplatesDocument,
        'MealTemplate (event read-back)',
        'mealTemplates',
      );
      // A meal is an edge of its plan's one list: what the screen reads off
      // a node, and what a copy of the plan reads off it.
      expectWriterCoversReader(
        CreateMealPlanItemDocument,
        'mealPlanItem',
        GetMealPlanDocument,
        'MealPlanItem (createMealPlanItem)',
        'mealPlanItemsConnection',
      );
      expectWriterCoversReader(
        CreateMealPlanItemDocument,
        'mealPlanItem',
        UseDuplicateMealPlan_MealPlanFragmentDoc,
        'MealPlanItem (createMealPlanItem, read by a plan copy)',
        'mealPlanItemsConnection',
      );
      expectWriterCoversReader(
        UpdateMealTemplateItemDocument,
        'mealTemplateItem',
        GetMealTemplateDocument,
        'MealTemplateItem (updateMealTemplateItem)',
        'itemsConnection',
      );
      expectWriterCoversReader(
        UpdateMealTemplateItemDocument,
        'mealTemplateItem',
        GetMealTemplateForEditDocument,
        'MealTemplateItem (updateMealTemplateItem, read by the editor)',
        'itemsConnection',
      );
    });

    // Two entities are each written by two independent per-feature copies of
    // the same mutation. They are field-identical today; this is what holds
    // them that way when one side is edited.
    it('twin writers of one entity select the same fields', () => {
      expectWritersAgree(
        { document: CreateHomeDocument, field: 'home', label: 'CreateHome' },
        {
          document: AcceptHomeInviteDocument,
          field: 'home',
          label: 'AcceptHomeInvite',
        },
      );
    });
  });
});
