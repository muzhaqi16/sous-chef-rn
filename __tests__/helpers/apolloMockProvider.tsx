import React, { type ReactNode } from 'react';
import {
  render,
  renderHook,
  type RenderHookOptions,
  type RenderOptions,
} from '@testing-library/react-native';
import type {
  ApolloCache,
  ApolloClient,
  Cache,
  InMemoryCache,
} from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { gql, type OperationVariables } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { onCacheWrite } from '#apollo/utils/onCacheWrite';
import { isRecord } from '#utils/isRecord';
import { SchemaLink } from '@apollo/client/link/schema';
import { MockedProvider } from '@apollo/client/testing/react';
import { MockLink } from '@apollo/client/testing';
import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
// Re-export the non-deprecated mocked-response type so consumers can write
// `MockedResponse[]` without reaching into the `MockLink` namespace. The
// flat `MockedResponse` import from `@apollo/client/testing` is deprecated
// in Apollo Client 4.x.
export type MockedResponse<
  TData = Record<string, unknown>,
  TVariables extends Record<string, unknown> = Record<string, unknown>,
> = MockLink.MockedResponse<TData, TVariables>;

/**
 * A hand-built mock for ONE operation, typed by its own document:
 * `MockFor<typeof GetPantryDocument>`. Every field and `__typename` is checked
 * against codegen, while what the fixture omits is still completed from the SDL
 * — so a fixture keeps stating only what it asserts on. A bare `MockedResponse`
 * checks nothing, which is how a fixture naming a union member the schema
 * dropped kept compiling.
 */
/**
 * A piece of one operation's data, for a builder that returns part of a fixture
 * (an edge, a node). Same checking as {@link MockFor} — every field and
 * `__typename` is read off codegen — while what it omits is completed from the
 * SDL. Without it a builder's `__typename` widens to `string` and stops being
 * checked at all.
 */
export type MockPart<TData> = DeepPartial<TData>;

/**
 * The `data` a mock may supply for a document — its result type, deep-partial
 * and unmasked. Annotating a fixture with this narrows every `__typename` from
 * the document, so none of them needs `as const`, and a field the selection
 * gains that the fixture omits fails the build.
 */
export type MockDataFor<TDocument> = TDocument extends TypedDocumentNode<
  infer TData,
  infer TVariables
>
  ? TVariables extends OperationVariables
    ? DeepPartial<Unmasked<TData>>
    : never
  : never;

/**
 * The COMPLETE result a document reads, for a raw `cache.writeQuery`, which is
 * not completed from the SDL. A seed uses {@link seedQuery}, which is.
 */
export type QueryDataFor<TDocument> = TDocument extends TypedDocumentNode<
  infer TData,
  infer TVariables
>
  ? TVariables extends OperationVariables
    ? Unmasked<TData>
    : never
  : never;

export type MockFor<TDocument> = TDocument extends TypedDocumentNode<
  infer TData,
  infer TVariables
>
  ? TVariables extends OperationVariables
    ? MockLink.MockedResponse<DeepPartial<TData>, TVariables>
    : never
  : never;
import {
  addMocksToSchema,
  createMockStore,
  type IMocks,
  type IMockStore,
} from '@graphql-tools/mock';
import type { IResolvers } from '@graphql-tools/utils';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  attachReplicaForSeeds,
  holdScopes,
  landSeededRows,
  type CompleteRow,
  type SeedScope,
} from './listRowSeed';
import { ListFeedChangesDocument } from '#features/shoppingList/offline/listFeed.generated';
import { PantryReplicaChangesDocument } from '#features/pantry/offline/pantryReplica.generated';
import { HomeReplicaChangesDocument } from '#features/home/offline/homeReplica.generated';
import { UserFeedChangesDocument } from '#features/profile/offline/userFeed.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';

/**
 * Centralized Apollo testing helper. Every test mounts under Apollo's
 * `MockedProvider` from `@apollo/client/testing/react`.
 *
 * Two complementary mocking strategies:
 *
 * 1. **Schema-driven auto-mocks (default).** Builds an executable schema from
 *    `src/graphql/generated/schema.graphql`, runs it through
 *    `addMocksToSchema` (`@graphql-tools/mock` — referenced by Apollo's
 *    testing docs), and feeds the result into `MockedProvider` via its
 *    `link` prop using `SchemaLink`. Any query the hook fires returns
 *    schema-shaped data automatically; tests only override the fields they
 *    care about via the `mocks` resolver map.
 *
 * 2. **Per-operation mocks.** For tests that need exact responses (e.g. to
 *    assert a mutation was called with specific variables, or to simulate an
 *    error path), pass `operationMocks` — these are forwarded to
 *    `MockedProvider`'s `mocks` prop and matched on `{ query, variables }`.
 *
 * Use one or the other depending on what the test needs to assert.
 */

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
function getBaseSchema(): GraphQLSchema {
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

const DEFAULT_SCALAR_MOCKS: IMocks = {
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

interface SharedApolloTestOptions {
  /**
   * Pre-seeded `InMemoryCache` (typically built via `seedCache(entries)`).
   * Use when the hook reads via `useApolloClient().cache.readFragment(...)`
   * — without a seed, those reads return `null` and the hook bails out.
   */
  cache?: InMemoryCache;
}

/** Per-operation request/response pairs, matched on `{ query, variables }`. */
interface OperationMockOptions extends SharedApolloTestOptions {
  operationMocks: ReadonlyArray<MockedResponse>;
  /** Links of the production chain to run ahead of the mocks. */
  links?: ReadonlyArray<ApolloLink>;
  mocks?: never;
  resolvers?: never;
}

/** Schema-driven auto-mocks: everything resolves to schema-shaped data. */
interface SchemaMockOptions extends SharedApolloTestOptions {
  /**
   * Type/field resolver map fed to `addMocksToSchema`. Anything you don't
   * specify is filled in by the schema with sensible scalar defaults.
   *
   * @example
   * mocks: { Query: () => ({ me: { id: 'u1', email: 'a@b.com' } }) }
   */
  mocks?: IMocks;
  /**
   * Custom resolvers fed to `addMocksToSchema`. Use when you need access to
   * the mock store (e.g. to wire mutation responses back into reads).
   */
  resolvers?: (store: IMockStore) => Partial<IResolvers>;
  operationMocks?: never;
  links?: never;
}

/**
 * The two mocking strategies are mutually exclusive BY TYPE, because combining
 * them silently discarded one: `operationMocks` won and `mocks`/`resolvers`
 * were dropped, `showWarnings={false}` hid the unanswered operation, and
 * `errorPolicy: 'all'` routed the failure into an `error` field no test reads.
 * A suite could pass with its hook running on defaults and nothing said so.
 */
export type ApolloTestOptions = OperationMockOptions | SchemaMockOptions;

/** The same options after the union has been narrowed away for destructuring. */
interface ResolvedApolloTestOptions extends SharedApolloTestOptions {
  operationMocks?: ReadonlyArray<MockedResponse>;
  links?: ReadonlyArray<ApolloLink>;
  mocks?: IMocks;
  resolvers?: (store: IMockStore) => Partial<IResolvers>;
}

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

const seedRootOf = (typeName: string): string => `seed_${typeName}`;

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

function getMockedSchema(): GraphQLSchema {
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

// Registered from the helper rather than the global setup so only the files
// that actually use it pay for loading it — `makeCache` and the SDL are not
// cheap, and 500 suites never touch either.
if (typeof beforeEach === 'function') {
  beforeEach(() => {
    resetMockedSchema();
    unknownFixtureKeys.length = 0;
    misrepresentedFixtureValues.length = 0;
    // After the global setup's `beforeEach`, which installs an empty set: a
    // file that never imports this helper keeps that empty one, and a file that
    // does keeps its own — including anything registered at module scope.
    publishPartialFieldExemptions();
  });
  afterEach(throwOnUnknownFixtureKeys);
  afterEach(throwOnMisrepresentedFixtureValues);
  afterEach(releasePendingWrites);
  // A mock served after the file's last test has no `afterEach` left to read
  // what it recorded, and a dropped finding reads as a pass. A test that does
  // not await its own mutation is in exactly that position — the result lands
  // whenever, which is also why a finding can name a later test than the one
  // that caused it. The operation in the message is what locates it.
  afterAll(() => {
    throwOnUnknownFixtureKeys();
    throwOnMisrepresentedFixtureValues();
  });
}

function buildSchemaLink(
  options: Pick<ApolloTestOptions, 'mocks' | 'resolvers'>,
) {
  // A caller-supplied `mocks` or `resolvers` map changes what the schema
  // generates, and `resolvers` can WRITE to the store — so those get their own
  // instance. 191 of 204 wrapper builds pass neither and share the one above.
  if (!options.mocks && !options.resolvers) {
    return new SchemaLink({ schema: getMockedSchema() });
  }
  const mockedSchema = addMocksToSchema({
    schema: getBaseSchema(),
    mocks: { ...DEFAULT_SCALAR_MOCKS, ...options.mocks },
    mockGenerationBehavior: 'deterministic',
    resolvers: options.resolvers,
  });
  return new SchemaLink({ schema: mockedSchema });
}

/**
 * Build a wrapper component that mounts children under `MockedProvider`.
 *
 * - With only `mocks` / `resolvers`: schema-driven auto-mocks (everything
 *   resolves to schema-default data unless you override).
 * - With `operationMocks`: per-operation `MockedProvider` mocks.
 * - Don't combine both at once — pick the strategy your test needs.
 */
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';

// The app's own defaults, not a near-copy. This was a hand-maintained
// duplicate that had already drifted from `client.ts` (no `returnPartialData`),
// which meant tests exercised a client that behaved differently from the app.
const TEST_DEFAULT_OPTIONS = APOLLO_DEFAULT_OPTIONS;

/**
 * Mocks marked deliberately incomplete. Held in a WeakSet rather than as a
 * property so nothing is attached to the object Apollo receives.
 */
const partiallyMockedResponses = new WeakSet<object>();

function markPartial(mock: object): void {
  partiallyMockedResponses.add(mock);
}

function isPartial(mock: MockedResponse): boolean {
  return partiallyMockedResponses.has(mock);
}

/** The operation `holdingLink` is handing to the mocks, while they match it. */
let matching: object | null = null;
/** Each operation a held mock matched, and the release its answer waits for. */
const heldAnswers = new WeakMap<object, Promise<void>>();

/**
 * Hands every operation to the mocks at once, so it is recorded and matched,
 * and holds the answer to one a held mock matched until the test releases it.
 */
function holdingLink(): ApolloLink {
  return new ApolloLink((operation, forward) => {
    // MockLink matches inside `request`, so a held mock claims it here.
    matching = operation;
    let answers;
    try {
      answers = forward(operation);
    } finally {
      matching = null;
    }
    const released = heldAnswers.get(operation);
    if (!released) return answers;
    return new Observable(observer => {
      let open = false;
      const waiting: Array<() => void> = [];
      const deliver = (event: () => void) => {
        if (open) event();
        else waiting.push(event);
      };
      const subscription = answers.subscribe({
        next: value => deliver(() => observer.next(value)),
        error: (error: unknown) => deliver(() => observer.error(error)),
        complete: () => deliver(() => observer.complete()),
      });
      void released.then(() => {
        open = true;
        waiting.splice(0).forEach(event => event());
      });
      return () => subscription.unsubscribe();
    });
  });
}

/** The mocks as a link, honouring held ones; for a test that builds its own client too. */
export function testMockLink(
  responses: ReadonlyArray<MockedResponse>,
  options?: MockLink.Options,
): ApolloLink {
  return ApolloLink.from([holdingLink(), new MockLink(responses, options)]);
}

const futureValueMocks = new WeakSet<object>();

/**
 * Mark a mock that deliberately states a value the CURRENT schema cannot
 * represent. The only honest use is a client branch reached only by a value the
 * API has not added yet — `errorService` falling back to the caller's copy for
 * an unmapped `ErrorCode`, when every member the schema has today is mapped.
 * Never for a value that is simply wrong: that is the defect the check exists
 * for. Completion still runs; only the value check is waived.
 */
export function statesFutureSchemaValues<T extends object>(mock: T): T {
  futureValueMocks.add(mock);
  return mock;
}

function statesFutureValues(mock: MockedResponse): boolean {
  return futureValueMocks.has(mock);
}

/** `Type.field` pairs a deliberately-partial mock leaves the cache without. */
type FieldExemptions = Set<string>;

/**
 * Tell the missing-field guard exactly which fields this mock omits.
 *
 * The previous opt-out was a whole-test boolean that made
 * `__tests__/setup/globals.js` discard EVERY collected diagnostic — one
 * deliberately-partial mock switched the guard off for every other mock, every
 * `writeFragment` and every subscription write in that test. Measured across
 * the suite, two tests opting out for one field each were silencing 27
 * diagnostics spread over six types.
 *
 * The pairs are derived by completing the mock and diffing: whatever the
 * operation selects that the fixture does not state is precisely what the write
 * will be missing, and nothing else is excused.
 */
function registerPartialFieldExemptions(mock: MockedResponse): void {
  if (!('result' in mock) || mock.result === undefined) return;
  let stated: unknown;
  try {
    const resolved =
      typeof mock.result === 'function' ? mock.result({}) : mock.result;
    if (!resolved || !('data' in resolved)) return;
    stated = resolved.data;
  } catch {
    return;
  }
  if (stated === undefined || stated === null) return;

  let full: unknown;
  try {
    full = completeFromSchema(mock.request.query, {}, stated, false);
  } catch {
    return;
  }

  collectOmittedFields(full, stated, partialFieldExemptions);
  publishPartialFieldExemptions();
}

/**
 * Owned HERE, not on `globalThis`, and re-published every `beforeEach`.
 *
 * A wrapper hoisted to module scope or `beforeAll` — the pattern
 * `AddMealSheet.test.tsx:145` already uses — registers its opt-in BEFORE the
 * first test runs. Letting the global setup own the set meant its `beforeEach`
 * replaced it and the opt-in was gone before anything could consume it: the
 * option type-checked, read as an opt-out, and did nothing. The set lives with
 * the module (one per test file, since Jest resets the registry per file) and
 * is re-published after the global setup has installed its empty one.
 */
const partialFieldExemptions: FieldExemptions = new Set<string>();

function publishPartialFieldExemptions(): void {
  (
    globalThis as { __apolloPartialFieldExemptions?: FieldExemptions }
  ).__apolloPartialFieldExemptions = partialFieldExemptions;
}

/** Every `Type.field` the completed shape has and the fixture does not state. */
function collectOmittedFields(
  full: unknown,
  stated: unknown,
  out: FieldExemptions,
): void {
  if (Array.isArray(full)) {
    const statedList = Array.isArray(stated) ? stated : [];
    full.forEach((entry, index) =>
      collectOmittedFields(entry, statedList[index], out),
    );
    return;
  }
  if (!full || typeof full !== 'object') return;
  const fullRecord = full as Record<string, unknown>;
  const statedRecord =
    stated && typeof stated === 'object' && !Array.isArray(stated)
      ? (stated as Record<string, unknown>)
      : {};
  const typename =
    typeof fullRecord.__typename === 'string'
      ? fullRecord.__typename
      : undefined;
  for (const [key, value] of Object.entries(fullRecord)) {
    if (key === '__typename') continue;
    if (!(key in statedRecord)) {
      if (typename !== undefined) out.add(`${typename}.${key}`);
      continue;
    }
    collectOmittedFields(value, statedRecord[key], out);
  }
}

/**
 * Serve a per-operation mock's `result` completed from the real SDL. `error`
 * mocks, mocks with no result, and mocks marked partial pass through untouched.
 */
/**
 * Stable regardless of the caller's key order, so the memo below hits.
 *
 * Sorted RECURSIVELY, and deliberately not via `JSON.stringify`'s second
 * argument: that parameter is an allowlist applied at every depth, so
 * `JSON.stringify(vars, Object.keys(vars).sort())` serializes
 * `{ input: { items: [...] } }` as `{"input":{}}` — every call with a nested
 * variable collides on one key. Two concurrent adds then shared one completed
 * response and the second adopted the first's id.
 */
function variablesKey(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(variablesKey).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map(key => `${JSON.stringify(key)}:${variablesKey(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

export function completeMockedResponse(mock: MockedResponse): MockedResponse {
  if (isPartial(mock)) return mock;
  if (!('result' in mock) || mock.result === undefined) return mock;
  const { result } = mock;
  // Completion is per INVOCATION because it needs the variables the operation
  // actually fired with — but a mock's default `maxUsageCount` is unbounded and
  // a hook commonly refires the same operation with the same variables. Over a
  // 50-file sample that was 249 completion executions for 122 distinct
  // (operation, variables) pairs: 51% pure repeat work, at 43ms a call.
  //
  // Memoizing rather than capping `maxUsageCount`, because a cap changes what
  // the mock DOES — a hook that fires once more than the cap stops being
  // answered — while a memo changes only what it costs. Sound now that
  // completion is deterministic: the same inputs could not produce a different
  // result anyway. `recordMock` records variables in `request.variables`, not
  // here, so nothing observable is skipped on a hit. A result function can
  // answer the same variables differently over a test, so its data is part of
  // the key.
  const memo = new Map<string, unknown>();
  return {
    ...mock,
    result: (vars: Record<string, unknown>) => {
      const resolved = typeof result === 'function' ? result(vars) : result;
      if (!resolved || !('data' in resolved) || resolved.data === undefined) {
        return resolved;
      }
      const key = `${variablesKey(vars)}|${JSON.stringify(resolved.data)}`;
      if (!memo.has(key)) {
        memo.set(
          key,
          completeFromSchema(
            mock.request.query,
            vars,
            resolved.data,
            !statesFutureValues(mock),
          ),
        );
      }
      return { ...resolved, data: memo.get(key) };
    },
  } as MockedResponse;
}

const rebuilt = new WeakSet<InMemoryCache>();
const heldByThisTest = new Set<InMemoryCache>();

/**
 * A write a test leaves pending owes a rebuild on a timer, which would run its
 * `apply` inside the next test, over that test's mocks.
 */
function releasePendingWrites(): void {
  heldByThisTest.forEach(cache => pendingWritesOf(cache).clear());
  heldByThisTest.clear();
}

/** The rebuild `createApolloClient` wires, so a pending write lies over what lands under it. */
function rebuildOverServerWrites(cache: InMemoryCache): void {
  heldByThisTest.add(cache);
  if (rebuilt.has(cache)) return;
  rebuilt.add(cache);
  const pending = pendingWritesOf(cache);
  onCacheWrite(cache, () => {
    if (!pending.isApplying) pending.scheduleRebuild();
  });
}

/**
 * The mocks as a client serves them. Completion is applied HERE rather than
 * only in `recordMock`, so a plain `{ request, result }` literal gets it too —
 * the literal form is the one most likely to be written by hand and to omit a
 * field. A test that opted into partial data writes incomplete records by
 * definition, so the missing-field guard in `__tests__/setup/globals.js` is
 * told which FIELDS that covers, and excuses those and nothing else.
 *
 * Schema drift is checked HERE, synchronously, before anything mounts. Raised
 * from inside the `result` callback it was thrown from MockLink's `setTimeout`,
 * where it escapes rxjs as an uncaught exception: the test failed as a 5s
 * `waitFor` timeout with the real message relegated to a secondary trace.
 */
export function servedMocks(
  operationMocks: readonly MockedResponse[],
): MockedResponse[] {
  for (const mock of operationMocks) {
    if (isPartial(mock)) registerPartialFieldExemptions(mock);
  }
  for (const mock of operationMocks) {
    assertDocumentMatchesSchema(mock.request.query);
  }
  return operationMocks.map(completeMockedResponse);
}

export function createApolloTestWrapper(options: ApolloTestOptions = {}) {
  const {
    operationMocks,
    links = [],
    mocks,
    resolvers,
    cache: providedCache,
  } = options as ResolvedApolloTestOptions;
  // The type union above makes this unreachable from TypeScript; the throw is
  // for a JavaScript caller and for an object assembled at runtime. Precedence
  // would discard the loser in silence, which is how a live suite came to run
  // its hook on defaults with all sixteen tests passing.
  if (operationMocks !== undefined && (mocks || resolvers)) {
    throw new Error(
      'Pass either `operationMocks` or `mocks`/`resolvers`, not both — the ' +
        'two mocking strategies cannot be combined, and combining them used ' +
        'to discard the second silently.',
    );
  }
  // The PRODUCTION cache, not a bare one. `makeCache()` carries 16
  // `typePolicies` — 15 merge functions, 6 read functions, 9 merge directives
  // and the generated `possibleTypes` — and those decide what a write leaves
  // behind and what a read returns. A bare `InMemoryCache` was the default here for a long time,
  // so 143 files tested the app against an engine it does not run: rules that
  // were not loaded could not be tested, and one screen test learned the wrong
  // behaviour outright (no `possibleTypes` meant `... on Error` did not match,
  // `code` was dropped, and the test asserted generic copy a user never sees).
  //
  // A suite that genuinely wants a reduced cache passes its own through
  // `cache` — the escape hatch is the parameter, not the default.
  // Guarded by `__tests__/apollo/testCacheIsTheProductionCache.test.ts`.
  const cache = providedCache ?? makeCache();
  rebuildOverServerWrites(cache);
  // A suite holding lists in the replica shows its writes there, as launch does.
  attachReplicaForSeeds(cache);

  // An EMPTY array is still a choice of strategy: it says "no per-operation
  // mocks", not "answer everything from the schema". Falling through hands 14
  // sites a link that answers every operation with generated data and writes it
  // into the cache, possibly after teardown.
  if (operationMocks !== undefined) {
    const link = ApolloLink.from([
      ...links,
      testMockLink(servedMocks(operationMocks), { showWarnings: false }),
    ]);
    return function Wrapper({ children }: { children: ReactNode }) {
      return (
        <MockedProvider
          link={link}
          cache={cache}
          defaultOptions={TEST_DEFAULT_OPTIONS}
        >
          {children as React.ReactElement}
        </MockedProvider>
      );
    };
  }

  const link = buildSchemaLink({ mocks, resolvers });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MockedProvider
        link={link}
        cache={cache}
        showWarnings={false}
        defaultOptions={TEST_DEFAULT_OPTIONS}
      >
        {children as React.ReactElement}
      </MockedProvider>
    );
  };
}

/**
 * `renderHook` that auto-wraps with the Apollo test provider.
 *
 * @example
 * const { result } = renderHookWithApollo(
 *   () => useGetMe(),
 *   { mocks: { Query: () => ({ me: { id: 'u1' } }) } },
 * );
 */
export function renderHookWithApollo<TResult, TProps>(
  callback: (props: TProps) => TResult,
  options: ApolloTestOptions & Omit<RenderHookOptions<TProps>, 'wrapper'> = {},
) {
  const { mocks, resolvers, operationMocks, links, cache, ...rest } =
    options as ResolvedApolloTestOptions &
      Omit<RenderHookOptions<TProps>, 'wrapper'>;
  return renderHook(callback, {
    wrapper: createApolloTestWrapper({
      mocks,
      resolvers,
      operationMocks,
      links,
      cache,
    } as ApolloTestOptions),
    ...rest,
  });
}

/**
 * `render` that auto-wraps with the Apollo test provider.
 */
/** Hands the provider's client out as it renders. */
function ClientProbe({
  onClient,
}: {
  onClient: (client: ApolloClient) => void;
}) {
  onClient(useApolloClient());
  return null;
}

/**
 * `render` wrapped in the Apollo test provider. Its `client` lets a test await
 * a read in flight: `client.query` joins it.
 */
export function renderWithApollo(
  ui: React.ReactElement,
  options: ApolloTestOptions & Omit<RenderOptions, 'wrapper'> = {},
) {
  const { mocks, resolvers, operationMocks, links, cache, ...rest } =
    options as ResolvedApolloTestOptions & Omit<RenderOptions, 'wrapper'>;
  const Provider = createApolloTestWrapper({
    mocks,
    resolvers,
    operationMocks,
    links,
    cache,
  } as ApolloTestOptions);
  const probe: { client?: ApolloClient } = {};
  const capture = (client: ApolloClient) => {
    probe.client = client;
  };
  const rendered = render(ui, {
    wrapper: ({ children }: { children: ReactNode }) => (
      // MockedProvider renders one element and nothing else.
      <Provider>
        <>
          <ClientProbe onClient={capture} />
          {children}
        </>
      </Provider>
    ),
    ...rest,
  });
  const { client } = probe;
  if (!client) throw new Error('renderWithApollo: the provider never mounted');
  return { ...rendered, client };
}

import type {
  DocumentNode,
  GraphQLFieldResolver,
  GraphQLResolveInfo,
  GraphQLSchema,
} from 'graphql';
import { typeFromAST } from 'graphql';
import {
  buildASTSchema,
  extendSchema,
  isCompositeType,
  Kind,
  defaultFieldResolver,
  executeSync,
  parse,
  getNamedType,
  GraphQLNonNull,
  isAbstractType,
  isEnumType,
  isInputObjectType,
  isListType,
  isNonNullType,
  isObjectType,
  getNullableType,
  specifiedRules,
  validate,
  KnownDirectivesRule,
  NoUnusedVariablesRule,
  type FragmentDefinitionNode,
  type GraphQLInputType,
  type OperationDefinitionNode,
} from 'graphql';
import type { FragmentType, Unmasked } from '@apollo/client/masking';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';

/**
 * Brand a plain data fixture as `FragmentType<typeof SomeFragmentDoc>` so it
 * can be passed to component props that expect an opaque fragment ref.
 *
 * At runtime `useFragment` only reads `__typename` + key fields from the ref
 * (via `cache.identify`), so any object with those fields works. This helper
 * exists purely to satisfy the type system without `as never` or
 * `as unknown as X`.
 *
 * @example
 *   const item = buildItem();
 *   <PantryItemCard pantryItemRef={toFragmentRef<typeof PantryItemCard_PantryItemFragmentDoc>(item)} />
 */
export function toFragmentRef<TDoc extends TypedDocumentNode>(
  data: Record<string, unknown> & { __typename: string; id: string },
): FragmentType<TDoc> {
  return data as FragmentType<TDoc>;
}

export interface RecordedMock {
  /**
   * MockedResponse to feed into `operationMocks`. Deliberately the loose form:
   * `data` is a `DeepPartial` that schema completion fills in before it is
   * served, so a `MockedResponse<TData>` here would be claiming a completeness
   * the object does not yet have — and `operationMocks` takes the loose form.
   */
  mock: MockedResponse;
  /** Variables observed for each invocation, in order. */
  fired: Array<Record<string, unknown>>;
  /** Answers a `held` mock's requests, those made and those to come; a no-op otherwise. */
  release: () => void;
}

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
type DeepPartial<T> = T extends (infer U)[]
  ? Array<DeepPartial<U>>
  : T extends object
  ? { [K in keyof T]?: DeepPartial<T[K]> | null }
  : T;

export interface RecordMockOptions<TData = Record<string, unknown>> {
  /**
   * Static response data. Not a union with the function form: a union target
   * stops TypeScript contextually typing the literal, so every nested
   * `__typename` widens to `string` and each one needs an assertion. Pass
   * `dataFor` when the response depends on the variables.
   */
  data?: DeepPartial<Unmasked<TData>>;
  /** Response data as a function of the variables the operation fired with. */
  dataFor?: (vars: Record<string, unknown>) => DeepPartial<Unmasked<TData>>;
  /** Simulate a network error instead of returning data. */
  error?: Error;
  /**
   * Answer nothing until the returned `release()`: the request is recorded at
   * once, so a test can assert what stands while it is in flight, however
   * slow the runner.
   */
  held?: boolean;
  /** Cap on how many times this mock can match. Default: unbounded. */
  maxUsageCount?: number;
  /** Answers only the requests whose variables this accepts. Default: every one. */
  match?: (vars: Record<string, unknown>) => boolean;
  /**
   * Serve `data` exactly as written, without completing it from the SDL.
   * Only for a test whose SUBJECT is incomplete data — one asserting that a
   * field the API omitted stays undefined, or that a partial cached fragment
   * is dropped. Completion would erase the very thing under test. Anywhere
   * else an incomplete payload is a defect, so leave this off.
   */
  partial?: boolean;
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
function transformLikeTheClient(query: DocumentNode): DocumentNode {
  cachedTransformCache = cachedTransformCache ?? makeCache();
  return cachedTransformCache.transformDocument(query);
}

// Two things can go wrong, and they mean opposite things.
//
// The DOCUMENT not matching the schema is drift: the operation selects
// something the API does not offer, so every mock feeding it is describing a
// response that can never arrive. That is thrown, loudly — falling back would
// restore exactly the silence this whole mechanism exists to remove. (`npm run
// lint` catches it earlier via `@graphql-eslint/fields-on-correct-type`; this
// is the backstop for a document that never reaches that rule.)
//
// The VARIABLES not satisfying the schema is the test's own business —
// `variables: () => true` is the established idiom here and plenty of suites
// pass a partial input on purpose. Those fall back to the caller's data
// unchanged, exactly as before this helper existed.
const schemaCheckedDocuments = new WeakSet<DocumentNode>();

// The document is validated in the form the CLIENT sends, so the two rules that
// only make sense before the link chain runs are dropped. `@connection`,
// `@nonreactive` and `@unmask` are all removed by Apollo before an operation
// goes out; validating them as unknown directives would hard-fail every mock
// for a paginated document with advice — "run `npm run codegen`" — that cannot
// resolve it. An unused variable is likewise the caller's business.
const MOCK_VALIDATION_RULES = specifiedRules.filter(
  rule => rule !== KnownDirectivesRule && rule !== NoUnusedVariablesRule,
);

export function assertDocumentMatchesSchema(query: DocumentNode) {
  if (schemaCheckedDocuments.has(query)) return;
  const document = transformLikeTheClient(query);
  const errors = validate(getBaseSchema(), document, MOCK_VALIDATION_RULES);
  if (errors.length > 0) {
    throw new Error(
      'Mocked operation does not match src/graphql/generated/schema.graphql:\n' +
        errors.map(error => `  - ${error.message}`).join('\n') +
        '\n\nThe .graphql document selects something the schema no longer ' +
        'offers. Run `npm run codegen` and update the document — ' +
        '`npm run lint` checks the same thing.',
    );
  }
  schemaCheckedDocuments.add(query);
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

function completeFromSchema(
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
): unknown {
  return completeFromSchema(query, variables, data, true, false);
}

/**
 * Build a `MockedResponse` that records every invocation's variables. Use to
 * replace the legacy `mockMutation.toHaveBeenCalledWith({ variables: ... })`
 * pattern: pass `mock` to `operationMocks`, then assert on `fired`.
 *
 * @example
 *   const update = recordMock(UpdateShoppingListItemDocument, {
 *     data: { updateShoppingListItem: { __typename: 'Payload', success: true } },
 *   });
 *
 *   const { result } = renderHookWithApollo(
 *     () => useUpdateShoppingItem({ listId: 'l1', refetch }),
 *     { operationMocks: [update.mock] },
 *   );
 *
 *   await act(async () => {
 *     await result.current.updateItem('item-1', { quantity: 5 });
 *   });
 *
 *   expect(update.fired).toContainEqual({ id: 'item-1', input: { quantity: 5 } });
 */
export function recordMock<
  TData,
  TVariables extends OperationVariables = OperationVariables,
>(
  query: TypedDocumentNode<TData, TVariables>,
  options: RecordMockOptions<TData> = {},
): RecordedMock {
  const fired: Array<Record<string, unknown>> = [];
  const { data, dataFor, error, held, maxUsageCount, match, partial } = options;

  // Completion happens per invocation because it needs the variables the
  // operation actually fired with, so `result` is a function even when the
  // caller passed a static object.
  // Completion is NOT applied here — `createApolloTestWrapper` does it for
  // every mock it serves, so there is one place that decides. `partial` only
  // records the caller's intent for that single place to honour.
  const result = dataFor
    ? (vars: Record<string, unknown>) => ({ data: dataFor(vars) })
    : data
    ? { data }
    : undefined;

  const recorded: MockedResponse = {
    request: {
      query,
      variables: vars => {
        if (match && !match(vars)) return false;
        fired.push(vars);
        return true;
      },
    },
    maxUsageCount: maxUsageCount ?? Number.POSITIVE_INFINITY,
    ...(error ? { error } : { result: result as MockedResponse['result'] }),
  };

  const { mock, release } = held
    ? holdMock(recorded)
    : { mock: recorded, release: () => {} };
  if (partial) markPartial(mock);
  return { fired, mock, release };
}

/**
 * A hand-built mock whose answers wait for `release()`, as `recordMock`'s
 * `held` does: for a response `recordMock` cannot state, such as top-level
 * `errors`. It must match by function, the form a held answer is claimed in.
 */
export function holdMock<T extends MockedResponse>(
  mock: T,
): { mock: T; release: () => void } {
  const { variables } = mock.request;
  if (typeof variables !== 'function') {
    throw new Error(
      'holdMock needs a mock that matches by a variables function',
    );
  }
  let release = () => {};
  const released = new Promise<void>(resolve => {
    release = resolve;
  });
  const held: T = {
    ...mock,
    request: {
      ...mock.request,
      variables: (vars: Record<string, unknown>) => {
        const matches = variables(vars);
        if (matches && matching) heldAnswers.set(matching, released);
        return matches;
      },
    },
  };
  return { mock: held, release };
}

/** The `input` an operation fired with; throws when it fired without one. */
export function inputOf(
  vars: Record<string, unknown>,
): Record<string, unknown> {
  if (!isRecord(vars.input)) {
    throw new Error('The operation fired with no `input` object');
  }
  return vars.input;
}

type SeedVariables = OperationVariables | undefined;

/** `data` as the server would state it, completed from the SDL. */
export const completeSeed = (
  document: DocumentNode,
  variables: SeedVariables,
  data: unknown,
): unknown => completeFromSchema(document, variables ?? {}, data, false, false);

const FEED_OF: Record<SeedScope, DocumentNode> = {
  list: ListFeedChangesDocument,
  pantry: PantryReplicaChangesDocument,
  home: HomeReplicaChangesDocument,
  account: UserFeedChangesDocument,
};

/**
 * A scope row a seed lands in the row store, completed as one row of its
 * feed's page, so it holds every field the feed's selection, and so its
 * table, has.
 */
const completeRow: CompleteRow = (scope, row) => {
  const answer = completeSeed(
    FEED_OF[scope],
    { input: { scopes: [] } },
    { syncChanges: [{ changed: [row] }] },
  );
  const [page]: unknown[] =
    isRecord(answer) && Array.isArray(answer.syncChanges)
      ? answer.syncChanges
      : [];
  const [completed]: unknown[] =
    isRecord(page) && Array.isArray(page.changed) ? page.changed : [];
  // A failed completion hands the seed back as it was: say so, never land it.
  if (!isRecord(completed) || completed === row) {
    throw new Error(
      `completeRow: the ${scope} feed does not complete a ${String(
        row.__typename,
      )} row`,
    );
  }
  return completed;
};

/** A query whose only selection is the fragment, on its type's seed root. */
function fragmentAsQuery(
  fragment: DocumentNode,
  fragmentName: string | undefined,
): { document: DocumentNode; root: string } | null {
  const target = fragment.definitions.find(
    (definition): definition is FragmentDefinitionNode =>
      definition.kind === Kind.FRAGMENT_DEFINITION &&
      (fragmentName === undefined || definition.name.value === fragmentName),
  );
  if (!target) return null;
  const root = seedRootOf(target.typeCondition.name.value);
  const query = parse(`{ ${root} { ...${target.name.value} } }`);
  return {
    root,
    document: {
      ...query,
      definitions: [...query.definitions, ...fragment.definitions],
    },
  };
}

/**
 * `cache.writeQuery`, completed from the SDL as a mock's `data` is, so a seed
 * states only what its test asserts on and a field a query gains breaks none.
 * `cache.writeQuery` itself stays for a test whose subject is incomplete data.
 */
export function seedQuery<
  TData,
  TVariables extends OperationVariables = OperationVariables,
>(
  cache: ApolloCache,
  options: Omit<Cache.WriteQueryOptions<TData, TVariables>, 'data'> & {
    data: DeepPartial<Unmasked<TData>>;
  },
): void {
  const data = completeSeed(options.query, options.variables, options.data);
  cache.writeQuery({
    ...options,
    data,
  } as Cache.WriteQueryOptions<TData, TVariables>);
  landSeededRows(data, completeRow);
}

/** {@link seedQuery} for `cache.writeFragment`. */
export function seedFragment<
  TData,
  TVariables extends OperationVariables = OperationVariables,
>(
  cache: ApolloCache,
  options: Omit<Cache.WriteFragmentOptions<TData, TVariables>, 'data'> & {
    data: DeepPartial<Unmasked<TData>>;
  },
): void {
  const asQuery = fragmentAsQuery(options.fragment, options.fragmentName);
  const completed = asQuery
    ? completeSeed(asQuery.document, options.variables, {
        [asQuery.root]: options.data,
      })
    : undefined;
  // A type the SDL does not know has no root, and stays as the seed states it.
  const row = isRecord(completed) ? completed[asQuery?.root ?? ''] : undefined;
  cache.writeFragment({
    ...options,
    data: row ?? options.data,
  } as Cache.WriteFragmentOptions<TData, TVariables>);
  landSeededRows(row ?? options.data, completeRow);
}

/**
 * Scope rows land in the open replica as the feed lands them: a new row is
 * completed for its feed's selection, a held one takes what `data` states.
 */
export function landListSeed(data: unknown): void {
  landSeededRows(data, completeRow);
}

/**
 * The signed-in account's row as its feed lands it, completed from the SDL, so
 * a seed states only what its test reads; `held` also marks the account read
 * whole, as its feed's first snapshot does. Its restrictions and brand lists
 * land the same way through {@link landListSeed}.
 */
export function seedAccount(
  user: Record<string, unknown> & { id: string },
  { held = true }: { held?: boolean } = {},
): void {
  landSeededRows({ __typename: 'User', ...user }, completeRow);
  if (held) holdScopes(SyncScopeKind.User, [user.id]);
}

/**
 * Pre-write entities into a fresh `InMemoryCache` and return the cache. Use
 * with `createApolloTestWrapper({ cache })` (or pass to MockedProvider's
 * `cache` prop directly) to support hooks that call
 * `useApolloClient().cache.readFragment(...)`.
 *
 * Each entry must include `__typename` + `id` so the cache can normalize it.
 *
 * @example
 *   const cache = seedCache([
 *     { __typename: 'ShoppingListItem', id: 'item-1', purchaseInfo: { __typename: 'ShoppingListItemPurchaseInfo', isPurchased: false }, version: 1 },
 *   ]);
 */
export function seedCache(entries: SeedEntry[]): InMemoryCache {
  // Production cache, for the reason on the default above — `seedCache` is the
  // other route to the same substitution and feeds 35 files.
  const cache = makeCache();
  for (const entry of entries) {
    const { data, fragment, fragmentName } = normalizeSeedEntry(entry);
    const identified = cache.identify(
      data as Parameters<InMemoryCache['identify']>[0],
    );
    seedFragment(cache, {
      id: identified ?? `${data.__typename}:${data.id}`,
      fragment,
      ...(fragmentName === undefined ? {} : { fragmentName }),
      data,
    });
  }
  return cache;
}

type SeedData = Record<string, unknown> & { __typename: string; id: string };

/**
 * A seed written for a REAL selection, completed from the SDL.
 *
 * The derived form below selects only the fixture's own keys, so a reader of
 * any other field misses. Passing the production document the consumer actually
 * reads writes every field it selects, and the fixture states only what its test
 * asserts on.
 */
export interface SeedWithFragment {
  data: SeedData;
  fragment: DocumentNode;
  fragmentName?: string;
}

export type SeedEntry = SeedData | SeedWithFragment;

function normalizeSeedEntry(entry: SeedEntry): SeedWithFragment {
  if ('fragment' in entry && entry.fragment !== undefined) {
    return entry as SeedWithFragment;
  }
  const data = entry as SeedData;
  return { data, fragment: buildFullFragment(data) };
}

// Build a fragment selecting every key on the given entry, at any depth.
// Sufficient for tests that just need readFragment to find the entity —
// production fragment selections happen via the codegen'd docs, and a seed that
// wants to be held to one passes it through `SeedWithFragment`.
function buildFullFragment(
  entry: Record<string, unknown> & { __typename: string },
): DocumentNode {
  return gql([
    `fragment Test_${entry.__typename}_${String(entry.id).replace(
      /[^a-zA-Z0-9]/g,
      '_',
    )} on ${entry.__typename} { ${selectionSetFor(entry)} }`,
  ]);
}

/**
 * The selection for one record, recursing through nested entities AND lists.
 *
 * A list of identified entities must not be emitted as a bare field name: that
 * makes Apollo store the whole array as an opaque value, so the children get no
 * records of their own, `readFragment` on one returns null, every child-type
 * policy goes unexercised, and a later normalized write to a child never
 * reaches the parent's embedded copy. That is a store the production path could
 * never produce, which is the opposite of what seeding a production cache is
 * for.
 */
function selectionSetFor(record: Record<string, unknown>): string {
  const selections = Object.keys(record)
    .filter(key => key !== '__typename')
    .map(key => selectionFor(key, record[key]));
  return `__typename ${selections.join(' ')}`;
}

function selectionFor(key: string, value: unknown): string {
  if (Array.isArray(value)) {
    // The union of the entries' keys, so a heterogeneous list keeps every
    // field some entry carries rather than only the first entry's.
    const merged: Record<string, unknown> = {};
    for (const entry of value) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        Object.assign(merged, entry as Record<string, unknown>);
      }
    }
    if (Object.keys(merged).length === 0) return key;
    return `${key} { ${selectionSetFor(merged)} }`;
  }
  if (value && typeof value === 'object' && '__typename' in value) {
    return `${key} { ${selectionSetFor(value)} }`;
  }
  return key;
}
