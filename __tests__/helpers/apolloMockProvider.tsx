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
  type IMocks,
  type IMockStore,
} from '@graphql-tools/mock';
import type { IResolvers } from '@graphql-tools/utils';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import type { Unmasked } from '@apollo/client/masking';
import {
  Kind,
  KnownDirectivesRule,
  NoUnusedVariablesRule,
  parse,
  specifiedRules,
  validate,
  type DocumentNode,
  type FragmentDefinitionNode,
} from 'graphql';
import {
  answeredData,
  completeFromSchema,
  DEFAULT_SCALAR_MOCKS,
  getBaseSchema,
  getMockedSchema,
  seedRootOf,
  transformLikeTheClient,
  type DeepPartial,
} from './schemaCompletion';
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

/**
 * A piece of one operation's data, for a builder that returns part of a fixture
 * (an edge, a node). Same checking as {@link MockFor} — every field and
 * `__typename` is read off codegen — while what it omits is completed from the
 * SDL. Without it a builder's `__typename` widens to `string` and stops being
 * checked at all.
 */
export type MockPart<TData> = DeepPartial<TData>;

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

// The provider's own state: a file's partial-mock exemptions and the caches it
// held writes in. The completion core resets its store in its own hooks.
if (typeof beforeEach === 'function') {
  beforeEach(() => {
    // After the global setup's `beforeEach`, which installs an empty set: a
    // file that never imports this helper keeps that empty one, and a file that
    // does keeps its own — including anything registered at module scope.
    publishPartialFieldExemptions();
  });
  afterEach(releasePendingWrites);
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
  const memo = new Map<string, Record<string, unknown> | null>();
  return {
    ...mock,
    result: (vars: Record<string, unknown>) => {
      const resolved = typeof result === 'function' ? result(vars) : result;
      if (!resolved || !('data' in resolved) || resolved.data === undefined) {
        return resolved;
      }
      const key = `${variablesKey(vars)}|${JSON.stringify(resolved.data)}`;
      let data = memo.get(key);
      if (data === undefined) {
        data = answeredData(
          completeFromSchema(
            mock.request.query,
            vars,
            resolved.data,
            !statesFutureValues(mock),
          ),
        );
        memo.set(key, data);
      }
      return { ...resolved, data };
    },
  };
}

const heldByThisTest = new Set<InMemoryCache>();

/** A write a test leaves pending goes with that test, so the next starts with none. */
function releasePendingWrites(): void {
  heldByThisTest.forEach(cache => pendingWritesOf(cache).clear());
  heldByThisTest.clear();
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
  heldByThisTest.add(cache);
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
  const answer = (value: unknown): ApolloLink.Result => ({
    data: answeredData(value),
  });
  const result = dataFor
    ? (vars: Record<string, unknown>) => answer(dataFor(vars))
    : data
    ? answer(data)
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
    ...(error ? { error } : { result }),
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
  cache.writeQuery({ ...options, data });
  landSeededRows(data, completeRow);
}

/** {@link seedQuery} for `cache.writeFragment`. */
export function seedFragment<
  TData,
  TVariables extends OperationVariables = OperationVariables,
>(
  cache: ApolloCache,
  options: Omit<
    Cache.WriteFragmentOptions<TData, TVariables>,
    'data' | 'from'
  > & {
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
  // The schema's answer, which no document types: written as `unknown` data.
  const data: unknown = row ?? options.data;
  cache.writeFragment({ ...options, data });
  landSeededRows(data, completeRow);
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
    const identified = cache.identify({
      __typename: data.__typename,
      id: data.id,
    });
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
