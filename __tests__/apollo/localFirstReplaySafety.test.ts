import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildSchema,
  Kind,
  isInputObjectType,
  type GraphQLInputObjectType,
  type GraphQLSchema,
  type OperationDefinitionNode,
} from 'graphql';
import { REPLAY_PREPARATIONS } from '#apollo/offlineQueue/preparationRegistry';
import { LOCAL_WRITES } from '#apollo/pendingWrites/localWriteRegistry';
import {
  SRC,
  authoredMutations,
  localFirstOperationNames,
} from '#/test-utils/queueableOperations';

/**
 * Every local-first write can converge on replay.
 *
 * `queueLink` enqueues an operation when it is registered for replay OR when its
 * caller opted in with `context: { localFirst: true }`. The first half is safe
 * by the API's contract: those canonical mutations converge on a re-send (a
 * minted id, a version check, a converging delete). The second half is safe only if the mutation is itself
 * at-most-once: it is sent through `useLocalWrite`, whose id is its
 * `Idempotency-Key`, or its input carries a client-minted `id` the server can
 * deduplicate on.
 *
 * Nothing checked that. `MoveShoppingItemToPantry` shipped local-first with the
 * shopping-row removal living in a mutation `update` callback — which runs
 * neither for the queued call nor for its replay — so the server deleted the
 * line while the client kept rendering it. This is the gate for the class: a
 * fifth path added later has to answer the same question.
 */

/** Ids a server can deduplicate a re-sent mutation on. */
const IDEMPOTENCY_KEYS = ['id'];

/**
 * A batch input names its rows on the ELEMENT, not on itself: the wrapper holds
 * only the parent id and the array, so a check that reads the top level alone
 * calls an idempotent batch a blind bulk create. One level down is enough —
 * no input nests a second array of rows.
 */
function declaresIdempotencyKey(type: GraphQLInputObjectType): boolean {
  const fields = Object.values(type.getFields());
  if (fields.some(field => IDEMPOTENCY_KEYS.includes(field.name))) return true;

  return fields.some(field => {
    let inner = field.type;
    while ('ofType' in inner && inner.ofType) inner = inner.ofType;
    if (!isInputObjectType(inner)) return false;
    return Object.keys(inner.getFields()).some(name =>
      IDEMPOTENCY_KEYS.includes(name),
    );
  });
}

/** Whether the mutation's input declares a field the server can dedupe on. */
function hasIdempotentInput(
  schema: GraphQLSchema,
  operationName: string,
  operation: OperationDefinitionNode,
): boolean {
  const mutationType = schema.getMutationType();
  if (!mutationType) return false;

  const selections = operation.selectionSet.selections;
  for (const selection of selections) {
    if (selection.kind !== Kind.FIELD) continue;
    const field = mutationType.getFields()[selection.name.value];
    if (!field) continue;
    for (const arg of field.args) {
      let type = arg.type;
      while ('ofType' in type && type.ofType) type = type.ofType;
      if (!isInputObjectType(type)) continue;
      if (declaresIdempotencyKey(type)) return true;
    }
  }
  void operationName;
  return false;
}

describe('local-first writes are replay-safe', () => {
  const schema = buildSchema(
    fs.readFileSync(
      path.join(SRC, 'graphql', 'generated', 'schema.graphql'),
      'utf8',
    ),
  );
  const mutations = authoredMutations();
  const registered = new Set(Object.keys(REPLAY_PREPARATIONS));
  const keyedById = new Set(Object.keys(LOCAL_WRITES));
  const candidates = [...localFirstOperationNames()]
    .filter(name => mutations.has(name))
    .sort();

  it('finds the local-first call sites at all', () => {
    // A guard on the guard: a refactor that renames the context key or the
    // generated document suffix would otherwise silently empty this suite.
    expect(candidates.length).toBeGreaterThan(3);
  });

  it.each(candidates.map(name => [name]))(
    '%s replays without duplicating',
    name => {
      const operation = mutations.get(name)!;
      const replaySafe =
        registered.has(name) ||
        keyedById.has(name) ||
        hasIdempotentInput(schema, name, operation);

      expect(
        replaySafe
          ? true
          : `${name} is fired with context.localFirst but is neither registered for replay nor idempotent: re-sending it on reconnect would duplicate the write. Send it through useLocalWrite, whose id is its Idempotency-Key, or give its input a client-minted id.`,
      ).toBe(true);
    },
  );
});
