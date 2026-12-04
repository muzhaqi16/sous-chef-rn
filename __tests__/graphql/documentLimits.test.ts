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
 * a page counts its size, literal or variable, an unsized list one default
 * page, a union its costliest branch.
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
  type GraphQLNamedType,
  type OperationDefinitionNode,
  type SelectionNode,
} from 'graphql';
import { addTypenameToDocument } from '@apollo/client/utilities';
import { MEALS_PAGE_SIZE } from '#features/mealPlan/utils/mealPlanPaging';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { OPERATION_ROOT_DIRS } from '#/test-utils/sourceRoots';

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
/** What an unsized list or connection counts (`DEFAULT_PAGE_SIZE`). */
const DEFAULT_PAGE_SIZE = 20;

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
  const sizeOf = (field: FieldNode) => {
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
    return page;
  };
  const under = (
    selections: readonly SelectionNode[],
    parent: GraphQLCompositeType,
    connectionPage: number | undefined,
  ): number => {
    let common = 0;
    const branches = new Map<string, number>();
    for (const selection of selections) {
      if (selection.kind === Kind.FIELD) {
        const field = fieldOf(parent, selection.name.value);
        const type = field ? getNamedType(field.type) : undefined;
        if (!field || !isCompositeType(type)) continue;
        const page = sizeOf(selection);
        const perParent = !isListType(getNullableType(field.type))
          ? 1
          : connectionPage !== undefined && isConnection(parent)
          ? connectionPage
          : page ?? DEFAULT_PAGE_SIZE;
        const inner = selection.selectionSet
          ? under(
              selection.selectionSet.selections,
              type,
              isConnection(type) ? page ?? DEFAULT_PAGE_SIZE : undefined,
            )
          : 0;
        common += perParent * (1 + inner);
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
    return common + Math.max(0, ...branches.values());
  };
  const root = schema.getRootType(def.operation);
  return root ? under(def.selectionSet.selections, root, undefined) : 0;
}

const PAGE_ARGUMENTS = new Set(['limit', 'take', 'first', 'last']);

/**
 * Port of the path product in the API's `analyzeQueryStructure`
 * (`utils/graphql/queryAnalysis.ts`): the largest product of page sizes along
 * one nested path, with each variable at the value the app sends.
 */
function maxPageProduct(
  node: ASTNode,
  pageSizes: ReadonlyMap<string, number>,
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
      largest = Math.max(
        largest,
        maxPageProduct(fragment, pageSizes, product, open),
      );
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
            ? pageSizes.get(arg.value.name.value)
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
      maxPageProduct(child, pageSizes, product * pageSize, open),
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

/** GetMealPlan's pages as the app sends them. */
const MEAL_PLAN_PAGES = new Map([
  ['mealsFirst', MEALS_PAGE_SIZE],
  ['ingredientsFirst', RECIPE_INGREDIENTS_PAGE_SIZE],
]);

describe('HTTP document limits', () => {
  it('finds the query and mutation documents', () => {
    expect(httpOperations.length).toBeGreaterThan(100);
  });

  // GetMealPlan carries a fragment purely so a DERIVE can read it offline:
  // `useGenerateShoppingList_mealPlan` reaches an ingredient's item through the
  // plan's meals connection, which puts the document AT the depth limit, with
  // each recipe's ingredients paged inside the page of meals.
  // Pinned at the app's own pages so a widening of either is deliberate.
  it('GetMealPlan stays at the depth and cost the derive fragment was placed for', () => {
    const plan = httpOperations.find(o => o.name === 'GetMealPlan');
    expect(plan).toBeDefined();

    expect({
      depth: countDepth(plan!.def),
      cost: countObjects(plan!.def, variable => MEAL_PLAN_PAGES.get(variable)),
    }).toEqual({ depth: 10, cost: 43510 });
  });

  // GetMealPlan pages each recipe's ingredients inside the page of meals: two
  // levels at the largest page. Pinned so a third paged level is deliberate.
  it('GetMealPlan nests its pages within the product the server allows', () => {
    const plan = httpOperations.find(o => o.name === 'GetMealPlan');
    expect(plan).toBeDefined();

    const product = maxPageProduct(plan!.def, MEAL_PLAN_PAGES);

    expect(product).toBe(10000);
    expect(product).toBeLessThanOrEqual(MAX_NESTED_PAGINATION_PRODUCT);
  });

  it.each(httpOperations.map(o => [o.name, o]))(
    '%s is within the HTTP depth and cost bounds',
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
            `it sits in; a unit's plural is \`localizedSymbolForms\`, no alias.`,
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
