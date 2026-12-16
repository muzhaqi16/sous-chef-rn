// Kept rule test (data loss): docs/rules/README.md § Kept rule tests.
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import {
  buildSchema,
  getNamedType,
  isObjectType,
  isInterfaceType,
  Kind,
  parse,
  type FragmentDefinitionNode,
  type GraphQLNamedType,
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
 * second copy goes stale beside the row and is read by mistake. A type held
 * only where the person reaches it is checked at and under its `reach.roots`
 * (`scripts/lib/replicaScopes.mjs`); elsewhere it is an online read, which a
 * reader resolves row first. A `derived` field is checked everywhere.
 *
 * Row-tier documents are exempt: the feed's (the tables are made from them),
 * the replica's writes (sent `no-cache`, landing through their mutators) and
 * what is sent raw (`rawQuery`: the conflict reads, the account's re-read),
 * landing on the rows. So is what an invite names: the invitee does not reach
 * that home or list, so no row of it is held.
 *
 */
const { operationGlobs } = require('../../scripts/lib/sourceRoots.js') as {
  operationGlobs: () => string[];
};

const KEYS = new Set(['id', '__typename', 'version']);

const INVITED_SCOPES = new Set([
  'homeInviteByToken',
  'shoppingListInviteByToken',
  'pendingHomeInvitesConnection',
  'pendingShoppingListInvitesConnection',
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

interface DeclaredTable {
  typename: string;
  reach?: { roots: string[] };
  derived?: string[];
}

const DECLARED = JSON.parse(
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import { REPLICA_SCOPES } from './scripts/lib/replicaScopes.mjs'; process.stdout.write(JSON.stringify(REPLICA_SCOPES));",
    ],
    { encoding: 'utf8' },
  ),
) as { operations: string[]; tables: DeclaredTable[] }[];

const feedOperations = (): string[] =>
  DECLARED.flatMap(scope => scope.operations);

const TABLES = DECLARED.flatMap(scope => scope.tables);

/** The types held only where reached. */
const PARTLY_HELD = new Set(
  TABLES.flatMap(({ typename, reach }) => (reach ? [typename] : [])),
);

/** `Parent.field` coordinates whose every answer is held. */
const ROOTS = new Set(TABLES.flatMap(({ reach }) => reach?.roots ?? []));

/** Each type's per-viewer fields, answered by rows. */
const DERIVED: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  TABLES.map(({ typename, derived = [] }) => [typename, new Set(derived)]),
);

/** Documents a production file sends raw by name: never answered into the cache. */
const rawSends = (): string[] =>
  globSync('src/**/*.{ts,tsx}')
    .filter(file => !/__tests__|\.test\.|\.generated\./.test(file))
    .flatMap(file => [
      ...readFileSync(file, 'utf8').matchAll(
        /\brawQuery\(\s*\w+,\s*([A-Z]\w*)Document\b/g,
      ),
    ])
    .map(([, name = '']) => name);

const ROW_TIER = new Set([
  ...feedOperations(),
  ...rawSends(),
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

const OPERATION_TYPES = new Set(
  [
    SCHEMA.getQueryType(),
    SCHEMA.getMutationType(),
    SCHEMA.getSubscriptionType(),
  ].flatMap(type => (type ? [type.name] : [])),
);

/**
 * Whether what `parent.field` answers is held: a root's answer is, where its
 * parent is; a table's other fields and an operation's are not; a connection,
 * edge or payload passes on its parent's.
 */
function reaches(parent: string, field: string, reached: boolean): boolean {
  if (ROOTS.has(`${parent}.${field}`)) {
    return PARTLY_HELD.has(parent) ? reached : true;
  }
  if (ROW_FIELDS.has(parent) || OPERATION_TYPES.has(parent)) return false;
  return reached;
}

/** Adds `Type.field` for each held field `selectionSet` names, fragments inlined. */
function walk(
  selectionSet: SelectionSetNode,
  type: GraphQLNamedType | undefined,
  reached: boolean,
  found: Set<string>,
  spread: ReadonlySet<string> = new Set(),
): void {
  if (!type) return;
  const columns = ROW_FIELDS.get(type.name);
  const checked = columns && (!PARTLY_HELD.has(type.name) || reached);
  const derived = DERIVED.get(type.name);
  const fields =
    isObjectType(type) || isInterfaceType(type) ? type.getFields() : {};
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      const name = selection.name.value;
      if (INVITED_SCOPES.has(name)) continue;
      if (
        (checked && !KEYS.has(name) && columns.has(name)) ||
        derived?.has(name)
      ) {
        found.add(`${type.name}.${name}`);
      }
      const field = fields[name];
      if (selection.selectionSet && field) {
        walk(
          selection.selectionSet,
          getNamedType(field.type),
          reaches(type.name, name, reached),
          found,
          spread,
        );
      }
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      const condition = selection.typeCondition?.name.value;
      walk(
        selection.selectionSet,
        condition ? SCHEMA.getType(condition) ?? undefined : type,
        reached,
        found,
        spread,
      );
    } else {
      const name = selection.name.value;
      const fragment = FRAGMENTS.get(name);
      if (!fragment || spread.has(name)) continue;
      walk(
        fragment.selectionSet,
        SCHEMA.getType(fragment.typeCondition.name.value) ?? undefined,
        reached,
        found,
        new Set([...spread, name]),
      );
    }
  }
}

/** `Operation (file): Type.field, …` for each row field a document selects. */
function rowFieldsSelected(
  operation: Located<OperationDefinitionNode>,
): string | null {
  const found = new Set<string>();
  walk(
    operation.selectionSet,
    SCHEMA.getRootType(operation.operation) ?? undefined,
    false,
    found,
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
    expect(ROW_TIER.has('AccountRow')).toBe(true);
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

  it("checks the viewer's row where a document reads it as `me`, and no other `User`", () => {
    const probe = parse(
      'query ProbeViewer($id: ID!) { me { id isEmailVerified } recipe(id: $id) { id createdBy { id displayName } } }',
    ).definitions[0] as OperationDefinitionNode;

    expect(rowFieldsSelected({ ...probe, file: 'probe.graphql' })).toBe(
      'ProbeViewer (probe.graphql): User.isEmailVerified',
    );
  });

  it('checks a partly held type at and under its roots, and nowhere else', () => {
    const probe = parse(
      'query ProbeReach($text: String!) { me { id recipesConnection { edges { node { id name ingredientsConnection { edges { node { id name } } } } } } } searchRecipesConnection(query: $text) { edges { node { ... on Recipe { id name ingredientsConnection { edges { node { id name } } } } } } } }',
    ).definitions[0] as OperationDefinitionNode;

    expect(rowFieldsSelected({ ...probe, file: 'probe.graphql' })).toBe(
      'ProbeReach (probe.graphql): Recipe.name, RecipeIngredient.name',
    );
  });

  it('checks a per-viewer field the rows answer, wherever it is read', () => {
    const probe = parse(
      'query ProbeDerived($id: ID!) { recipe(id: $id) { id isSaved } }',
    ).definitions[0] as OperationDefinitionNode;

    expect(rowFieldsSelected({ ...probe, file: 'probe.graphql' })).toBe(
      'ProbeDerived (probe.graphql): Recipe.isSaved',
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
