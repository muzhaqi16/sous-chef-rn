import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import {
  buildSchema,
  getNamedType,
  isInterfaceType,
  isObjectType,
  Kind,
  parse,
  type DefinitionNode,
  type GraphQLNamedType,
  type SelectionSetNode,
} from 'graphql';
import * as ts from 'typescript';
import {
  LOCAL_WRITES,
  ROW_MUTATORS,
} from '#apollo/pendingWrites/localWriteRegistry';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  RECIPE_INGREDIENT_TABLE,
  RECIPE_REVIEW_TABLE,
  RECIPE_TABLE,
} from '#entities/recipe/recipeRows.generated';
import {
  nodesOf,
  parseSource,
  productionSources,
} from '#/test-utils/sourceAst';

/**
 * A recipe, its lines and its reviews are held only where the person reaches
 * them (D10): elsewhere they are online reads, and the held row wins by id. So
 * a production module that reads a `Recipe`, `RecipeIngredient` or
 * `RecipeReview` field off an answer Apollo caches goes through the resolver
 * in `src/entities/recipe/heldRecipes.ts`, or lives in `src/entities/recipe/`.
 *
 * Read statically: reading an answer takes its generated document or fragment
 * as a value. A module that uses one whose own selection (masking hides a
 * named spread's) states such a field, other than as the fragment a
 * `writeFragment` writes, imports a resolver beside it. The row tier's
 * documents are exempt: they are sent `no-cache` and land as rows.
 */
const { operationGlobs } = require('../../scripts/lib/sourceRoots.js') as {
  operationGlobs: () => string[];
};

const RESOLVER_MODULE = '#entities/recipe/heldRecipes';
const RESOLVERS = new Set(['rowFirst', 'rowFirstNow', 'useRowFirstRecipes']);
const RESOLVER_HOME = 'src/entities/recipe/';

const KEYS = new Set(['id', '__typename', 'version']);

/** Each held recipe type's fields, by the columns its rows hold. */
const HELD_FIELDS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  [RECIPE_TABLE, RECIPE_INGREDIENT_TABLE, RECIPE_REVIEW_TABLE].map(table => [
    table.typename,
    new Set(
      table.columns.map(column => column.name).filter(name => !KEYS.has(name)),
    ),
  ]),
);

const SCHEMA = buildSchema(
  readFileSync('src/graphql/generated/schema.graphql', 'utf8'),
);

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
) as { operations: string[] }[];

/** Documents a production file sends raw by name: never answered into the cache. */
const rawSends = (): string[] =>
  productionSources().flatMap(file =>
    [
      ...readFileSync(file, 'utf8').matchAll(
        /\brawQuery\(\s*\w+,\s*([A-Z]\w*)Document\b/g,
      ),
    ].map(([, name = '']) => name),
  );

const ROW_TIER = new Set([
  ...DECLARED.flatMap(scope => scope.operations),
  ...rawSends(),
  ...Object.keys(ROW_MUTATORS),
  ...Object.values(LOCAL_WRITES).flatMap(({ conflict }) =>
    conflict ? [operationNameOf(conflict.query)] : [],
  ),
]);

/** Whether a selection on `type` states a held recipe field, spreads aside. */
function statesHeldField(
  selectionSet: SelectionSetNode,
  type: GraphQLNamedType | null | undefined,
): boolean {
  if (!type) return false;
  const held = HELD_FIELDS.get(type.name);
  const fields =
    isObjectType(type) || isInterfaceType(type) ? type.getFields() : {};
  return selectionSet.selections.some(selection => {
    if (selection.kind === Kind.FIELD) {
      const name = selection.name.value;
      if (held?.has(name)) return true;
      const field = fields[name];
      return (
        !!selection.selectionSet &&
        !!field &&
        statesHeldField(selection.selectionSet, getNamedType(field.type))
      );
    }
    if (selection.kind === Kind.INLINE_FRAGMENT) {
      const condition = selection.typeCondition?.name.value;
      return statesHeldField(
        selection.selectionSet,
        condition ? SCHEMA.getType(condition) : type,
      );
    }
    return false;
  });
}

/** Whether a definition's own selection reads a held recipe field. */
function exposes(definition: DefinitionNode): boolean {
  if (definition.kind === Kind.FRAGMENT_DEFINITION) {
    return statesHeldField(
      definition.selectionSet,
      SCHEMA.getType(definition.typeCondition.name.value),
    );
  }
  if (definition.kind !== Kind.OPERATION_DEFINITION) return false;
  if (ROW_TIER.has(definition.name?.value ?? '')) return false;
  return statesHeldField(
    definition.selectionSet,
    SCHEMA.getRootType(definition.operation),
  );
}

const EXPOSING = new Set(
  operationGlobs()
    .flatMap(pattern => globSync(pattern))
    .filter(file => !file.includes('/generated/'))
    .flatMap(file => parse(readFileSync(file, 'utf8')).definitions)
    .filter(exposes)
    .flatMap(definition =>
      'name' in definition && definition.name ? [definition.name.value] : [],
    ),
);

/** A generated document's export, and the definition it opens with. */
const DOCUMENT_EXPORT =
  /export const (\w+) = \/\*#__PURE__\*\/ \{"kind":"Document","definitions":\[\{"kind":"(?:Fragment|Operation)Definition",(?:"operation":"\w+",)?"name":\{"kind":"Name","value":"(\w+)"\}/g;

/** The generated documents and fragments that carry an exposing definition. */
const EXPOSING_EXPORTS = new Set(
  globSync('src/**/*.generated.ts').flatMap(file =>
    [...readFileSync(file, 'utf8').matchAll(DOCUMENT_EXPORT)].flatMap(
      ([, exported = '', definition = '']) =>
        EXPOSING.has(definition) ? [exported] : [],
    ),
  ),
);

/** A module's value imports: each local name with the export it binds. */
interface ValueImport {
  local: string;
  imported: string;
  from: string;
}

function valueImportsOf(source: ts.SourceFile): ValueImport[] {
  return source.statements.flatMap(statement => {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
    ) {
      return [];
    }
    const from = statement.moduleSpecifier.text;
    const bindings = statement.importClause?.namedBindings;
    return bindings && ts.isNamedImports(bindings)
      ? bindings.elements
          .filter(element => !element.isTypeOnly)
          .map(element => ({
            local: element.name.text,
            imported: (element.propertyName ?? element.name).text,
            from,
          }))
      : [];
  });
}

/** Whether `node` is only the fragment a `writeFragment` call writes. */
function isWrittenFragment(node: ts.Identifier): boolean {
  const property = node.parent;
  const call = property.parent.parent;
  return (
    ts.isPropertyAssignment(property) &&
    property.initializer === node &&
    ts.isIdentifier(property.name) &&
    property.name.text === 'fragment' &&
    ts.isCallExpression(call) &&
    ts.isPropertyAccessExpression(call.expression) &&
    call.expression.name.text === 'writeFragment'
  );
}

/** `file: Export, …` for a module that reads held recipe fields unresolved. */
function unresolvedReads(file: string, text: string): string | null {
  if (file.startsWith(RESOLVER_HOME)) return null;
  const source = parseSource(file, text);
  const imports = valueImportsOf(source);
  const exposing = new Map(
    imports
      .filter(({ imported }) => EXPOSING_EXPORTS.has(imported))
      .map(({ local, imported }) => [local, imported]),
  );
  const read = new Set(
    nodesOf(source).flatMap(node =>
      ts.isIdentifier(node) &&
      exposing.has(node.text) &&
      !ts.isImportSpecifier(node.parent) &&
      !isWrittenFragment(node)
        ? [exposing.get(node.text) ?? node.text]
        : [],
    ),
  );
  const resolves = imports.some(
    ({ imported, from }) => from === RESOLVER_MODULE && RESOLVERS.has(imported),
  );
  return read.size > 0 && !resolves ? `${file}: ${[...read].join(', ')}` : null;
}

describe("a module reading a recipe's fields off a cached answer", () => {
  it('resolves them row first', () => {
    const unresolved = productionSources().flatMap(
      file => unresolvedReads(file, readFileSync(file, 'utf8')) ?? [],
    );

    expect(unresolved).toEqual([]);
  });

  it('finds the documents that read them, so the check is not vacuous', () => {
    expect(EXPOSING.has('recipe_row')).toBe(true);
    expect(EXPOSING.has('recipeReview_row')).toBe(true);
    expect(EXPOSING_EXPORTS.has('Recipe_RowFragmentDoc')).toBe(true);
    expect(ROW_TIER.has('UpdateRecipe')).toBe(true);
  });

  it('reads a field a nested inline fragment states, and no key', () => {
    const [keys, named] = parse(
      'fragment ProbeKeys on ReviewSubmission { id ... on UserReportSubmission { recipe { version id } } } fragment ProbeNamed on ReviewSubmission { id ... on UserReportSubmission { recipe { version id name } } }',
    ).definitions;

    expect(keys && exposes(keys)).toBe(false);
    expect(named && exposes(named)).toBe(true);
  });

  it('fails a module that reads them with no resolver, and passes one that resolves them', () => {
    const reads =
      "import { Recipe_RowFragmentDoc as Row } from '#entities/recipe/recipe.generated';\nuseFragment({ fragment: Row, from });\n";

    expect(unresolvedReads('src/features/probe/useProbe.ts', reads)).toBe(
      'src/features/probe/useProbe.ts: Recipe_RowFragmentDoc',
    );
    expect(
      unresolvedReads(
        'src/features/probe/useProbe.ts',
        `${reads}import { rowFirst } from '#entities/recipe/heldRecipes';\n`,
      ),
    ).toBeNull();
  });

  it('passes a module that only writes them or names their types', () => {
    expect(
      unresolvedReads(
        'src/features/probe/useProbe.ts',
        "import { Recipe_RowFragmentDoc, type Recipe_RowFragment } from '#entities/recipe/recipe.generated';\ncache.writeFragment({ fragment: Recipe_RowFragmentDoc, data });\n",
      ),
    ).toBeNull();
    expect(
      unresolvedReads(
        'src/features/probe/useProbe.ts',
        "import { Recipe_RowFragmentDoc } from '#entities/recipe/recipe.generated';\ncache.readFragment({ fragment: Recipe_RowFragmentDoc, id });\n",
      ),
    ).toBe('src/features/probe/useProbe.ts: Recipe_RowFragmentDoc');
  });
});
