/**
 * Local-first invariant: after an optimistic add, the query that renders the
 * new row must still read COMPLETE from the cache. With no `returnPartialData`,
 * ONE missing field makes `useQuery` hand back no data and go to the network;
 * offline there is no network, so the row stays invisible for the whole
 * session, with no error anywhere.
 *
 * Two writers are covered, because both produce the entity a list reads: the
 * optimistic entity written before the mutation fires, and the mutation's own
 * answer, which a queued create's replay lands too, possibly while offline.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { graphql, print, Kind, type DocumentNode } from 'graphql';
import type { SelectionSetNode, FragmentDefinitionNode } from 'graphql';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { addMocksToSchema } from '@graphql-tools/mock';
import type { ApolloCache } from '@apollo/client';
import type { Unmasked } from '@apollo/client/masking';
import {
  MealPlanType,
  MealType,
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
  InviteToHomeDocument,
  GetHomesDocument,
  CreateHomeDocument,
  AcceptHomeInviteDocument,
} from '#operations/home/home.generated';
import { GetHomeDocument } from '#features/home/screens/useHomeDetailManagement.generated';
import {
  CreateStorageLocationDocument,
  GetStorageLocationsDocument,
} from '#features/catalog/graphql/storageLocation.generated';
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
import { seedQuery } from '#/test-utils/apolloMockProvider';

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

/** Renders `diff.missing` as a readable assertion message. */
const describeMissing = (missing: unknown): string =>
  missing ? JSON.stringify(missing, null, 2) : 'none';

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

  /**
   * The cases above each name their writer. This block asks the opposite
   * question — is every writer named? — by deriving the subject list from the
   * tree, so a new one cannot ship without the decision being made.
   */
  describe('every connection-linking writer is accounted for', () => {
    const LINKING_MODULES: Record<string, string> = {
      'src/entities/storageLocation/storageLocations.ts':
        'covered: the GetStorageLocations reader is compared below',
      'src/features/home/hooks/useHomeInvitations.ts':
        'covered: InviteToHome is compared below',
      'src/features/home/hooks/homeCacheUpdaters.ts':
        'covered: CreateHome is compared below',
      'src/features/notifications/hooks/useInvitationActions.ts':
        'covered: AcceptHomeInvite is compared below',
      'src/features/mealPlan/cache/mealPlan.ts':
        'covered: CreateMealPlan is compared below against GetMealPlans',
      'src/features/mealPlan/cache/mealTemplate.ts':
        'covered: CreateMealTemplate is compared below',
      'src/features/mealPlan/cache/mealPlanItem.ts':
        'covered: the local meal cases above (the plan listing it, GetMealPlan after an add), and CreateMealPlanItem is compared below against the meals GetMealPlan reads',
      'src/features/mealPlan/cache/mealTemplateItem.ts':
        'covered: the local item cases above (GetMealTemplate and GetMealTemplateForEdit after an add), and UpdateMealTemplateItem is compared below against both',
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
        CreateStorageLocationDocument,
        'storageLocation',
        GetStorageLocationsDocument,
        'StorageLocation',
      );
      expectWriterCoversReader(
        InviteToHomeDocument,
        'homeInvite',
        GetHomeDocument,
        'HomeInvite',
        'invitesConnection',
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
        CreateMealTemplateDocument,
        'mealTemplate',
        GetMealTemplatesDocument,
        'MealTemplate (createMealTemplate)',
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
