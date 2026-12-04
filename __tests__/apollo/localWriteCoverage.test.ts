import * as fs from 'node:fs';
import * as path from 'node:path';
import type { OperationVariables } from '@apollo/client';
import {
  buildSchema,
  getNamedType,
  isObjectType,
  isUnionType,
  type GraphQLNamedType,
} from 'graphql';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import {
  LOCAL_WRITES,
  ROW_MUTATORS,
} from '#apollo/pendingWrites/localWriteRegistry';
import type { LocalWriteBinding } from '#apollo/pendingWrites/types';
import type { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { addItemToShoppingListWrite } from '#features/shoppingList/offline/localWrites';
import {
  authoredMutations,
  localFirstOperationNames,
  SRC,
} from '#/test-utils/queueableOperations';

/** Sent local-first with no local write of their own, each with its reason. */

const NO_LOCAL_WRITE: Record<string, string> = {
  MovePurchasedItemsToPantry:
    'shows nothing until answered: the server picks the lines, and the pantry reads the rows',
};

const localFirst = () => {
  const authored = authoredMutations();
  return [...localFirstOperationNames()].filter(name => authored.has(name));
};

describe('local-first operations', () => {
  it('each has a local write, or a stated reason for having none', () => {
    const uncovered = localFirst()
      .filter(name => !LOCAL_WRITES[name] && !NO_LOCAL_WRITE[name])
      .sort();

    expect(uncovered).toEqual([]);
  });

  it('keeps the reasons honest', () => {
    const operations = new Set(localFirst());
    const stale = Object.keys(NO_LOCAL_WRITE).filter(
      name => !operations.has(name) || LOCAL_WRITES[name],
    );

    expect(stale).toEqual([]);
  });
});

const schema = buildSchema(
  fs.readFileSync(path.join(SRC, 'graphql/generated/schema.graphql'), 'utf8'),
);
const HELD_TYPES = new Set(
  REPLICA_SCOPES.flatMap(({ tables }) => tables.map(table => table.typename)),
);
/**
 * The entities a field answers with, through the result unions and payload
 * types that wrap them.
 */
function answeredEntities(type: GraphQLNamedType, depth = 0): string[] {
  if (depth > 3) return [];
  if (isUnionType(type)) {
    return type.getTypes().flatMap(member => answeredEntities(member, depth));
  }
  if (!isObjectType(type)) return [];
  const fields = type.getFields();
  if ('id' in fields) return [type.name];
  return Object.values(fields).flatMap(field =>
    answeredEntities(getNamedType(field.type), depth + 1),
  );
}

/** Writes answering with a held row they do not change, each with its reason. */
const ANSWERS_A_ROW_IT_LEAVES: Record<string, string> = {
  MarkHomeAsDefault:
    "the default home is the account's setting; the home's default pantry comes back for the caller to select",
};

/** Each write's held row types, by what its result answers with. */
const heldAnswers = () => {
  const mutation = schema.getMutationType();
  return Object.keys(LOCAL_WRITES).map(name => {
    const operation = authoredMutations().get(name);
    const [root] = operation?.selectionSet.selections ?? [];
    const field =
      root?.kind === 'Field'
        ? mutation?.getFields()[root.name.value]
        : undefined;
    const held = field
      ? [...new Set(answeredEntities(getNamedType(field.type)))].filter(type =>
          HELD_TYPES.has(type),
        )
      : [];
    return { name, held };
  });
};

describe('a write of a row the device holds', () => {
  it('is declared with the rows it changes (`defineRowWrite`)', () => {
    const undeclared = heldAnswers()
      .filter(
        ({ name, held }) =>
          held.length > 0 &&
          !ROW_MUTATORS[name] &&
          !ANSWERS_A_ROW_IT_LEAVES[name],
      )
      .map(({ name, held }) => `${name} (${held.join(', ')})`)
      .sort();

    expect(undeclared).toEqual([]);
  });

  it('keeps the reasons honest', () => {
    const answering = new Set(
      heldAnswers()
        .filter(({ name, held }) => held.length > 0 && !ROW_MUTATORS[name])
        .map(({ name }) => name),
    );
    const stale = Object.keys(ANSWERS_A_ROW_IT_LEAVES).filter(
      name => !answering.has(name),
    );

    expect(stale).toEqual([]);
  });
});

/** The inputs a binding's `send` takes, read from the send itself. */
type SendInputsOf<B> = B extends LocalWriteBinding<
  infer TData,
  infer TVariables extends OperationVariables,
  infer TInputs
>
  ? Parameters<
      ReturnType<typeof useLocalWrite<TData, TVariables, TInputs>>['send']
    >[1]
  : never;

type AddRowsSendInputs = SendInputsOf<typeof addItemToShoppingListWrite>;

// Each fails typecheck, not this test, the day the send stops checking inputs.
const refusesAMistypedInput: {
  listId: number;
  rows: [];
  now: string;
} extends AddRowsSendInputs
  ? false
  : true = true;
const refusesAMissingInput: undefined extends AddRowsSendInputs ? false : true =
  true;
const takesTheWritesInputs: {
  listId: string;
  rows: [];
  now: string;
} extends AddRowsSendInputs
  ? true
  : false = true;

describe('a local write is sent through its binding', () => {
  it('checks the inputs against the bound write', () => {
    expect([
      refusesAMistypedInput,
      refusesAMissingInput,
      takesTheWritesInputs,
    ]).toEqual([true, true, true]);
  });
});
