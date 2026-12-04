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
import type { Unmasked } from '@apollo/client/masking';
import type { CreateRecipeInput } from '#graphql/generated/schemaTypes';
import { writeLocalFavorite } from '#features/recipes/cache/favorites';
import { makeCache } from '#apollo/cache';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import * as cacheUpdaters from '#apollo/utils/cacheUpdaters';
import { InviteToHomeDocument } from '#operations/home/home.generated';
import { HomeInviteSurfaceDocument } from '#features/home/components/useHomeInviteSurface.generated';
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

describe('optimistic entity completeness', () => {
  describe('saved recipes', () => {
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
      'src/features/home/hooks/useHomeInvitations.ts':
        'covered: InviteToHome is compared below',
      'src/features/recipes/cache/favorites.ts':
        'covered: AddRecipeToFavorites is compared below against MySavedRecipes; the optimistic row spreads SavedRecipeReaders',
      'src/features/recipes/utils/recipeCacheWriters.ts':
        'covered: "keeps MyRecipes complete after an optimistic create"; the row spreads RecipeReaders',
    };

    // Every way the app links an entity into a collection a screen reads: a
    // connection on a parent entity, or on `me`.
    const LINKING_FACTORIES = [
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
        InviteToHomeDocument,
        'homeInvite',
        HomeInviteSurfaceDocument,
        'HomeInvite',
        'invitesConnection',
      );
      expectWriterCoversReader(
        AddRecipeToFavoritesDocument,
        'savedRecipe',
        MySavedRecipesDocument,
        'SavedRecipe (addRecipeToFavorites)',
        'savedRecipesConnection',
      );
    });
  });
});
