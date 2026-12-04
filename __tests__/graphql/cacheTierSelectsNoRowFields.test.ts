import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import {
  buildSchema,
  getNamedType,
  Kind,
  parse,
  TypeInfo,
  visit,
  visitWithTypeInfo,
  type DocumentNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import {
  LOCAL_WRITES,
  ROW_MUTATORS,
} from '#apollo/pendingWrites/localWriteRegistry';
import { operationNameOf } from '#apollo/utils/documentOperation';

/**
 * A row the replica holds has one copy. A document whose answer lands in
 * Apollo's cache selects only a replica type's key (`id`, `version`) and what
 * the server computes beside it, never a field the replica's table holds: a
 * second copy goes stale beside the row and is read by mistake.
 *
 * Row-tier documents are exempt: the feed's (the tables are made from them),
 * the replica's writes (sent `no-cache`, landing through their mutators) and
 * the conflict reads (sent raw, landing through `landRead`). So is what an
 * invite names: the invitee does not reach that home or list, so no row of it
 * is held.
 */
const { operationGlobs } = require('../../scripts/lib/sourceRoots.js') as {
  operationGlobs: () => string[];
};

const KEYS = new Set(['id', '__typename', 'version']);

const INVITED_SCOPES = new Set([
  'homeInviteByToken',
  'shoppingListInviteByToken',
  'pendingHomeInvitesConnection',
  'pendingCollaborationInvitesConnection',
]);

const SCHEMA = buildSchema(
  readFileSync('src/graphql/generated/schema.graphql', 'utf8'),
);

/** Each replica type's columns, by the field each holds. */
const ROW_FIELDS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  REPLICA_SCOPES.flatMap(({ tables }) => tables).map(table => [
    table.typename,
    new Set(table.columns.map(column => column.name)),
  ]),
);

const feedOperations = (): string[] => {
  const scopes = JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import { REPLICA_SCOPES } from './scripts/lib/replicaScopes.mjs'; process.stdout.write(JSON.stringify(REPLICA_SCOPES));",
      ],
      { encoding: 'utf8' },
    ),
  ) as { operations: string[] }[];
  return scopes.flatMap(scope => scope.operations);
};

const ROW_TIER = new Set([
  ...feedOperations(),
  ...Object.keys(ROW_MUTATORS),
  ...Object.values(LOCAL_WRITES).flatMap(({ conflict }) =>
    conflict ? [operationNameOf(conflict.query)] : [],
  ),
]);

const FILES = operationGlobs()
  .flatMap(pattern => globSync(pattern))
  .map(file => relative(process.cwd(), file))
  .filter(file => !file.includes('/generated/'));

type Located<T> = T & { file: string };

const DEFINITIONS = FILES.flatMap(file =>
  parse(readFileSync(file, 'utf8')).definitions.map(definition => ({
    ...definition,
    file,
  })),
);

const FRAGMENTS = new Map(
  DEFINITIONS.filter(
    (d): d is Located<FragmentDefinitionNode> =>
      d.kind === Kind.FRAGMENT_DEFINITION,
  ).map(d => [d.name.value, d]),
);

const OPERATIONS = DEFINITIONS.filter(
  (d): d is Located<OperationDefinitionNode> =>
    d.kind === Kind.OPERATION_DEFINITION,
);

/** The operation with every fragment it reaches past invites, as one document. */
function withFragments(operation: OperationDefinitionNode): DocumentNode {
  const reached = new Map<string, FragmentDefinitionNode>();
  const pending: (OperationDefinitionNode | FragmentDefinitionNode)[] = [
    operation,
  ];
  while (pending.length > 0) {
    visit(pending.pop()!, {
      Field(node) {
        return INVITED_SCOPES.has(node.name.value) ? false : undefined;
      },
      FragmentSpread(spread) {
        const name = spread.name.value;
        const fragment = FRAGMENTS.get(name);
        if (!fragment || reached.has(name)) return;
        reached.set(name, fragment);
        pending.push(fragment);
      },
    });
  }
  return {
    kind: Kind.DOCUMENT,
    definitions: [operation, ...reached.values()],
  };
}

/** The fields a selection set names, spreads and inline fragments included. */
function fieldsOf(selectionSet: SelectionSetNode, into = new Set<string>()) {
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      into.add(selection.name.value);
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      fieldsOf(selection.selectionSet, into);
    } else {
      const fragment = FRAGMENTS.get(selection.name.value);
      if (fragment) fieldsOf(fragment.selectionSet, into);
    }
  }
  return into;
}

/** `Operation (file): Type.field, …` for each row field a document selects. */
function rowFieldsSelected(
  operation: Located<OperationDefinitionNode>,
): string | null {
  const found = new Set<string>();
  const typeInfo = new TypeInfo(SCHEMA);
  visit(
    withFragments(operation),
    visitWithTypeInfo(typeInfo, {
      Field(node) {
        return INVITED_SCOPES.has(node.name.value) ? false : undefined;
      },
      SelectionSet(node) {
        const type = getNamedType(typeInfo.getType());
        const columns = type && ROW_FIELDS.get(type.name);
        if (!type || !columns) return;
        for (const field of fieldsOf(node)) {
          if (!KEYS.has(field) && columns.has(field)) {
            found.add(`${type.name}.${field}`);
          }
        }
      },
    }),
  );
  return found.size > 0
    ? `${operation.name?.value} (${operation.file}): ${[...found].join(', ')}`
    : null;
}

describe('a document answered into the cache', () => {
  it('selects no field the replica holds', () => {
    const offending = OPERATIONS.filter(
      operation => !ROW_TIER.has(operation.name?.value ?? ''),
    ).flatMap(operation => rowFieldsSelected(operation) ?? []);

    expect(offending).toEqual([]);
  });

  it('reads the row-tier documents and the replica types it checks', () => {
    expect(ROW_FIELDS.get('ShoppingListItem')?.has('itemName')).toBe(true);
    expect(ROW_TIER.has('ListFeedSnapshot')).toBe(true);
    expect(ROW_TIER.has('PantryItemForConflict')).toBe(true);
    expect(OPERATIONS.length).toBeGreaterThan(100);
  });

  it('reads past what an invite names, and no further', () => {
    const probe = parse(
      'query ProbeInvite($token: String!) { homeInviteByToken(token: $token) { id home { id name } } pantryItem(id: $token) { id itemName } }',
    ).definitions[0] as OperationDefinitionNode;

    expect(rowFieldsSelected({ ...probe, file: 'probe.graphql' })).toBe(
      'ProbeInvite (probe.graphql): PantryItem.itemName',
    );
  });

  it('fails a probe that selects a row field', () => {
    const probe = parse(
      'query ProbeRowField($id: ID!) { pantryItem(id: $id) { id itemName } }',
    ).definitions[0] as OperationDefinitionNode;

    expect(rowFieldsSelected({ ...probe, file: 'probe.graphql' })).toBe(
      'ProbeRowField (probe.graphql): PantryItem.itemName',
    );
  });
});
