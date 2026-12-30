// Kept rule test (launch): docs/rules/README.md § Kept rule tests.
/**
 * Every document the app sends fits the limits the server measures a request
 * by. The server refuses a breach permanently — the same document is refused
 * every time — and the local dev API runs with looser overrides than the
 * defaults production takes, so only this test holds the real numbers.
 *
 * The server holds a per-transport profile: HTTP takes depth 10 and 500 000
 * objects, a WebSocket subscription depth 4 and 50 objects. A subscription is
 * not one request — the server re-executes it on every published event for the
 * life of the connection — so its budget is the tight one. A breach there is
 * refused at subscribe time with
 * `"Syntax Error: Query depth limit of 4 exceeded, found 6."`, per operation:
 * the socket stays open and one stream silently goes dead. Hence the thin-event
 * shape: subscribe to the envelope plus the identity of what changed, and read
 * the entity back through a normal query, which gets the HTTP budget.
 *
 * Depth is graphql-armor's with `flattenFragments: true`: a fragment, inline
 * or named, adds no level. Cost is the objects a document can return, read
 * with the request's variables (`utils/graphql/queryCost.ts`): an object
 * counts once per element of every list above it, so `me` multiplies nothing;
 * a page counts its size, literal or variable, else the default its field
 * declares, any other list one default page, a union its costliest branch, and
 * a sync page the scope's own row once.
 *
 * Two caps bound the document itself: the parser refuses one over 2000 tokens
 * (400), over HTTP and on the WebSocket subscribe alike, and the request guard
 * one over 20 000 characters. Both are measured on the operation together with
 * every fragment sent with it, after the `__typename` Apollo adds to every
 * selection: the source text undercounts.
 *
 * One cap reads the REQUEST, not the document: the page sizes along one nested
 * path, variables resolved, multiply to at most 100 000
 * (`utils/graphql/paginationLimits.ts`). A page inside a page is the product of
 * both sizes, so a third level at the largest page does not fit.
 *
 * ---
 * The rules and their defaults are the API's:
 * `packages/core/src/config/armorConfig.ts` (the rules, `maxDocumentTokens()`),
 * `config/sections/http.ts` and `config/sections/publicApi.ts` (the defaults):
 *
 *     MAX_QUERY_DEPTH=10         MAX_QUERY_COST=500000   MAX_QUERY_LENGTH=20000
 *     MAX_QUERY_TOKENS=2000      MAX_ALIASES=15          MAX_PAGINATION_LIMIT=100
 *     MAX_SUBSCRIPTION_DEPTH=4   MAX_SUBSCRIPTION_COST=50
 *     MAX_NESTED_PAGINATION_PRODUCT=100000
 *
 * `countDepth` / `countAliases` below are ports of
 * `@escape.tech/graphql-armor-max-depth` and `-max-aliases`; `countObjects` of
 * the API's `countReturnableObjects`, priced at the largest page.
 * The alias rule counts every alias a fragment holds again at each spread, so
 * a unit two fragments both label counts twice though the response merges it. To re-derive them,
 * run the real rules over these documents — `validate(schema, doc, [rule])`
 * with `maxDepthRule` from the API's `node_modules` — and
 * compare per operation.
 *
 * If the server's limits move, change the constants here — do not relax the
 * shape of the documents to match a number nobody checked.
 */
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative, resolve, sep } from 'path';
import {
  buildSchema,
  getNamedType,
  getNullableType,
  isCompositeType,
  isInterfaceType,
  isListType,
  isObjectType,
  parse,
  print,
  visit,
  Kind,
  Lexer,
  Source,
  TokenKind,
  type ASTNode,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  type GraphQLCompositeType,
  type GraphQLField,
  type GraphQLNamedType,
  type OperationDefinitionNode,
  type SelectionNode,
} from 'graphql';
import { addTypenameToDocument } from '@apollo/client/utilities';
import { OPERATION_ROOT_DIRS } from '#/test-utils/sourceRoots';
import type { SyncEntity } from '#graphql/generated/schemaTypes';

const SRC = resolve(__dirname, '..', '..', 'src');

// Server settings — see the docblock above. Two profiles, one per transport:
// HTTP is what a query or mutation is validated against, WebSocket what a
// subscription gets. Only the ceilings differ; the counting rule is identical,
// which is why one implementation checks both.
const MAX_SUBSCRIPTION_DEPTH = 4;
const MAX_SUBSCRIPTION_COST = 50;
const MAX_QUERY_DEPTH = 10;
const MAX_QUERY_COST = 500000;
const MAX_DOCUMENT_TOKENS = 2000;
const MAX_DOCUMENT_LENGTH = 20000;
const MAX_NESTED_PAGINATION_PRODUCT = 100000;
const MAX_ALIASES = 15;
/** The largest page a request may ask for (`MAX_PAGINATION_LIMIT`). */
const MAX_PAGE_SIZE = 100;
/** What a list counts whose field declares no default page (`DEFAULT_PAGE_SIZE`). */
const DEFAULT_PAGE_SIZE = 20;
/** A scope's own row, which a page of its rows holds once (the API's `SCOPE_OWN_ROW_TYPES`). */
const SCOPE_OWN_ROW_TYPES: ReadonlySet<string> = new Set<
  NonNullable<SyncEntity['__typename']>
>([
  'Home',
  'MealPlan',
  'MealTemplate',
  'OfflineLimits',
  'Pantry',
  'Recipe',
  'ShoppingList',
  'User',
]);

const schema = buildSchema(
  readFileSync(resolve(SRC, 'graphql', 'generated', 'schema.graphql'), 'utf8'),
  { assumeValidSDL: true },
);

function collectGraphqlFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (full.includes(`graphql${sep}generated`)) continue;
    const st = statSync(full);
    if (st.isDirectory()) collectGraphqlFiles(full, out);
    else if (full.endsWith('.graphql')) out.push(full);
  }
  return out;
}

interface Operation {
  name: string;
  file: string;
  def: OperationDefinitionNode;
}

const fragments = new Map<string, FragmentDefinitionNode>();
const subscriptions: Operation[] = [];
const httpOperations: Operation[] = [];

for (const file of OPERATION_ROOT_DIRS.flatMap(dir =>
  collectGraphqlFiles(dir),
)) {
  let doc;
  try {
    doc = parse(readFileSync(file, 'utf8'));
  } catch {
    continue;
  }
  for (const def of doc.definitions) {
    if (def.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(def.name.value, def);
    } else if (def.kind === Kind.OPERATION_DEFINITION) {
      const operation: Operation = {
        name: def.name?.value ?? '(anonymous)',
        file: relative(resolve(SRC, '..'), file),
        def,
      };
      if (def.operation === 'subscription') subscriptions.push(operation);
      else httpOperations.push(operation);
    }
  }
}

const isFragment = (node: ASTNode) =>
  node.kind === Kind.INLINE_FRAGMENT || node.kind === Kind.FRAGMENT_SPREAD;

/** Port of `@escape.tech/graphql-armor-max-depth` with `flattenFragments: true`. */
function countDepth(
  node: ASTNode,
  parentDepth = 0,
  visited = new Map<string, number>(),
): number {
  let depth = parentDepth;
  const selectionSet = 'selectionSet' in node ? node.selectionSet : undefined;

  if (selectionSet) {
    for (const child of selectionSet.selections) {
      // A fragment is not a level: its fields sit at its parent's depth.
      const childDepth = isFragment(child) ? parentDepth : parentDepth + 1;
      depth = Math.max(depth, countDepth(child, childDepth, visited));
    }
  } else if (node.kind === Kind.FRAGMENT_SPREAD) {
    const name = node.name.value;
    if (visited.has(name)) return parentDepth + (visited.get(name) ?? 0);
    visited.set(name, -1);

    const fragment = fragments.get(name);
    if (fragment) {
      const fragmentDepth = countDepth(fragment, 0, visited);
      depth = Math.max(depth, parentDepth + fragmentDepth);
      if (visited.get(name) === -1) visited.set(name, fragmentDepth);
    }
  }
  return depth;
}

/** Port of `@escape.tech/graphql-armor-max-aliases` (`__typename` allowed). */
function countAliases(
  node: ASTNode,
  visited = new Map<string, number>(),
): number {
  let aliases =
    node.kind === Kind.FIELD &&
    node.alias &&
    node.alias.value !== '__typename' &&
    node.name.value !== '__typename'
      ? 1
      : 0;
  const selectionSet = 'selectionSet' in node ? node.selectionSet : undefined;
  if (selectionSet) {
    for (const child of selectionSet.selections) {
      aliases += countAliases(child, visited);
    }
  } else if (node.kind === Kind.FRAGMENT_SPREAD) {
    const name = node.name.value;
    if (visited.has(name)) return visited.get(name) ?? 0;
    visited.set(name, -1);
    const fragment = fragments.get(name);
    if (fragment) {
      const inFragment = countAliases(fragment, visited);
      if (visited.get(name) === -1) visited.set(name, inFragment);
      aliases += inFragment;
    }
  }
  return aliases;
}

const COST_PAGE_ARGUMENTS = new Set(['first', 'limit', 'take']);

const isConnection = (type: GraphQLNamedType | undefined) =>
  isObjectType(type) &&
  type.getInterfaces().some(face => face.name === 'Connection');

const fieldOf = (parent: GraphQLCompositeType, name: string) =>
  isObjectType(parent) || isInterfaceType(parent)
    ? parent.getFields()[name]
    : undefined;

/**
 * Port of the API's `countReturnableObjects`, each page variable at `pageOf`.
 * The API's `LIST_BOUNDS` only lower an unsized list below a default page, so
 * without them this reads at or above the server.
 */
function countObjects(
  def: OperationDefinitionNode,
  pageOf: (variable: string) => number | undefined = () => MAX_PAGE_SIZE,
): number {
  const open = new Set<string>();
  /** The page asked for, else the one the field declares, else a default one. */
  const sizeOf = (
    field: FieldNode,
    declared: GraphQLField<unknown, unknown>,
  ): number => {
    let page: number | undefined;
    for (const argument of field.arguments ?? []) {
      if (!COST_PAGE_ARGUMENTS.has(argument.name.value)) continue;
      const size =
        argument.value.kind === Kind.INT
          ? parseInt(argument.value.value)
          : argument.value.kind === Kind.VARIABLE
          ? pageOf(argument.value.name.value)
          : undefined;
      if (size !== undefined) page = Math.max(page ?? 0, size, 0);
    }
    const fallback = declared.args.find(({ name }) =>
      COST_PAGE_ARGUMENTS.has(name),
    )?.default?.literal;
    return (
      page ??
      (fallback?.kind === Kind.INT
        ? parseInt(fallback.value)
        : DEFAULT_PAGE_SIZE)
    );
  };
  /** What a list of `parents` objects returns through `selections`. */
  const under = (
    selections: readonly SelectionNode[],
    parent: GraphQLCompositeType,
    connectionPage: number | undefined,
    parents = 1,
  ): number => {
    let common = 0;
    const branches = new Map<string, number>();
    for (const selection of selections) {
      if (selection.kind === Kind.FIELD) {
        const field = fieldOf(parent, selection.name.value);
        const type = field ? getNamedType(field.type) : undefined;
        if (!field || !isCompositeType(type)) continue;
        const page = sizeOf(selection, field);
        const perParent = !isListType(getNullableType(field.type))
          ? 1
          : connectionPage !== undefined && isConnection(parent)
          ? connectionPage
          : page;
        const inner = selection.selectionSet
          ? under(
              selection.selectionSet.selections,
              type,
              isConnection(type) ? page : undefined,
              perParent,
            )
          : 0;
        common += perParent + inner;
        continue;
      }
      const name =
        selection.kind === Kind.FRAGMENT_SPREAD
          ? selection.name.value
          : undefined;
      const fragment =
        selection.kind === Kind.INLINE_FRAGMENT
          ? selection
          : fragments.get(selection.name.value);
      if (!fragment || (name !== undefined && open.has(name))) continue;
      const conditionName = fragment.typeCondition?.name.value;
      const condition = conditionName ? schema.getType(conditionName) : parent;
      if (!isCompositeType(condition)) continue;
      if (name !== undefined) open.add(name);
      const count = under(
        fragment.selectionSet.selections,
        condition,
        connectionPage,
      );
      if (name !== undefined) open.delete(name);
      if (isObjectType(parent) || condition.name === parent.name) {
        common += count;
      } else {
        branches.set(
          condition.name,
          (branches.get(condition.name) ?? 0) + count,
        );
      }
    }
    let ownRow = 0;
    let costliest = 0;
    for (const [name, objects] of branches) {
      if (parent.name === 'SyncEntity' && SCOPE_OWN_ROW_TYPES.has(name)) {
        ownRow = Math.max(ownRow, objects);
      } else costliest = Math.max(costliest, objects);
    }
    return parents * (common + costliest) + ownRow;
  };
  const root = schema.getRootType(def.operation);
  return root ? under(def.selectionSet.selections, root, undefined) : 0;
}

const PAGE_ARGUMENTS = new Set(['limit', 'take', 'first', 'last']);

/**
 * Port of the path product in the API's `analyzeQueryStructure`
 * (`utils/graphql/queryAnalysis.ts`): the largest product of page sizes along
 * one nested path, each variable at the largest page.
 */
function maxPageProduct(
  node: ASTNode,
  product = 1,
  open = new Set<string>(),
): number {
  let largest = product;
  const selectionSet = 'selectionSet' in node ? node.selectionSet : undefined;
  for (const child of selectionSet?.selections ?? []) {
    if (child.kind === Kind.FRAGMENT_SPREAD) {
      const name = child.name.value;
      const fragment = fragments.get(name);
      if (!fragment || open.has(name)) continue;
      open.add(name);
      largest = Math.max(largest, maxPageProduct(fragment, product, open));
      open.delete(name);
      continue;
    }
    let pageSize = 1;
    if (child.kind === Kind.FIELD) {
      for (const arg of child.arguments ?? []) {
        if (!PAGE_ARGUMENTS.has(arg.name.value)) continue;
        const stated =
          arg.value.kind === Kind.INT
            ? parseInt(arg.value.value)
            : arg.value.kind === Kind.VARIABLE
            ? MAX_PAGE_SIZE
            : undefined;
        if (stated === undefined) {
          throw new Error(
            `${arg.name.value} on ${child.name.value} has no page size stated here`,
          );
        }
        pageSize = Math.max(pageSize, stated);
      }
    }
    largest = Math.max(
      largest,
      maxPageProduct(child, product * pageSize, open),
    );
  }
  return largest;
}

/** The operation as it is sent: itself and every fragment it reaches. */
function sentDocument(def: OperationDefinitionNode): string {
  const reached = new Map<string, FragmentDefinitionNode>();
  const collect = (node: ASTNode) => {
    visit(node, {
      FragmentSpread(spread) {
        const fragment = fragments.get(spread.name.value);
        if (fragment && !reached.has(spread.name.value)) {
          reached.set(spread.name.value, fragment);
          collect(fragment);
        }
      },
    });
  };
  collect(def);
  const document: DocumentNode = {
    kind: Kind.DOCUMENT,
    definitions: [def, ...reached.values()],
  };
  return print(addTypenameToDocument(document));
}

/** Tokens as the server's parser counts them (`parseOptions.maxTokens`). */
function countTokens(text: string): number {
  const lexer = new Lexer(new Source(text));
  let tokens = 0;
  while (lexer.advance().kind !== TokenKind.EOF) tokens += 1;
  return tokens;
}

describe('subscription document limits', () => {
  it('finds the subscription documents', () => {
    expect(subscriptions.length).toBeGreaterThan(0);
  });

  it.each(subscriptions.map(s => [s.name, s]))(
    '%s is within the subscription depth and cost bounds',
    (_name, sub) => {
      const { name, file, def } = sub;
      const depth = countDepth(def);
      const cost = countObjects(def);

      expect({ name, depth, cost }).toEqual({
        name,
        depth: expect.any(Number),
        cost: expect.any(Number),
      });

      if (depth > MAX_SUBSCRIPTION_DEPTH) {
        throw new Error(
          `${name} (${file}) is depth ${depth}; the server refuses anything over ` +
            `${MAX_SUBSCRIPTION_DEPTH} at subscribe time. A fragment adds no level, ` +
            `so the fields under "node { ... on X }" sit at depth 3 and anything ` +
            `nested twice below them does not fit. Select the id and read the ` +
            `entity back through a query.`,
        );
      }
      if (cost > MAX_SUBSCRIPTION_COST) {
        throw new Error(
          `${name} (${file}) returns up to ${cost} objects an event; the ` +
            `limit is ${MAX_SUBSCRIPTION_COST}. Select the id and read the ` +
            `entity back through a query.`,
        );
      }
    },
  );
});

describe('HTTP document limits', () => {
  it('finds the query and mutation documents', () => {
    expect(httpOperations.length).toBeGreaterThan(100);
  });

  it.each(httpOperations.map(o => [o.name, o]))(
    '%s is within the HTTP depth, cost and nested page bounds',
    (_name, operation) => {
      const { name, file, def } = operation;
      const depth = countDepth(def);
      const cost = countObjects(def);

      if (depth > MAX_QUERY_DEPTH) {
        throw new Error(
          `${name} (${file}) is depth ${depth}; the HTTP limit is ` +
            `${MAX_QUERY_DEPTH}. A connection costs two levels (edges, node), ` +
            `so a connection nested in a connection is the usual cause.`,
        );
      }
      if (cost > MAX_QUERY_COST) {
        throw new Error(
          `${name} (${file}) can return ${cost} objects with every page at ` +
            `${MAX_PAGE_SIZE}; the HTTP limit is ${MAX_QUERY_COST}. A page ` +
            `multiplies everything under it by its size, so a page nested in ` +
            `a page is the usual cause.`,
        );
      }
      const pages = maxPageProduct(def);
      if (pages > MAX_NESTED_PAGINATION_PRODUCT) {
        throw new Error(
          `${name} (${file}) nests pages to ${pages} with every page at ` +
            `${MAX_PAGE_SIZE}; the server allows ${MAX_NESTED_PAGINATION_PRODUCT}.`,
        );
      }
    },
  );
});

describe('alias limit', () => {
  const operations = [...httpOperations, ...subscriptions];

  it.each(operations.map(o => [o.name, o]))(
    '%s sends no more aliases than the server allows',
    (_name, operation) => {
      const { name, file, def } = operation;
      const aliases = countAliases(def);
      if (aliases > MAX_ALIASES) {
        throw new Error(
          `${name} (${file}) sends ${aliases} aliases; the server allows ` +
            `${MAX_ALIASES}. An alias counts at every spread of the fragment ` +
            `it sits in.`,
        );
      }
    },
  );

  it('would catch an operation over the limit', () => {
    const overLimit = parse(
      `query Over { ${Array.from(
        { length: MAX_ALIASES + 1 },
        (_, i) => `a${i}: __schema { queryType { name } }`,
      ).join(' ')} }`,
    ).definitions[0]!;
    expect(countAliases(overLimit)).toBe(MAX_ALIASES + 1);
  });
});

describe('document size limits', () => {
  const operations = [...httpOperations, ...subscriptions];

  it.each(operations.map(o => [o.name, o]))(
    '%s fits the token and length caps with every fragment it sends',
    (_name, operation) => {
      const { name, file, def } = operation;
      const text = sentDocument(def);
      const tokens = countTokens(text);

      if (tokens > MAX_DOCUMENT_TOKENS) {
        throw new Error(
          `${name} (${file}) is ${tokens} tokens; the parser refuses a ` +
            `document over ${MAX_DOCUMENT_TOKENS}. Every fragment a mutation ` +
            `spreads is sent with it.`,
        );
      }
      if (text.length > MAX_DOCUMENT_LENGTH) {
        throw new Error(
          `${name} (${file}) is ${text.length} characters; the request ` +
            `guard refuses a query over ${MAX_DOCUMENT_LENGTH}.`,
        );
      }
    },
  );
});
