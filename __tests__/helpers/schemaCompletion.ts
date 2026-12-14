/**
 * A mocked answer completed from the SDL, for every fake server: the operation
 * runs against the mocked schema and what a test states is merged over it. It
 * loads in node with nothing React Native installed.
 */
import {
  addMocksToSchema,
  createMockStore,
  type IMocks,
  type IMockStore,
} from '@graphql-tools/mock';
import type { InMemoryCache } from '@apollo/client';
import type {
  DocumentNode,
  GraphQLFieldResolver,
  GraphQLResolveInfo,
  GraphQLSchema,
} from 'graphql';
import {
  buildASTSchema,
  defaultFieldResolver,
  executeSync,
  extendSchema,
  getNamedType,
  getOperationAST,
  getVariableValues,
  getNullableType,
  GraphQLNonNull,
  isAbstractType,
  isCompositeType,
  isEnumType,
  isInputObjectType,
  isListType,
  isNonNullType,
  isObjectType,
  parse,
  typeFromAST,
  type GraphQLInputType,
  type OperationDefinitionNode,
} from 'graphql';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeCache } from '#apollo/cache';
import { isRecord } from '#utils/isRecord';

/**
 * Every field optional, all the way down. The mock only has to state what the
 * test asserts on — schema completion supplies the rest — so requiring the full
 * `Unmasked<TData>` would be asking for payloads nobody needs to write. What
 * this DOES enforce is that whatever the test does write is real: a field name
 * that is not on the type, a `__typename` outside its union, an `ErrorCode`
 * that does not exist.
 *
 * `| null` on every property is deliberate and is NOT laxness about
 * nullability. The client runs `errorPolicy: 'all'` globally, so a field error
 * arrives as `null` in that field ALONGSIDE `errors` — even where the schema
 * says non-null. Tests for that path are testing something real, and a type
 * that forbade it would be describing a response the client can genuinely
 * receive as impossible.
 */
export type DeepPartial<T> = T extends (infer U)[]
  ? Array<DeepPartial<U>>
  : T extends object
  ? { [K in keyof T]?: DeepPartial<T[K]> | null }
  : T;

const SCHEMA_PATH = path.resolve(
  __dirname,
  '../../src/graphql/generated/schema.graphql',
);

// `buildASTSchema` rather than `makeExecutableSchema`: 4.6x cheaper on the
// 432KB codegen'd SDL, and its extra work is redundant here. The SDL is
// GENERATED — `npm run codegen` writes it and `npm run lint` already validates
// every operation against it — so re-validating it per Jest worker bought
// nothing and cost 103.6ms a file, newly imposed on the 109 files that use only
// `operationMocks` and never touched a schema before.
let cachedBaseSchema: GraphQLSchema | null = null;
export function getBaseSchema(): GraphQLSchema {
  if (cachedBaseSchema) return cachedBaseSchema;
  const sdl = fs.readFileSync(SCHEMA_PATH, 'utf8');
  cachedBaseSchema = buildASTSchema(parse(sdl), { assumeValidSDL: true });
  return cachedBaseSchema;
}

// Sensible scalar defaults — the schema mock library doesn't know about
// custom scalars unless we tell it.
// Unique within a test, identical between runs. A CONSTANT id would be
// deterministic but collapse every unpinned entity of a type onto the same
// cache key (`Type:mock-id`), so a three-item list would normalize to one
// record; graphql-tools' own default is a random UUID, which is unique but
// makes a failure impossible to reproduce.
//
// The counter is MODULE scope and monotonic. Resetting it per completion made
// ids unique only within one payload, so two mocks completed in the same test
// were issued the same sequence and their entities collided on one normalized
// key — the very collapse this counter exists to prevent, moved from within an
// operation to across two. Reproducibility comes from `resetMockedSchema()`
// instead, which the global `beforeEach` calls: every test starts from the same
// point with an empty store.
let mockIdCounter = 0;
function nextMockId() {
  mockIdCounter += 1;
  return `mock-id-${mockIdCounter}`;
}

export const DEFAULT_SCALAR_MOCKS: IMocks = {
  ID: () => nextMockId(),
  String: () => 'mock-string',
  Int: () => 1,
  Float: () => 1,
  Boolean: () => true,
  DateTime: () => '2025-01-01T00:00:00.000Z',
  LocalDate: () => '2025-01-01',
  Date: () => '2025-01-01',
  JSON: () => ({}),
  BigInt: () => '1',
  IPv4: () => '127.0.0.1',
  FlexibleQuantity: () => '1',
  EmailAddress: () => 'mock@example.com',
  URL: () => 'https://example.com/mock',
  TimeZone: () => 'UTC',
  CountryCode: () => 'US',
  CurrencyCode: () => 'USD',
  Upload: () => ({ uri: 'file://mock', type: 'image/png', name: 'mock.png' }),
  // The first member is APPLIED, which reads every mocked refusal as a write
  // that landed. A test of any other disposition states it.
  ErrorDisposition: () => 'FAIL',
};

/**
 * The mocked schema every default path shares.
 *
 * Built ONCE. Rebuilding it per served response cost 43.2ms a call — 19% of a
 * 50-file run — and bought nothing: the schema does not vary with the test.
 * What DOES vary is the store's contents, and `resetMockedSchema()` clears
 * those between tests, so sharing the schema costs no isolation.
 *
 * `mockGenerationBehavior: 'deterministic'` is what makes a completion
 * reproducible. Without it `takeOneOf` picks an enum member and an abstract
 * type's concrete member at random (`@graphql-tools/mock` utils.js), and 215 of
 * the schema's 238 operations completed differently on two identical runs — an
 * intermittent failure at a rate nobody measures. Deterministic takes the first
 * possible value, always.
 */
let sharedMockStore: IMockStore | null = null;
let sharedMockedSchema: GraphQLSchema | null = null;

export const seedRootOf = (typeName: string): string => `seed_${typeName}`;

/**
 * A root field per composite type, so a fragment can be completed: execution
 * needs a path to its type, and many types are reachable only through an input
 * the mocked schema cannot satisfy. Only completion selects these.
 */
function withSeedRoots(schema: GraphQLSchema): GraphQLSchema {
  const fields = Object.values(schema.getTypeMap())
    .filter(type => isCompositeType(type) && !type.name.startsWith('__'))
    .map(type => `${seedRootOf(type.name)}: ${type.name}`);
  return extendSchema(
    schema,
    parse(`extend type Query { ${fields.join(' ')} }`),
    { assumeValidSDL: true },
  );
}

export function getMockedSchema(): GraphQLSchema {
  if (sharedMockedSchema) return sharedMockedSchema;
  const baseSchema = withSeedRoots(getBaseSchema());
  sharedMockStore = createMockStore({
    schema: baseSchema,
    mocks: DEFAULT_SCALAR_MOCKS,
    mockGenerationBehavior: 'deterministic',
  });
  const schema = addMocksToSchema({
    schema: baseSchema,
    store: sharedMockStore,
  });
  installStatedShape(schema);
  sharedMockedSchema = schema;
  return schema;
}

/**
 * Empty the shared store and rewind issued identity. Called by the global
 * `beforeEach` in `__tests__/setup/globals.js`, so a test's completions are the
 * same whether it runs alone or after a hundred others.
 */
export function resetMockedSchema(): void {
  sharedMockStore?.reset();
  mockIdCounter = 0;
}

// Registered here, so every file that completes an answer resets the store
// and reports what its fixtures state wrongly, whichever helper it uses.
if (typeof beforeEach === 'function') {
  beforeEach(() => {
    resetMockedSchema();
    unknownFixtureKeys.length = 0;
    misrepresentedFixtureValues.length = 0;
    unsendableVariables.length = 0;
  });
  afterEach(throwOnUnknownFixtureKeys);
  afterEach(throwOnMisrepresentedFixtureValues);
  afterEach(throwOnUnsendableVariables);
  // A mock served after the file's last test has no `afterEach` left to read
  // what it recorded, and a dropped finding reads as a pass. A test that does
  // not await its own mutation is in exactly that position — the result lands
  // whenever, which is also why a finding can name a later test than the one
  // that caused it. The operation in the message is what locates it.
  afterAll(() => {
    throwOnUnknownFixtureKeys();
    throwOnMisrepresentedFixtureValues();
    throwOnUnsendableVariables();
  });
}

/** A mocked answer's `data`: an object, or null where the answer is null. */
export function answeredData(value: unknown): Record<string, unknown> | null {
  if (value === null || isRecord(value)) return value;
  throw new Error('A mocked answer states its data as an object or null');
}

// ---------------------------------------------------------------------------
// Schema completion for per-operation mocks
// ---------------------------------------------------------------------------
// A hand-written `data` payload states what the test cares about and silently
// omits the rest. Apollo then writes an INCOMPLETE record: one missing field
// makes the whole cache read incomplete and `useQuery` returns nothing, so the
// omission changes behaviour rather than merely adding console noise — and the
// warning that would say so is swallowed (see `__tests__/setup/globals.js`).
//
// So the payload is completed from the REAL SDL before it is served: execute
// the operation against the mocked schema, then merge the caller's data over
// the result. The test keeps stating only what it asserts on, and every other
// selected field is schema-shaped and present. Execution also validates the
// variables, which `variables: () => true` never did.
//
// If execution cannot produce a result (a local-only `@client` field, variables
// that do not satisfy the schema), the caller's data is served verbatim — the
// completion is an improvement, never a new way to fail.

/** What the caller's data states about the response's shape, by path. */
interface StatedShape {
  /** Every `__typename` the caller pinned, by the response path it sits at. */
  typenames: Map<string, string>;
  /** The length of every list the caller states, by its response path. */
  lengths: Map<string, number>;
}

/**
 * The path is what makes a pin local. Keying by TYPE alone could only say "this
 * union resolves to ValidationError" for the whole response, and all of the
 * schema's result unions carry the same error members: pinning one member for
 * one field forced it onto every other union field in the operation. Both are
 * positional questions, so the answer has to be positional too. List indices
 * are part of the path, and each stated list is executed at its stated length,
 * so two entries of one list can pin different members of one union.
 */
function collectStatedShape(
  value: unknown,
  fieldPath: string,
  out: StatedShape,
): void {
  if (Array.isArray(value)) {
    out.lengths.set(fieldPath, value.length);
    value.forEach((entry, index) =>
      collectStatedShape(entry, `${fieldPath}.${index}`, out),
    );
    return;
  }
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  if (fieldPath !== '' && typeof record.__typename === 'string') {
    out.typenames.set(fieldPath, record.__typename);
  }
  for (const [key, nested] of Object.entries(record)) {
    if (key === '__typename') continue;
    collectStatedShape(
      nested,
      fieldPath === '' ? key : `${fieldPath}.${key}`,
      out,
    );
  }
}

/** Where the stated shape travels: on the execution context, so the schema is shared. */
const STATED_SHAPE = Symbol.for('apolloMockProvider.statedShape');

type PinContext = { [STATED_SHAPE]?: StatedShape };

/** The response path of the field being resolved, list indices included. */
function responsePathKey(from: GraphQLResolveInfo['path']): string {
  const parts: string[] = [];
  for (let node: typeof from | undefined = from; node; node = node.prev) {
    parts.unshift(String(node.key));
  }
  return parts.join('.');
}

/**
 * Teach every abstract-typed and list field to honour the caller's shape for
 * its own position: a pinned member, and a list's stated length.
 *
 * `addMocksToSchema` resolves an abstract type by generating a value and
 * reading its `__typename` back (`typeResolver`), and the only hook it offers
 * is a zero-argument `mocks[UnionName]` — no position, no path. So the pin is
 * installed one level up, on the FIELD, where `info.path` is available. When
 * nothing is pinned for this position the original mock resolver runs and
 * `mockGenerationBehavior: 'deterministic'` picks the first possible type. A
 * list longer than the store generates repeats its last entry.
 */
function installStatedShape(schema: GraphQLSchema): void {
  for (const type of Object.values(schema.getTypeMap())) {
    if (!isObjectType(type)) continue;
    for (const field of Object.values(type.getFields())) {
      const named = getNamedType(field.type);
      const possible = isAbstractType(named)
        ? new Set(schema.getPossibleTypes(named).map(member => member.name))
        : null;
      const isList = isListType(getNullableType(field.type));
      if (!possible && !isList) continue;
      const generate = field.resolve ?? defaultFieldResolver;
      field.resolve = (source, args, context, info) => {
        const stated = (context as PinContext | undefined)?.[STATED_SHAPE];
        const key = responsePathKey(info.path);
        const pinnedAt = (at: string) => {
          const pinned = stated?.typenames.get(at);
          return pinned !== undefined && possible?.has(pinned)
            ? { __typename: pinned }
            : undefined;
        };
        if (!isList) {
          return pinnedAt(key) ?? generate(source, args, context, info);
        }
        const generated: unknown = generate(source, args, context, info);
        const length = stated?.lengths.get(key);
        if (!Array.isArray(generated) || length === undefined) return generated;
        return Array.from(
          { length },
          (_, index): unknown =>
            pinnedAt(`${key}.${index}`) ??
            generated[index] ??
            generated[generated.length - 1],
        );
      };
    }
  }
}

/** Paths where the caller stated something the operation cannot return. */
interface MergeReport {
  unknownKeys: string[];
  /** A seed's stated key stands: a cache test may select fields the SDL lacks. */
  keepUnknownKeys?: boolean;
}

/**
 * Collected during the test, thrown in `afterEach`.
 *
 * Completion runs inside MockLink's `result` callback, which MockLink invokes
 * from a `setTimeout` — a throw there escapes rxjs as an uncaught exception,
 * the mutation never settles, and the test fails as a timeout naming the wrong
 * thing (and with `forceExit` it can vanish entirely). So this takes the same
 * route the missing-field guard takes: collect without disturbing control flow,
 * report where it can fail the test that caused it.
 */
const unknownFixtureKeys: string[] = [];

function operationName(document: DocumentNode): string {
  const operation = document.definitions.find(
    (definition): definition is OperationDefinitionNode =>
      definition.kind === 'OperationDefinition',
  );
  return operation?.name?.value ?? 'an unnamed operation';
}

function reportUnknownFixtureKeys(
  document: DocumentNode,
  keys: string[],
): void {
  const name = operationName(document);
  for (const key of keys) unknownFixtureKeys.push(`${name}: ${key}`);
}

const unsendableVariables: string[] = [];

/**
 * Records variables the API refuses before it runs anything: it coerces them
 * against the schema, so an input field the schema lacks fails the request. As
 * the wire carries them: JSON drops an `undefined` key.
 */
export function checkSentVariables(
  document: DocumentNode,
  variables: Record<string, unknown>,
): void {
  const operation = getOperationAST(document);
  if (!operation) return;
  const { errors } = getVariableValues(
    getBaseSchema(),
    operation.variableDefinitions ?? [],
    JSON.parse(JSON.stringify(variables)),
  );
  for (const error of errors ?? []) {
    unsendableVariables.push(`${operationName(document)}: ${error.message}`);
  }
}

export function throwOnUnsendableVariables(): void {
  if (unsendableVariables.length === 0) return;
  const seen = [...new Set(unsendableVariables)];
  unsendableVariables.length = 0;
  throw new Error(
    'A request sent variables the API refuses:\n' +
      seen.map(issue => `  - ${issue}`).join('\n'),
  );
}

/**
 * Exported so the check's own ability to fail can be demonstrated. A guard that
 * has never been seen to fail is indistinguishable from one that cannot —
 * which is the defect class this whole change is about.
 */
export function throwOnUnknownFixtureKeys(): void {
  if (unknownFixtureKeys.length === 0) return;
  const seen = [...new Set(unknownFixtureKeys)];
  unknownFixtureKeys.length = 0;
  throw new Error(
    'Mocked response states fields the operation cannot return:\n' +
      seen.map(key => `  - ${key}`).join('\n') +
      '\n\nEither the operation does not select them, or the type does not ' +
      'have them. A fixture the schema cannot produce is a test of a system ' +
      'that does not exist.',
  );
}

// A key the operation CAN return, holding a value its type cannot: `'UNREAD'`
// for a `NotificationStatus`, whose members are `SENT`/`READ`/… The merge is
// data-shaped and never consults the field's type, so the value is served
// verbatim and normalized into the cache — where it collides with the correct
// value the hook writes locally. The two disagree about one field, so the
// assertion reads whichever landed last and the test turns on timing.
const misrepresentedFixtureValues: string[] = [];

/**
 * Execution serializes every leaf, and `serialize` is where a type rejects a
 * value it cannot represent — so graphql-js does the walking, and fragments,
 * unions, aliases and lists need no separate handling here.
 */
function collectMisrepresentedValues(
  document: DocumentNode,
  variableValues: Record<string, unknown>,
  merged: unknown,
): string[] {
  let executed;
  try {
    executed = executeSync({
      schema: getBaseSchema(),
      document,
      rootValue: merged,
      variableValues,
      fieldResolver: resolveByResponseKey,
    });
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const error of executed.errors ?? []) {
    if (!error.path) continue;
    // Absence is not misrepresentation. A key the caller wrote as `undefined`
    // is the established spelling of "the API omitted this", and an explicit
    // `null` on a non-null field is how a fixture models a response that
    // carries `errors` — or, for a mutation, `queueLink`'s offline null result.
    if (valueAtPath(merged, error.path) == null) continue;
    found.push(`${error.path.join('.')} — ${error.message}`);
  }
  return found;
}

// The payload is keyed by RESPONSE key, so an aliased field must be read by its
// alias — `defaultFieldResolver` reads by field NAME, which makes every alias
// look absent and reports its non-null parent instead.
const resolveByResponseKey: GraphQLFieldResolver<unknown, unknown> = (
  source,
  _args,
  _context,
  info,
) =>
  source && typeof source === 'object'
    ? (source as Record<string, unknown>)[String(info.path.key)]
    : undefined;

function valueAtPath(
  data: unknown,
  responsePath: readonly (string | number)[],
): unknown {
  let current: unknown = data;
  for (const key of responsePath) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

function reportMisrepresentedValues(
  document: DocumentNode,
  entries: string[],
): void {
  const name = operationName(document);
  for (const entry of entries)
    misrepresentedFixtureValues.push(`${name}: ${entry}`);
}

/** Exported for the same reason as {@link throwOnUnknownFixtureKeys}. */
export function throwOnMisrepresentedFixtureValues(): void {
  if (misrepresentedFixtureValues.length === 0) return;
  const seen = [...new Set(misrepresentedFixtureValues)];
  misrepresentedFixtureValues.length = 0;
  throw new Error(
    'Mocked response states values the schema cannot represent:\n' +
      seen.map(entry => `  - ${entry}`).join('\n') +
      '\n\nThe field exists and the operation selects it, but the type ' +
      'rejects this value. Read the enum members off ' +
      'src/graphql/generated/schema.graphql — a fixture the schema cannot ' +
      'produce is a test of a system that does not exist.',
  );
}

/** Generated identity, recognisable by construction. */
const GENERATED_ID = /^mock-id-\d+$/;

/**
 * Give a merged list entry its own identity.
 *
 * The generated list is always two entries long
 * (`@graphql-tools/mock` `randomListLength`), so a caller stating three or more
 * reused the template for the rest — and with it the template's generated id.
 * Rows 0 and 2 then normalize onto ONE record and the third entry's data is
 * lost: a fixture stating `['Alpha','Beta','Gamma']` read back
 * `['Alpha','Beta','Alpha']`.
 *
 * Only values the caller did NOT state are re-issued, so a pinned id survives.
 */
function reissueGeneratedIds(merged: unknown, stated: unknown): unknown {
  if (Array.isArray(merged)) {
    const statedList = Array.isArray(stated) ? stated : [];
    return merged.map((entry, index) =>
      reissueGeneratedIds(entry, statedList[index]),
    );
  }
  if (!merged || typeof merged !== 'object') return merged;
  const statedRecord =
    stated && typeof stated === 'object' && !Array.isArray(stated)
      ? (stated as Record<string, unknown>)
      : {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(
    merged as Record<string, unknown>,
  )) {
    if (key in statedRecord && typeof statedRecord[key] !== 'object') {
      out[key] = value;
    } else if (typeof value === 'string' && GENERATED_ID.test(value)) {
      out[key] = nextMockId();
    } else {
      out[key] = reissueGeneratedIds(value, statedRecord[key]);
    }
  }
  return out;
}

/**
 * Name what a stated row leaves unstated by its place in that row.
 *
 * `MockStore` generates a row per field and arguments, so a list and a read by
 * id are two rows until a fixture pins both to one id, and each keeps its own
 * nested rows. The later answer then points the row at another author, with
 * none of the fields the first read selected, and that read goes incomplete and
 * asks the network again. Only the runs `MockLink`'s random delay lands it last
 * show this. A server sends one author, so the name is the same in each answer.
 *
 * A row under no stated row keeps the counter: two reads may be two rows.
 */
function nameAfterStatedRow(value: unknown, place: string | null): unknown {
  if (Array.isArray(value)) {
    return value.map((entry, index) =>
      nameAfterStatedRow(entry, place && `${place}.${index}`),
    );
  }
  if (!value || typeof value !== 'object') return value;
  const named = (owner: string | null, key: string, field: unknown) =>
    owner && typeof field === 'string' && GENERATED_ID.test(field)
      ? `mock-id-of-${owner}.${key}`
      : field;
  const record = value as Record<string, unknown>;
  const id = named(place, 'id', record.id);
  const row =
    typeof record.__typename === 'string' &&
    typeof id === 'string' &&
    !GENERATED_ID.test(id)
      ? `${record.__typename}:${id}`
      : place;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(record)) {
    if (key === 'id') out[key] = id;
    else if (typeof field === 'string') out[key] = named(row, key, field);
    else out[key] = nameAfterStatedRow(field, row && `${row}.${key}`);
  }
  return out;
}

/** Caller data wins; anything it omits keeps the schema-generated value. */
function mergeOverSchema(
  base: unknown,
  override: unknown,
  fieldPath: string,
  report: MergeReport,
): unknown {
  // No override at this position at all — distinct from a key the caller wrote
  // as `undefined`, which the object branch below treats as a stated absence.
  if (override === undefined) return base;
  if (override === null || typeof override !== 'object') return override;
  if (Array.isArray(override)) {
    const template = Array.isArray(base) ? base : [];
    // A list longer than the store generates repeats an entry; each repeat
    // gets fresh ids, or the cache would merge its entries into one.
    const generatedBefore = new Set<string>();
    return override.map((entry, index) => {
      const generated: unknown = template[index];
      const signature = JSON.stringify(generated);
      const repeated = generatedBefore.has(signature);
      generatedBefore.add(signature);
      const merged = mergeOverSchema(generated, entry, fieldPath, report);
      return repeated ? reissueGeneratedIds(merged, entry) : merged;
    });
  }
  const baseRecord =
    base && typeof base === 'object' && !Array.isArray(base)
      ? (base as Record<string, unknown>)
      : undefined;
  const merged: Record<string, unknown> = { ...(baseRecord ?? {}) };
  // Only a COMPOSITE position can be checked for unknown keys. The client
  // transform puts `__typename` in every selection set, so its presence is what
  // separates an entity from a custom scalar whose value happens to be an
  // object — `JSON` and `Upload` both are, and descending into one would report
  // the payload's own keys as fields the operation cannot return.
  const checkable =
    baseRecord !== undefined &&
    (fieldPath === '' || '__typename' in baseRecord);
  for (const [key, value] of Object.entries(
    override as Record<string, unknown>,
  )) {
    // A fixture stating a key the operation cannot return describes a response
    // that can never arrive. Nothing else on the test fieldPath checks it, so it
    // survives as a test of a system that does not exist.
    if (
      checkable &&
      baseRecord &&
      key !== '__typename' &&
      !(key in baseRecord) &&
      !report.keepUnknownKeys
    ) {
      report.unknownKeys.push(fieldPath === '' ? key : `${fieldPath}.${key}`);
      continue;
    }
    // A key the caller WROTE as `undefined` is a stated absence — the natural
    // `DeepPartial` spelling of "the API omitted this", and the case a test
    // asserting `toBeUndefined()` is about. Serving the schema's invented value
    // for it asserted against data the test did not write. (Distinct from the
    // top-level short-circuit above, which means "no override at all here".)
    if (value === undefined) {
      delete merged[key];
      continue;
    }
    merged[key] = mergeOverSchema(
      merged[key],
      value,
      fieldPath === '' ? key : `${fieldPath}.${key}`,
      report,
    );
  }
  labelAsStated(merged, override as Record<string, unknown>);
  return merged;
}

/**
 * A unit stated by its symbol or name alone reads as an abbreviation reads in
 * English: its label is what was stated, singular and plural; an amount reads
 * its unit's. Left to the schema it would read "mock-string"; a test of a
 * localized label states the label itself.
 */
function labelAsStated(
  merged: Record<string, unknown>,
  stated: Record<string, unknown>,
): void {
  const unstated = (label: string) => label in merged && !(label in stated);
  const fillForms = (label: string, text: unknown) => {
    const forms = merged[label];
    if (typeof text !== 'string' || !unstated(label)) return;
    if (forms && typeof forms === 'object') {
      merged[label] = { ...forms, one: text, other: text };
    }
  };
  const { symbol, name, unit } = stated;
  if (typeof symbol === 'string' && unstated('localizedSymbol')) {
    merged.localizedSymbol = symbol;
  }
  fillForms('localizedSymbolForms', symbol);
  fillForms('localizedNameForms', name);
  // An amount or a reading: its own short form beside its unit.
  const unitSymbol =
    unit && typeof unit === 'object' && 'symbol' in unit ? unit.symbol : null;
  if (typeof unitSymbol === 'string' && unstated('localizedSymbol')) {
    merged.localizedSymbol = unitSymbol;
  }
}

// The client adds `__typename` to every selection set before it sends an
// operation; the raw generated document has it only where a `.graphql` file
// asked. Executing the untransformed document would omit the key field the
// cache normalizes by, so the transform runs here too.
let cachedTransformCache: InMemoryCache | null = null;
export function transformLikeTheClient(query: DocumentNode): DocumentNode {
  cachedTransformCache = cachedTransformCache ?? makeCache();
  return cachedTransformCache.transformDocument(query);
}

/**
 * A schema-valid value for one variable.
 *
 * Completion executes against a MOCKED schema, which ignores arguments
 * entirely — so the variables only have to satisfy validation, never carry
 * meaning. Only NON-NULL variables need a value; anything nullable may be
 * omitted.
 */
function placeholderForInput(type: GraphQLInputType): unknown {
  if (!isNonNullType(type)) return null;
  const inner = type.ofType;
  if (isListType(inner)) return [];
  if (isEnumType(inner)) return inner.getValues()[0]?.value ?? null;
  if (isInputObjectType(inner)) {
    // A @oneOf input takes exactly one key, and every key is nullable, so the
    // non-null pass below would build `{}`, which the schema refuses.
    if (inner.isOneOf) {
      const [first] = Object.values(inner.getFields());
      if (!first) return {};
      const required = isNonNullType(first.type)
        ? first.type
        : new GraphQLNonNull(first.type);
      return { [first.name]: placeholderForInput(required) };
    }
    const value: Record<string, unknown> = {};
    for (const field of Object.values(inner.getFields())) {
      if (isNonNullType(field.type) && field.defaultValue === undefined) {
        value[field.name] = placeholderForInput(field.type);
      }
    }
    return value;
  }
  const scalar = INPUT_SCALAR_PLACEHOLDERS[inner.name];
  if (typeof scalar === 'function') return (scalar as () => unknown)();
  return inner.name === 'Int' || inner.name === 'Float' ? 1 : 'mock-string';
}

// Input placeholders are the SAME every call, which the response mocks are not:
// `ID` there issues a fresh `mock-id-N` so two entities never collide on one
// cache key. Reusing that generator here made the variables differ between two
// completions of the same operation, and `MockStore` keys its generated values
// by field ARGUMENTS — so the second completion missed the cache, generated
// fresh entities, and the "byte-identical every run" promise failed for 179 of
// the 238 real operations. Variables only have to satisfy validation; a mocked
// schema ignores their values entirely.
const INPUT_SCALAR_PLACEHOLDERS: IMocks = {
  ...DEFAULT_SCALAR_MOCKS,
  ID: () => 'mock-input-id',
};

/**
 * Variables that satisfy the operation's own definitions, regardless of what
 * the hook under test happened to pass.
 *
 * Executing with the CALLER's variables sounds more faithful but is not: a
 * mocked schema ignores arguments, so the only thing the caller's variables can
 * do is fail validation — and a validation failure means completion silently
 * serves the hand-written payload, which is exactly the incomplete write this
 * mechanism exists to prevent. `usePantryItemMutations` was doing that: every
 * mock served three fields of a twenty-nine-field entity because the operation
 * takes `$input: DeletePantryItemInput!` and validation rejected the call.
 */
function schemaValidVariables(
  document: DocumentNode,
  schema: GraphQLSchema,
  caller: Record<string, unknown>,
): Record<string, unknown> {
  const operation = document.definitions.find(
    (definition): definition is OperationDefinitionNode =>
      definition.kind === 'OperationDefinition',
  );
  const variables: Record<string, unknown> = {};
  for (const definition of operation?.variableDefinitions ?? []) {
    const name = definition.variable.name.value;
    const type = typeFromAST(schema, definition.type);
    if (type) variables[name] = placeholderForInput(type as GraphQLInputType);
  }
  // The caller's values win where they exist, so a mock whose `data` is a
  // function of variables still sees what the hook actually sent.
  return { ...variables, ...caller };
}

export function completeFromSchema(
  query: DocumentNode,
  variables: Record<string, unknown>,
  overrideData: unknown,
  checkValues = true,
  checkKeys = true,
): unknown {
  const document = transformLikeTheClient(query);

  const stated: StatedShape = { typenames: new Map(), lengths: new Map() };
  collectStatedShape(overrideData, '', stated);
  const schema = getMockedSchema();
  const contextValue: PinContext = { [STATED_SHAPE]: stated };

  // Caller's variables first so a variables-dependent mock sees them; then the
  // schema-valid set alone, because a caller value that fails validation must
  // not cost the whole completion.
  for (const variableValues of [
    schemaValidVariables(document, getBaseSchema(), variables),
    schemaValidVariables(document, getBaseSchema(), {}),
  ]) {
    let executed;
    try {
      executed = executeSync({
        schema,
        document,
        variableValues,
        contextValue,
      });
    } catch {
      executed = undefined;
    }
    if (executed?.data) {
      const report: MergeReport = {
        unknownKeys: [],
        keepUnknownKeys: !checkKeys,
      };
      const merged = nameAfterStatedRow(
        mergeOverSchema(executed.data, overrideData, '', report),
        null,
      );
      if (report.unknownKeys.length > 0) {
        reportUnknownFixtureKeys(document, report.unknownKeys);
      }
      const misrepresented = checkValues
        ? collectMisrepresentedValues(document, variableValues, merged)
        : [];
      if (misrepresented.length > 0) {
        reportMisrepresentedValues(document, misrepresented);
      }
      return merged;
    }
  }
  return overrideData;
}

/**
 * One answer to `query`, completed from the SDL on every call, for a server
 * whose state moves between two requests with the same variables, which
 * `completeMockedResponse`'s memo would answer with the first. Such a server
 * states whole rows, so a field the document does not select is not an error:
 * the client writes only what its document selects.
 */
export function completeAnswer(
  query: DocumentNode,
  variables: Record<string, unknown>,
  data: unknown,
): Record<string, unknown> | null {
  return answeredData(completeFromSchema(query, variables, data, true, false));
}
