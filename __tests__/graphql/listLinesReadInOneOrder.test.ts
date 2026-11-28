import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildSchema,
  getNamedType,
  isInterfaceType,
  isObjectType,
  Kind,
  parse,
  print,
  type DefinitionNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { OPERATION_ROOT_DIRS } from '#/test-utils/sourceRoots';
import type { ShoppingList } from '#graphql/generated/schemaTypes';

/**
 * `ShoppingList.itemsConnection` is keyed on `filters` alone, so every request
 * for a list's lines writes the one entry the device's whole copy lives in. A
 * request in another order replaces the rows in that order and leaves its
 * cursor, which the next page then sends with the arranged order.
 */
const ARRANGED = '{sortOrder: ASC}';
const LIST: ShoppingList['__typename'] = 'ShoppingList';

const ROOT = path.join(__dirname, '..', '..');
const schema = buildSchema(
  fs.readFileSync(
    path.join(ROOT, 'src/graphql/generated/schema.graphql'),
    'utf8',
  ),
);

const filesUnder = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['generated', '__tests__', '__mocks__'].includes(entry.name)
        ? []
        : filesUnder(full);
    }
    return entry.name.endsWith('.graphql') ? [full] : [];
  });

/** The order each request for a list's lines states, spreads followed. */
function ordersIn(
  selectionSet: SelectionSetNode,
  typeName: string,
  fragments: ReadonlyMap<string, FragmentDefinitionNode>,
  out: string[] = [],
): string[] {
  const type = schema.getType(typeName);
  if (!isObjectType(type) && !isInterfaceType(type)) return out;
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      const name = selection.name.value;
      if (typeName === LIST && name === 'itemsConnection') {
        const orderBy = selection.arguments?.find(
          arg => arg.name.value === 'orderBy',
        );
        out.push(orderBy ? print(orderBy.value) : 'none');
      }
      const field = type.getFields()[name];
      if (field && selection.selectionSet) {
        ordersIn(
          selection.selectionSet,
          getNamedType(field.type).name,
          fragments,
          out,
        );
      }
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const fragment = fragments.get(selection.name.value);
      if (!fragment) throw new Error(`No fragment ${selection.name.value}`);
      ordersIn(
        fragment.selectionSet,
        fragment.typeCondition.name.value,
        fragments,
        out,
      );
    } else {
      ordersIn(
        selection.selectionSet,
        selection.typeCondition?.name.value ?? typeName,
        fragments,
        out,
      );
    }
  }
  return out;
}

const ROOT_TYPES = {
  query: 'Query',
  mutation: 'Mutation',
  subscription: 'Subscription',
} as const;

/** Each operation that asks for a list's lines, with the orders it states. */
function requestsFor(definitions: readonly DefinitionNode[]) {
  const fragments = new Map<string, FragmentDefinitionNode>();
  const operations: OperationDefinitionNode[] = [];
  for (const definition of definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    } else if (definition.kind === Kind.OPERATION_DEFINITION) {
      operations.push(definition);
    }
  }
  return operations.flatMap(operation => {
    const orders = ordersIn(
      operation.selectionSet,
      ROOT_TYPES[operation.operation],
      fragments,
    );
    return orders.length > 0
      ? [{ operation: operation.name?.value ?? '(anonymous)', orders }]
      : [];
  });
}

describe("every request for a shopping list's lines", () => {
  it('finds a request that states no order, through a spread', () => {
    const fixture = parse(`
      query Fixture {
        shoppingList(id: "list-1") {
          id
          ...Lines
        }
      }
      fragment Lines on ShoppingList {
        itemsConnection(first: 5) {
          totalCount
        }
      }
    `);

    expect(requestsFor(fixture.definitions)).toEqual([
      { operation: 'Fixture', orders: ['none'] },
    ]);
  });

  it('asks for the arranged order', () => {
    const definitions = OPERATION_ROOT_DIRS.flatMap(filesUnder).flatMap(
      file => parse(fs.readFileSync(file, 'utf8')).definitions,
    );
    const requests = requestsFor(definitions);

    // A walker that found nothing would pass the check below vacuously.
    expect(requests.map(request => request.operation)).toEqual(
      expect.arrayContaining([
        'GetShoppingListItemsFiltered',
        'GetShoppingListTemplates',
      ]),
    );
    expect(
      requests.filter(request =>
        request.orders.some(order => order !== ARRANGED),
      ),
    ).toEqual([]);
  });
});
