/**
 * A row write's answer lands on the device's rows (`RowWrites.confirm`). A row
 * it states that the device holds no server copy of, as a create's, is put as
 * the answer states it: a column the answer leaves out is empty on the server's
 * copy, and every read of it misses once the write settles, offline included.
 *
 * So each row write's answer states a row whole, every column of its table and
 * each lifted column's path, or names it by its key alone. A partly held type
 * is held whole at its `reach.roots` (`scripts/lib/replicaScopes.mjs`), and
 * elsewhere lands only over the row held, so it may be stated in part. A
 * replica type under a row's column is a copy inside it, not a row (`rowsIn`).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  buildSchema,
  getNamedType,
  isAbstractType,
  isObjectType,
  Kind,
  parse,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  type GraphQLObjectType,
  type SelectionSetNode,
} from 'graphql';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { MUTATION_DOCUMENTS } from '#graphql/generated/mutationDocuments.generated';
import type { RowTable } from '#replica/rowTables';

const SCHEMA = buildSchema(
  readFileSync('src/graphql/generated/schema.graphql', 'utf8'),
);

const KEYS = new Set(['__typename', 'id', 'version']);

const TABLES: ReadonlyMap<string, RowTable<unknown, unknown>> = new Map(
  REPLICA_SCOPES.flatMap(({ tables }) => tables).map(table => [
    table.typename,
    table,
  ]),
);

/** `Parent.field` coordinates whose every answer is held. */
const ROOTS = new Set(
  (
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "import { REPLICA_SCOPES } from './scripts/lib/replicaScopes.mjs'; process.stdout.write(JSON.stringify(REPLICA_SCOPES));",
        ],
        { encoding: 'utf8' },
      ),
    ) as { tables: { reach?: { roots: string[] } }[] }[]
  ).flatMap(({ tables }) => tables.flatMap(({ reach }) => reach?.roots ?? [])),
);

const OPERATION_TYPES = new Set(
  [
    SCHEMA.getQueryType(),
    SCHEMA.getMutationType(),
    SCHEMA.getSubscriptionType(),
  ].flatMap(type => (type ? [type.name] : [])),
);

/**
 * Whether what `parent.field` answers is held whole, as
 * `cacheTierSelectsNoRowFields` reads it: a root's answer is, where its parent
 * is; a table's other fields and an operation's are not; a payload, connection
 * or edge passes on its parent's.
 */
function reaches(parent: string, field: string, reached: boolean): boolean {
  if (ROOTS.has(`${parent}.${field}`)) {
    return TABLES.get(parent)?.partial ? reached : true;
  }
  if (TABLES.has(parent) || OPERATION_TYPES.has(parent)) return false;
  return reached;
}

type Fragments = ReadonlyMap<string, FragmentDefinitionNode>;

const fragmentsOf = (document: DocumentNode): Fragments =>
  new Map(
    document.definitions
      .filter(
        (definition): definition is FragmentDefinitionNode =>
          definition.kind === Kind.FRAGMENT_DEFINITION,
      )
      .map(definition => [definition.name.value, definition]),
  );

/** Whether a selection under `condition` applies to an object of `typeName`. */
function appliesTo(condition: string | undefined, typeName: string): boolean {
  if (!condition || condition === typeName) return true;
  const type = SCHEMA.getType(condition);
  return (
    !!type &&
    isAbstractType(type) &&
    SCHEMA.getPossibleTypes(type).some(member => member.name === typeName)
  );
}

/** The fields selected on an object of `type`, by response key, fragments inlined. */
function fieldsOn(
  selectionSets: readonly SelectionSetNode[],
  type: GraphQLObjectType,
  fragments: Fragments,
): Map<string, FieldNode[]> {
  const found = new Map<string, FieldNode[]>();
  const visit = (selectionSet: SelectionSetNode, spread: Set<string>) => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FIELD) {
        const key = selection.alias?.value ?? selection.name.value;
        found.set(key, [...(found.get(key) ?? []), selection]);
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        if (appliesTo(selection.typeCondition?.name.value, type.name)) {
          visit(selection.selectionSet, spread);
        }
      } else {
        const name = selection.name.value;
        const fragment = fragments.get(name);
        if (!fragment) throw new Error(`unresolved spread ${name}`);
        if (spread.has(name)) continue;
        if (appliesTo(fragment.typeCondition.name.value, type.name)) {
          visit(fragment.selectionSet, new Set([...spread, name]));
        }
      }
    }
  };
  for (const selectionSet of selectionSets) visit(selectionSet, new Set());
  return found;
}

const objectTypesOf = (
  fields: readonly FieldNode[],
  parent: GraphQLObjectType,
) => {
  const [first] = fields;
  const field = first && parent.getFields()[first.name.value];
  if (!field) return [];
  const named = getNamedType(field.type);
  if (isObjectType(named)) return [named];
  return isAbstractType(named) ? SCHEMA.getPossibleTypes(named) : [];
};

const subSelections = (fields: readonly FieldNode[]) =>
  fields.flatMap(field => (field.selectionSet ? [field.selectionSet] : []));

/** Whether the fields select the leaf at `path` on every object they may answer. */
function selectsPath(
  fields: readonly FieldNode[],
  parent: GraphQLObjectType,
  path: readonly string[],
  fragments: Fragments,
): boolean {
  const [key, ...rest] = path;
  if (key === undefined) return true;
  const types = objectTypesOf(fields, parent);
  return types.every(type => {
    const next = fieldsOn(subSelections(fields), type, fragments).get(key);
    return !!next && selectsPath(next, type, rest, fragments);
  });
}

interface Statement {
  at: string;
  typename: string;
  missing: string[];
}

/** Every row the answer to `document` states, with what it leaves out. */
function rowsStated(document: DocumentNode): Statement[] {
  const fragments = fragmentsOf(document);
  const found: Statement[] = [];
  const visit = (
    selectionSets: readonly SelectionSetNode[],
    type: GraphQLObjectType,
    at: string,
    inCopy: boolean,
    reached: boolean,
  ) => {
    const fields = fieldsOn(selectionSets, type, fragments);
    const table = TABLES.get(type.name);
    const columns = new Set(table?.columns.map(column => column.name));
    if (
      table &&
      !inCopy &&
      (!table.partial || reached) &&
      [...fields.keys()].some(key => !KEYS.has(key))
    ) {
      found.push({
        at,
        typename: type.name,
        missing: [
          ...[...columns].filter(column => !fields.has(column)),
          ...table.lifted
            .filter(({ path }) => {
              const [head, ...rest] = path;
              const selected = head === undefined ? [] : fields.get(head);
              return !selected || !selectsPath(selected, type, rest, fragments);
            })
            .map(({ path }) => path.join('.')),
        ].sort(),
      });
    }
    for (const [key, selected] of fields) {
      const [first] = selected;
      const name = first?.name.value ?? key;
      for (const member of objectTypesOf(selected, type)) {
        visit(
          subSelections(selected),
          member,
          `${at}.${key}`,
          inCopy || columns.has(key),
          reaches(type.name, name, reached),
        );
      }
    }
  };
  for (const definition of document.definitions) {
    if (definition.kind !== Kind.OPERATION_DEFINITION) continue;
    const root = SCHEMA.getRootType(definition.operation);
    if (root) {
      visit(
        [definition.selectionSet],
        root,
        definition.name?.value ?? '',
        false,
        false,
      );
    }
  }
  return found;
}

const short = (statements: readonly Statement[]) =>
  statements
    .filter(({ missing }) => missing.length > 0)
    .map(
      ({ at, typename, missing }) =>
        `${at} (${typename}): ${missing.join(', ')}`,
    );

const ROW_WRITE_DOCUMENTS = Object.keys(ROW_MUTATORS)
  .sort()
  .map(operation => {
    const document = MUTATION_DOCUMENTS[operation];
    if (!document) throw new Error(`no mutation document for ${operation}`);
    return document();
  });

const HOME = TABLES.get('Home');

/** An answer to `updateHome` stating `selection` on its home. */
const homeAnswer = (selection: string) =>
  parse(
    `mutation ProbeHome($input: UpdateHomeInput!) { updateHome(input: $input) { __typename ... on UpdateHomePayload { home { ${selection} } } } }`,
  );

/** Every column of `Home`, each nested one by its typename alone. */
const wholeHome = () =>
  (HOME?.columns ?? [])
    .map(({ name, kind }) =>
      kind === 'json' ? `${name} { __typename }` : name,
    )
    .join(' ');

describe("a row write's answer", () => {
  it('states each row it lands whole, or names it by its key', () => {
    expect(
      ROW_WRITE_DOCUMENTS.flatMap(document => short(rowsStated(document))),
    ).toEqual([]);
  });

  it('finds the row writes and the rows their answers state', () => {
    expect(ROW_WRITE_DOCUMENTS.length).toBeGreaterThan(40);
    expect(ROW_WRITE_DOCUMENTS.flatMap(rowsStated).length).toBeGreaterThan(40);
  });

  it('fails an answer that leaves a column out', () => {
    expect(HOME?.columns.length).toBeGreaterThan(3);

    expect(short(rowsStated(homeAnswer('id version name')))).toEqual([
      expect.stringMatching(/^ProbeHome\.updateHome\.home \(Home\): /),
    ]);
  });

  it('passes an answer stating every column, and one naming the row by its key', () => {
    expect(short(rowsStated(homeAnswer(wholeHome())))).toEqual([]);
    expect(short(rowsStated(homeAnswer('id version')))).toEqual([]);
  });

  it('holds a partly held type whole at its roots, and in part elsewhere', () => {
    const atRoot = parse(
      'mutation ProbeRoot($input: CreateRecipeInput!) { createRecipe(input: $input) { ... on CreateRecipePayload { recipe { id name } } } }',
    );
    const elsewhere = parse(
      'mutation ProbeTotals($input: CreateRecipeReviewInput!) { createRecipeReview(input: $input) { ... on CreateRecipeReviewPayload { recipe { id averageRating } } } }',
    );

    expect(short(rowsStated(atRoot))).toEqual([
      expect.stringMatching(/^ProbeRoot\.createRecipe\.recipe \(Recipe\): /),
    ]);
    expect(short(rowsStated(elsewhere))).toEqual([]);
  });

  it('reads a replica type under a row column as a copy, not a row', () => {
    const probe = parse(
      'mutation ProbeCopy($input: UpdateShoppingListItemInput!) { updateShoppingListItem(input: $input) { ... on UpdateShoppingListItemPayload { shoppingListItem { id shoppingList { id name } addedBy { id displayName } } } } }',
    );

    expect(rowsStated(probe).map(({ typename }) => typename)).toEqual([
      'ShoppingListItem',
    ]);
  });
});
