/**
 * Every mutation the app sends declares once what it does offline
 * (`docs/data-tiers-decision.md` § What works offline): a local write
 * (`defineRowWrite`), shown on the device's rows and queued, or an online one
 * (`defineOnlineWrite`), refused offline with what it needs. A local write is
 * one the API lets a client queue: its `offline-classes.json`, from the same
 * `@muzhaqi16/api-schema` version as the schema codegen reads, classes it
 * SAFE or REVIEW. An online write may be stricter than its class.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { buildSchema, Kind, type DocumentNode } from 'graphql';
import { LOCAL_WRITES } from '#apollo/pendingWrites/localWriteRegistry';
import { onlineWriteNeed } from '#apollo/pendingWrites/onlineWriteRegistry';
import { isOwnKey } from '#domain/isOwnKey';
import { MUTATION_DOCUMENTS } from '#graphql/generated/mutationDocuments.generated';

const ROOT = join(__dirname, '..', '..');

interface Declarations {
  local: (operationName: string) => boolean;
  online: (operationName: string) => boolean;
}

/** What is wrong with each mutation's declaration: none, or both kinds. */
function misdeclared(
  operationNames: readonly string[],
  { local, online }: Declarations,
): string[] {
  return operationNames.flatMap(name => {
    const isLocal = local(name);
    const isOnline = online(name);
    if (isLocal && isOnline) return [`${name} is declared local and online`];
    if (!isLocal && !isOnline) return [`${name} declares no offline class`];
    return [];
  });
}

const THE_APP: Declarations = {
  local: name => isOwnKey(LOCAL_WRITES, name),
  online: name => onlineWriteNeed(name) !== undefined,
};

const QUEUEABLE = new Set(['SAFE', 'REVIEW']);
const CLASSES = new Set([...QUEUEABLE, 'ONLINE_ONLY']);

interface Sent {
  operation: string;
  fields: readonly string[];
}

/** Each write the API does not class, and each local write it keeps online. */
function queuedAgainstTheApi(
  sent: readonly Sent[],
  isLocal: (operationName: string) => boolean,
  classOf: (field: string) => string | undefined,
): string[] {
  return sent.flatMap(({ operation, fields }) =>
    fields.flatMap(field => {
      const offlineClass = classOf(field);
      if (offlineClass === undefined) {
        return [`${operation} sends ${field}, which the API does not class`];
      }
      if (isLocal(operation) && !QUEUEABLE.has(offlineClass)) {
        return [`${operation} is a local write; the API keeps ${field} online`];
      }
      return [];
    }),
  );
}

const rootFields = (document: DocumentNode): string[] =>
  document.definitions.flatMap(definition =>
    definition.kind === Kind.OPERATION_DEFINITION
      ? definition.selectionSet.selections.flatMap(selection =>
          selection.kind === Kind.FIELD ? [selection.name.value] : [],
        )
      : [],
  );

function installedClasses(): ReadonlyMap<string, string> {
  const parsed: unknown = JSON.parse(
    readFileSync(
      join(ROOT, 'node_modules/@muzhaqi16/api-schema/offline-classes.json'),
      'utf8',
    ),
  );
  if (typeof parsed !== 'object' || parsed === null) return new Map();
  return new Map(
    Object.entries(parsed).flatMap(([field, value]: [string, unknown]) =>
      typeof value === 'string' && CLASSES.has(value) ? [[field, value]] : [],
    ),
  );
}

describe('every write declares its offline class', () => {
  it('declares each mutation once, as a local write or an online one', () => {
    expect(misdeclared(Object.keys(MUTATION_DOCUMENTS), THE_APP)).toEqual([]);
  });

  it.each([
    ['one declared nowhere', false, false, 'declares no offline class'],
    ['one declared both ways', true, true, 'is declared local and online'],
  ])('finds %s', (_, local, online, fault) => {
    expect(
      misdeclared(['AddThing'], { local: () => local, online: () => online }),
    ).toEqual([`AddThing ${fault}`]);
  });
});

describe('the API lets a client queue every local write', () => {
  const classes = installedClasses();

  it('classes every mutation of the schema codegen reads', () => {
    const mutation = buildSchema(
      readFileSync(join(ROOT, 'src/graphql/generated/schema.graphql'), 'utf8'),
    ).getMutationType();
    const unclassed = Object.keys(mutation?.getFields() ?? {}).filter(
      field => !classes.has(field),
    );
    expect(classes.size).toBeGreaterThan(0);
    expect(unclassed).toEqual([]);
  });

  it('marks no local write online-only', () => {
    const sent = Object.entries(MUTATION_DOCUMENTS).map(
      ([operation, document]) => ({
        operation,
        fields: rootFields(document()),
      }),
    );
    expect(
      queuedAgainstTheApi(sent, THE_APP.local, field => classes.get(field)),
    ).toEqual([]);
  });

  it.each([
    [
      'a local write the API keeps online',
      true,
      'ONLINE_ONLY',
      'is a local write; the API keeps addThing online',
    ],
    [
      'a write the API does not class',
      false,
      undefined,
      'sends addThing, which the API does not class',
    ],
  ])('finds %s', (_, local, offlineClass, fault) => {
    expect(
      queuedAgainstTheApi(
        [{ operation: 'AddThing', fields: ['addThing'] }],
        () => local,
        () => offlineClass,
      ),
    ).toEqual([`AddThing ${fault}`]);
  });

  it('lets an online write be stricter than its class', () => {
    expect(
      queuedAgainstTheApi(
        [{ operation: 'AddThing', fields: ['addThing'] }],
        () => false,
        () => 'SAFE',
      ),
    ).toEqual([]);
  });
});
