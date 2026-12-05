/**
 * Local-first invariant: after an optimistic add, the query that renders the
 * new row must still read COMPLETE from the cache. With no `returnPartialData`,
 * ONE missing field makes `useQuery` hand back no data and go to the network;
 * offline there is no network, so the row stays invisible for the whole
 * session, with no error anywhere.
 *
 * Each writer that links an entity into a connection is named here, and its
 * answer, which a queued create's replay lands too, possibly while offline,
 * selects everything the list's reader reads off a node.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Kind, type DocumentNode } from 'graphql';
import type { SelectionSetNode, FragmentDefinitionNode } from 'graphql';
import * as cacheUpdaters from '#apollo/utils/cacheUpdaters';
import { InviteToHomeDocument } from '#operations/home/home.generated';
import { HomeInviteSurfaceDocument } from '#features/home/components/useHomeInviteSurface.generated';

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
  /**
   * The cases above each name their writer. This block asks the opposite
   * question — is every writer named? — by deriving the subject list from the
   * tree, so a new one cannot ship without the decision being made.
   */
  describe('every connection-linking writer is accounted for', () => {
    const LINKING_MODULES: Record<string, string> = {
      'src/features/home/hooks/useHomeInvitations.ts':
        'covered: InviteToHome is compared below',
    };

    // Every way the app links an entity into a collection a screen reads: a
    // connection on a parent entity.
    const LINKING_FACTORIES = ['createAddToParentConnectionUpdater'];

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
    });
  });
});
