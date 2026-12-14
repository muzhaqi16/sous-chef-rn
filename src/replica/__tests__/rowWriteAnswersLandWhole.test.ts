/**
 * Each row write's answer, confirmed by the real engine over an empty replica,
 * lands every row it states with every column set: a column the answer leaves
 * out is empty on the server's copy, and every read of it misses once the write
 * settles, offline included. The answers are completed from the SDL, one for
 * each member of every abstract type a document selects. A partly held row
 * stated in part lands only over a row the write's own `apply` minted, which
 * this run makes none of: `optimisticEntityCompleteness.test.ts` reads those.
 */
import {
  getNamedType,
  getNullableType,
  isAbstractType,
  isListType,
  isObjectType,
  Kind,
  type DocumentNode,
  type FragmentDefinitionNode,
  type GraphQLObjectType,
  type SelectionSetNode,
} from 'graphql';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { MUTATION_DOCUMENTS } from '#graphql/generated/mutationDocuments.generated';
import { isRecord } from '#utils/isRecord';
import { RowStore } from '../rowStore';
import { RowWrites } from '../rowWrites';
import { schemaOf, type RowTable } from '../rowTables';
import {
  completeFromSchema,
  getBaseSchema,
  transformLikeTheClient,
} from '#/test-utils/schemaCompletion';

const TABLES: readonly RowTable<unknown, unknown>[] = REPLICA_SCOPES.flatMap(
  ({ tables }) => tables,
);

type Pin = Record<string, unknown>;
type Step = { key: string; list: boolean };

/** `pin` with `__typename` set at `path`; a list step pins its first entry. */
function pinAt(pin: Pin, path: readonly Step[], typename: string): Pin {
  const root: Pin = structuredClone(pin);
  let at: Pin = root;
  for (const { key, list } of path) {
    const held = at[key];
    let next: Pin;
    if (list) {
      const entries: Pin[] = Array.isArray(held) ? held : [];
      next = entries[0] ?? {};
      at[key] = [next, ...entries.slice(1)];
    } else {
      next = isRecord(held) ? held : {};
      at[key] = next;
    }
    at = next;
  }
  at.__typename = typename;
  return root;
}

/**
 * One pin for each member of every abstract type the document selects,
 * reached through the members above it, so each object type that can answer
 * is in some answer.
 */
function answerPins(document: DocumentNode): Pin[] {
  const schema = getBaseSchema();
  const fragments = new Map(
    document.definitions
      .filter(
        (definition): definition is FragmentDefinitionNode =>
          definition.kind === Kind.FRAGMENT_DEFINITION,
      )
      .map(definition => [definition.name.value, definition]),
  );
  const applies = (condition: string, type: GraphQLObjectType) => {
    if (condition === type.name) return true;
    const named = schema.getType(condition);
    return (
      !!named &&
      isAbstractType(named) &&
      schema.getPossibleTypes(named).some(member => member.name === type.name)
    );
  };
  const pins: Pin[] = [];
  const visit = (
    sets: readonly SelectionSetNode[],
    type: GraphQLObjectType,
    path: Step[],
    pin: Pin,
  ) => {
    const byKey = new Map<string, SelectionSetNode[]>();
    const names = new Map<string, string>();
    const collect = (set: SelectionSetNode) => {
      for (const selection of set.selections) {
        if (selection.kind === Kind.FIELD) {
          const key = selection.alias?.value ?? selection.name.value;
          names.set(key, selection.name.value);
          if (selection.selectionSet) {
            byKey.set(key, [...(byKey.get(key) ?? []), selection.selectionSet]);
          }
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          const condition = selection.typeCondition?.name.value;
          if (!condition || applies(condition, type)) {
            collect(selection.selectionSet);
          }
        } else {
          const fragment = fragments.get(selection.name.value);
          if (fragment && applies(fragment.typeCondition.name.value, type)) {
            collect(fragment.selectionSet);
          }
        }
      }
    };
    sets.forEach(collect);
    for (const [key, subs] of byKey) {
      const field = type.getFields()[names.get(key) ?? key];
      if (!field) continue;
      const named = getNamedType(field.type);
      const step = [
        ...path,
        { key, list: isListType(getNullableType(field.type)) },
      ];
      if (isObjectType(named)) {
        visit(subs, named, step, pin);
      } else if (isAbstractType(named)) {
        for (const member of schema.getPossibleTypes(named)) {
          const pinned = pinAt(pin, step, member.name);
          pins.push(pinned);
          visit(subs, member, step, pinned);
        }
      }
    }
  };
  for (const definition of document.definitions) {
    if (definition.kind !== Kind.OPERATION_DEFINITION) continue;
    const root = schema.getRootType(definition.operation);
    if (root) visit([definition.selectionSet], root, [], {});
  }
  return pins.length > 0 ? pins : [{}];
}

interface LandedRow {
  operation: string;
  typename: string;
  empty: string[];
}

let opened = 0;

/** Each row one answer lands on an empty replica, with its empty columns. */
function landedBy(
  operation: string,
  document: DocumentNode,
  pin: Pin,
): LandedRow[] {
  opened += 1;
  const store = RowStore.open(`answers-land-whole-${opened}`, schemaOf(TABLES));
  new RowWrites(store, TABLES, ROW_MUTATORS).confirm(
    'a write this process never made',
    completeFromSchema(document, {}, pin, false, false),
  );
  return TABLES.flatMap(table =>
    store.read(`SELECT * FROM ${table.name}`).map(row => ({
      operation,
      typename: table.typename,
      empty: [
        ...table.columns.map(column => column.name),
        ...table.lifted.map(lifted => lifted.name),
      ].filter(name => row[name] === null || row[name] === undefined),
    })),
  );
}

const WRITES = Object.keys(ROW_MUTATORS)
  .sort()
  .map(operation => {
    const document = MUTATION_DOCUMENTS[operation];
    if (!document) throw new Error(`no mutation document for ${operation}`);
    return [operation, transformLikeTheClient(document())] as const;
  });

let landed: LandedRow[] = [];

beforeAll(() => {
  landed = WRITES.flatMap(([operation, document]) =>
    answerPins(document).flatMap(pin => landedBy(operation, document, pin)),
  );
});

describe("a row write's answer", () => {
  it('lands the rows it states', () => {
    expect(WRITES.length).toBeGreaterThan(40);
    expect(landed.length).toBeGreaterThan(40);
  });

  it('lands each with every column set', () => {
    expect([
      ...new Set(
        landed
          .filter(({ empty }) => empty.length > 0)
          .map(
            ({ operation, typename, empty }) =>
              `${operation} (${typename}): ${[...new Set(empty)]
                .sort()
                .join(', ')}`,
          ),
      ),
    ]).toEqual([]);
  });
});
