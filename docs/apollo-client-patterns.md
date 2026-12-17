# Apollo Client patterns

How this app uses Apollo Client 4.3, offline-first: writes land on the
device's rows at once and replay through the offline queue, and Apollo caches
only online-only answers. `.claude/rules/data-layer.md` states the rules; this doc carries the mechanisms behind them.
Library behaviour a rule rests on is held by a probe test, named where it is
used, which CI re-runs on every upgrade.

## Contents

1. [The data layer stays out of what renders](#the-data-layer-stays-out-of-what-renders)
2. [Two decisions that look like gaps](#two-decisions-that-look-like-gaps)
3. [Building the client](#building-the-client)
4. [Cache updates](#cache-updates)
5. [Query data preservation](#query-data-preservation)
6. [Resync](#resync)
7. [A row shown offline opens](#a-row-shown-offline-opens)
8. [Version conflicts](#version-conflicts)
9. [Fetch policies](#fetch-policies)
10. [Server events](#server-events)
11. [Cache persistence and restoration](#cache-persistence-and-restoration)
12. [Fragment composition and data masking](#fragment-composition--data-masking)
13. [Apollo Client 4.x notes](#apollo-client-4x-notes)

---

## The data layer stays out of what renders

A screen, sheet or list cell gets its data from a hook, a view model
(`docs/architecture.md` § Dependency rule), in its feature's `hooks/`, or from
one beside it when the query is that UI's own: a display query spreads the
fragments of the hooks it feeds, so the query and the hook that runs it live
with that screen (`COLOCATED_DATA_HOOKS` in `eslint/boundaries.js`).
What renders does not import `#apollo/*` or `@apollo/client`'s operation hooks,
hold the client, or write the cache; an `import/no-restricted-paths` zone in
`eslint/` bans the `src/apollo/**` import everywhere but those hooks, which the
feature-hook rules hold instead.

What a hook HANDS BACK matters as much as what a screen imports: a leaked
`ErrorLike` or `NetworkStatus` couples a screen that imports nothing. A hook
returns plain values and callbacks — `loading` as a boolean, an outcome the
caller branches on, named functions — and a mutate wrapper hands back what
`settleMutation` settled (`Settled<TData>`), or its own outcome union, never
Apollo's own result generic. `sous-chef/hook-returns-no-library-type` resolves
every feature hook's return type through the checker and fails on a library
type in it or one property down.

`useFragment` and the masking types belong in the hook that owns the online
read: it subscribes to the entity and returns the app's values, and the cell
takes those ([Fragment composition and data masking](#fragment-composition--data-masking)).
A cell that still reads its own fragment moves when a change touches it.

A core document includes only core fragments: a write spreads
`...<Type>Readers`. A hook, or a cell not yet moved, that reads its own
fragment by id from Apollo's cache (`from: { __typename, id }`) needs a query
that selects it whole. Both are review rules (`.claude/rules/data-layer.md`).

Fragments are for what Apollo caches: online-only data. A row the device holds
is read by its entity's data module, whole or not at all: the module reads it
with `useRow`, `useRows` or `heldRow` (`src/replica/useRow.ts`) by id, or a
Drizzle query through `rowDb` for a filtered read
(`src/features/home/offline/useRowHome.ts`), and hands the UI the app's type.

---

## Two decisions that look like gaps

**`errorPolicy: 'all'` stays global.** Apollo discourages a global error policy
because result types cannot see it; `DeclareDefaultOptions` (4.2,
`src/apollo/apollo-default-options.d.ts`) declares it, so they do. `'none'`
returns `data: undefined` on an error, which would blank an offline screen over
a good cache. A resolver's `null` no longer overwrites a held value either:
`createHeldFieldLink` puts the held value back at each error's path, matching
list rows by `id`, and the error still reaches the caller. Paging is the
exception: `fetchPage` (`src/hooks/utils/fetchPage.ts`) reads the next page with
`errorPolicy: 'none'`, as Apollo's own `fetchMore` defaults to since 4.0, so a
failed page writes nothing partial and `usePagination` reports it.

**A page keeps several queries.** Apollo's guidance is one query per page,
composed from colocated fragments. With `returnPartialData: false`, one page
query would blank a whole screen offline on one missing field, and the API
limits depth and cost. So a screen's sections fail and fill on their own.

---

## Building the client

`src/apollo` builds nothing when it is imported. `createApolloClient(options)`
(`src/apollo/client.ts`) builds the client, wires cache persistence, and
registers it in `clientRegistry`, together with the token-refresh and reset
bridges. The host calls it once: the mobile app in `src/app/apolloClient.ts`,
which is the module that exports `client`.

Core code outside a component reads the client with `requireApolloClient()`,
which throws if the client has not been built yet. `getApolloClient()` returns
`null` instead, for a caller with nothing to do before then.

The host supplies the WebSocket transport as `options.webSocket`
(`WebSocketTransport` in `src/apollo/links/wsLink.ts`): the socket class, and
optionally a keep-alive interval in place of the 12-second default. On mobile,
`createNativeWebSocketTransport()` (`src/native/webSocketTransport.ts`)
subclasses React Native's `WebSocket` to send `x-api-key` on the upgrade, and
lengthens the keep-alive under Detox. Without the option, the link uses the
global `WebSocket`.

---

## Cache updates

### Choosing a pattern

A change to a row the device holds is a row write. A change to online-only
data keeps Apollo's order: the response updates the cache; a cache write covers
only what the response cannot state; `refetchQueries` comes last.

| Pattern                               | Use when                                                        | Example                                      |
| ------------------------------------- | --------------------------------------------------------------- | -------------------------------------------- |
| A row write                           | The row is the device's: it shows at once and survives queueing | `usePurchaseListLine`, `useUpdateHomeFields` |
| The response normalizes (no `update`) | An online mutation returns its entity                           | `useHomeMembership` (the join link)          |
| A cache updater on edges and counts   | An online row joins or leaves a connection                      | `useHomeInvitations`                         |
| `refetchQueries` (last resort)        | Reproducing the result would duplicate server logic             | `useEditList` (`pickStore`)                  |

- No write passes an `optimisticResponse`: what shows before the answer is the
  write's rows ([A row write](#a-row-write)).
- A row write takes no `update`: what its answer leaves out goes in its row
  mutator's `commit`.
- An online write that states a held row's version goes through
  `chainEntityWrite`: its answer lands in Apollo alone, so until the feed
  brings the row the newest version is the answer's.

### The response updates the cache

A mutation that returns its entity, spreading the generated `...<Type>Readers`,
is merged by normalization on `__typename` + `id` with nothing else written
(`find-stale-cache-fields` holds the selection). Normalization updates rows; it
never adds a row to a list or moves one between filtered connections, which is
a cache updater's job. Apollo adds `__typename` to every document (4.0 removed
`addTypename`), so a response always normalizes.

### A field with a write-time invariant has one writer

`cache.modify` does not run type-policy merges and cannot introduce a field the
cached record lacks (`cacheModifyFieldAddition.library.test.ts`), so a record
whose rules live in a merge policy is written through `cache.writeFragment`.
A merge that must tell a local write apart reads `extensions` (4.1+;
`writeFragment`'s options type omits `extensions`, but `write` forwards them).

### A nested value is selected whole, or its policy says how it merges

A value with no id (`PantryItem.image`, `MealPlan.nutritionSummary`) is
replaced on write. When one document selects part of it, that write strips
the rest, and a strict reader of the whole value goes incomplete: the pantry
item detail blanked this way under every list refresh. Each such field is
selected in one shape everywhere, or its type policy states the merge
(`purchaseInfo`, `PackageBreakdown`). A merge suits fields that stay true
separately. It does not suit fields that describe one thing together: merging
a new photo's `url` into the old `catalogImageId` would name two photos.
An entity field selected in two shapes needs a merge: a review rule
(`.claude/rules/data-layer.md`).

### A row write

Changing a row the device holds (a toggle, a setting, a rename, a new line),
where the change shows at once and survives being queued.

Declare the operation's write with `defineRowWrite`, beside its rows (a
feature's `offline/localWrites.ts`), list it in `registry.data.ts`, then send it through `useLocalWrite(binding, settle).send`
(`src/apollo/pendingWrites/useLocalWrite.ts`), which owns the mutation, its
local-first marker, the rows and the settle step; `sending` says a send is on
its way. A send held behind an earlier step passes `ready`, which hands back the
write to send or null when there is nothing to send. A change that must never
read as saved before the server holds it passes `online: true`: the queue
refuses it offline and never queues a failed send, so the rows go back and the
person is told; an answer lost after the server took it goes back too, until
the feed brings the server's copy. The currency is one (`sendsOnline` in
`src/domain/serverSettings.ts`), sent alone (`SettingsChange`): queued, the
money on screen would read in a currency the account does not hold. Code that
is not a hook,
or that is handed its caller's mutate, uses its core, `sendLocalWrite`. The
change shows on the rows over the server's copy until the server answers. The
answer, sent `no-cache`, lands on the rows and reaches no Apollo cache; a
refusal takes the write away, so there is nothing to revert
(`docs/local-first-architecture.md` § 2).

- **No `optimisticResponse`.** Apollo removes that layer when the mutation
  settles, and the offline queue settles a queued write with a null result,
  which would take the change away while it is still queued. The rows hold the
  write until it settles, and a restart applies the queue's writes again.
- **`apply` re-runs.** It runs again over every newer server copy and after a
  restart, so it reads only the write's variables, its inputs and the rows it
  edits (`sous-chef/local-write-is-deterministic`). A clock or a minted id is
  read once in `capture` and taken from `inputs`.
- **`commit` lands what the answer does not state.** Read the mutation's
  selection: a plain field edit's answer states its row, so
  `entityFieldsMutator` has no `commit`.
- **The answer states each row it lands whole**, every column of its table, or
  names it by its key (`optimisticEntityCompleteness.test.ts`).
- **`queued` is not a failure.** `settleMutation` answers
  `applied | queued | failed`. Queued keeps the change, and failed takes it
  away.
- **The settle shows the failure.** It alerts by default; `present: 'toast'`
  shows the same copy as an error toast, and `present: 'none'` hands it to the
  caller as `failure`, for a caller that combines several writes into one
  message.

A plain field edit (`useUpdateHomeFields`, `useUpdateSettings`) uses
`entityFieldsMutator`, so the send's inputs are the row and the fields it names,
checked against that write:

```typescript
const updateHome = useLocalWrite(updateHomeWrite, {
  fallback: t('errors.updateHomeFailed'),
});

const settled = await updateHome.send(
  { input: { id: homeId, ...updates, version: home.version } },
  { entity: { __typename: 'Home', id: homeId }, fields: updates },
);
```

Its queue settings, the rows it changes and its replay hooks sit in that one
declaration, on one input type (`docs/local-first-architecture.md` § 2):

```typescript
export const updateShoppingListItemWrite = defineRowWrite(
  UpdateShoppingListItemDocument,
  {
    settlesFromFeed: true,
    conflict: listLineConflict,
    rows: updateRowMutator,
    prepare: withCurrentUnits,
    overwritesQuantity: 'whenSet',
  },
);
```

A change the server must compute (a total, a merged quantity) is sent and left
to the response to normalize.

### A create

A create writes its whole row under a client-minted id, and the answer lands
over it (`docs/local-first-architecture.md` § 4). It mints the id with
`generateEntityId` and sends through `useLocalWrite(<write>).send`, whose `rows`
part writes the row as its table's type: the table's defaults
(`<TABLE>_DEFAULTS`, which `scripts/generate-row-tables.mjs` derives from the
feed's selection and the SDL), under what the create knows, with each
online-only entity it names (an item, a unit, a brand) read from Apollo's cache
by `cachedRecord` (`src/replica/cachedRecord.ts`) over the neutral record its
table's `records` gives.

---

## Query data preservation

A query on `errorPolicy: 'ignore'` reads `undefined` both while loading and
after a failure, so a hook that must keep showing the last good value wraps it:

| Hook                                      | Holds                                             |
| ----------------------------------------- | ------------------------------------------------- |
| `usePreservedValue(data, initial, key)`   | Any value                                         |
| `usePreservedConnection(connection, key)` | A connection's nodes, `totalCount` and `pageInfo` |

`usePreservedValue` is the kit's (`src/hooks/utils/`): a list row sliding out
after a delete keeps drawing its row with it too. `usePreservedConnection` is
in `src/hooks/apollo/`. `key` names the SUBJECT the value was
loaded for (the variables that identify it, or the operation name for a query
with none): a value is only ever handed back for the key it was loaded under,
so switching pantry, list or category never re-serves the previous subject's
data, even when the new subject's fetch fails. Apollo's `previousData` is not
variable-scoped; a hook that falls back to it compares the data's own id with
the current subject first.

```typescript
// `useConnectionData` preserves the connection before it extracts the nodes.
const meals = useConnectionData({
  data: mealPlan ?? undefined,
  selector: plan => plan.mealPlanItemsConnection,
  key: id ?? '',
  loading,
  observable,
  cursorVariableName: 'mealsAfter',
  refetch,
});
```

### Catalog answers

`catalogRecipesByIngredients` and `randomCatalogRecipes` decline resync
(`refetchOn: false`) and are kept in the cache instead. The field policy in
`src/features/recipes/cache/typePolicies.ts` keeps a complete page over one the
API answered with `isCatalogAvailable: false`, so a refresh during an outage keeps
the list. `createAnswerNotesLink` records when each complete page arrived
(`noteCatalogAnswer`, `features/recipes/store/catalogFetchTimes.ts`). A link and
not `merge`, which also runs on an answer served from the device, so a week-old page read offline would count as fresh. A reader takes its
options from `useCatalogReadOptions`: `network-only` when the held page is
degraded, `cache-and-network` when it has no recorded time or is older than the
reader's window (24 h for discovery, 7 days for a pantry item's suggestions),
`cache-first` otherwise; and `refetchWritePolicy: 'merge'`, because Apollo's
default for `refetch()` overwrites and hands the merge no `existing`. A new
catalog query reads through the same hook.

To diagnose a by-id read stuck on a device, check
`ROOT_QUERY['field({"id":"…"})']` with `key in`, since JSON prints `undefined`
inside an array as `null`. Then spy on `EntityStore.prototype.merge`, which sees
every write to `ROOT_QUERY`; `cache.write` alone misses some.

---

## Resync

A mounted screen settles on `cache-first` after its first fetch, and the
live-event channel only delivers what happens after it connects. So the client
re-requests its active queries whenever the device may have missed changes,
through Apollo 4.2's `RefetchEventManager` (`src/apollo/refetchEvents.ts`):

| Event             | Fires when                                                                       |
| ----------------- | -------------------------------------------------------------------------------- |
| `appForeground`   | The app returns to `active` while the live channel is closed, or after 30 s away |
| `apiReachable`    | `isApiUnavailable` goes from true to false (link or breaker)                     |
| `wsReconnected`   | `onWebSocketReconnected`                                                         |
| `languageChanged` | The resolved language really changes                                             |
| `householdLeft`   | The caller leaves a home or is removed from one (`forgetHome`, home `offline/`)  |
| `screenShown`     | Each navigation after a switch or a resync, for what it left unasked             |

Apollo's built-in `windowFocusSource` and `onlineSource` listen to browser
`window` events, which React Native lacks; Apollo's own React Native example is
an `AppState` source, as `appForeground` is.

**Leaving a home resyncs.** A home's lists, plans and templates belong to the
household, so a member who leaves loses even the ones they made. Evicting the
`Home` leaves their rows in every connection that listed them, and no read goes
incomplete over it, so `forgetHome` (both the leave and an admin's removal)
announces `householdLeft`: the screen shown is asked again, and `screenShown`
catches up the rest.

**A return within 30 s over an open channel asks nothing.** The API ends a
socket at the tick after the ping it left unanswered (`WS_PING_INTERVAL_MS`,
30 s), which can come just over one interval after the app stopped, and the
device may never see that close. Inside one interval the server still holds
the subscriptions, so every change reaches the cache on resume, and a drop ends
in a reconnect that resyncs on its own (`isLiveChannelOpen`, `wsLink.ts`).
Past the window the return resyncs whatever the channel reads, which also
covers answers that move with the clock and carry no event (expiry counts, the
day's plan). Measured: a short app switch went from 18 requests to none.

The events are declared (`void` payloads) in
`src/apollo/apollo-default-options.d.ts`. `createRefetchEventManager()` is
passed to the `ApolloClient` constructor with one coalescing default handler;
`connectResyncSources(client, { onNavigation, scopeOnScreen })` attaches the
sources at app start in `App.tsx`, because a source subscribes as it is set and
importing the client must not subscribe to the store, the app lifecycle and the
socket.

The handler:

1. merges a trigger into a resync that is already waiting;
2. waits for `queueManager.whenIdle()`, so a refetch never paints the server's
   older values over writes still replaying;
3. closes the batch, so a later trigger starts the next resync;
4. skips when there is no session or one is ending
   (`LogoutCleanup.isInLogoutProcess()`);
5. runs `client.refetchQueries({ include: 'active' })`, refetching a query when
   any coalesced event's `matchesRefetchOn` accepts it and it is on screen, and
   counts it in `resync_queries_total{source}` (`source` is the event names
   joined by `+`).

`include: 'active'` already leaves out standby watchers (`skipToken` or
`skip`) and, since 4.0, every `cache-only` read. **A hidden home tab is left for
when it shows.** `HomeTabs` keeps its tabs mounted (`inactiveBehavior: 'none'`),
so their queries stay active; each tab hands its subtree `scopedClient(client,
tab)`, which names the tab in every watched query's context, and
`homeTabOnScreen` tells the resync which tab shows. A reconnect on the List tab
went from 18 requests to 10; each tab then asked only its own on first show.

**What a switch or a resync leaves is caught up on navigation.** Catalog
names come in the request's language, and a resync stands for changes missed;
but a screen paused at the time has no active query for the refetch to reach,
and resumes on `cache-first` (`refetchEvents.test.ts`, "paused at the switch"),
and a hidden home tab was left out on purpose. So after either, `screenShown`
fires on every navigation (`onNavigation`, wired in `App.tsx`), and a batch of
only it (or of `languageChanged`) refetches just the active, shown queries not
answered since. The set is per switch, not per language: names live on shared
entities, so a screen paused through `en` → `es` → `en` reads what the `es`
screens wrote. A query joins it only once its refetch answers, and a catch-up
waits while the API is unavailable. A query made only of fragments on entities
it looks up by id counts as answered when an active query answered whole since
holds those fragments on those entities (`fragmentsOnEntities.ts`): a scan
card's hooks read what the barcode lookup brought, so a scan after a resync
asks once. A switch before any query exists (rehydration applying the saved
language) is not one. No screen carries code for it, and none is remounted.

Evicting the names instead would blank every screen offline, and
`include: 'all'` does not reach a paused screen's torn-down query.

**The replica's scopes are no Apollo reads**: a resync reaches them through
`feedEngine.catchUp()` once the queue is idle (`docs/local-first-architecture.md`
§ 1a).

**A transient query opts out** with `refetchOn: false`: searches,
autocompletes, analytics, conversion and join-code previews, barcode lookups,
`AccountDeletionEligibility`. The `transientQueryResync` entry of `no-restricted-syntax`
reports a Search*, Autocomplete*, \*Analytics or named preview query that lacks
it. A one-shot `client.query` needs no opt-out; nothing re-runs it.

**A refresh must reach the server.** A `useLazyQuery` re-execute reuses the
observable's current policy, which the global `nextFetchPolicy: 'cache-first'`
has already switched, and `execute` takes only `variables` and `context` (4.0).
A lazy query that re-issues to refresh sets `nextFetchPolicy: 'network-only'` on
the hook (`useRecipeIngredientMatching`); a time-to-live warmer uses
`client.query({ fetchPolicy: 'network-only' })` through `fromServer`
(`src/apollo/utils/fromServer.ts`), which returns nothing while the API is
unavailable so a cached answer is never stamped fresh. Probe:
`src/apollo/__tests__/lazyReexecuteFetchPolicy.library.test.tsx`.

---

## A row shown offline opens

A row is the only thing the device is sure to hold of a subject, so what it opens
on offline is read from the row, by entity id, as its generated row type.

- **An edit form** cannot run on part of its data, and a local-first edit needs the
  row's `version`. It reads its row (`useRow`), so a row a list holds opens with
  no read; with no row, it shows `DataStateView` and no Save.
- **A detail screen of an entity the device does not hold** (a recipe outside
  every held scope) reads its full fragment by entity from Apollo's cache. When
  that is incomplete offline, it reads a complete smaller fragment by entity
  (`useRecipeData_heldRecipe`) and says above it that the rest needs a
  connection. A smaller complete fragment keeps the types strict; a partial read
  of the full one would need a guard on every field.

---

## Version conflicts

Each mutable entity carries a `version`; a write sends the one it read as its
lock, the server increments it on success and refuses a mismatch as
`VERSION_CONFLICT`. A foreground write offers a refresh. A queued write is
decided from the row (`docs/local-first-architecture.md` § Offline queue): it
landed, it merges, or it clashes and goes to the changes not saved.

A local-first send states the row's version in its input, as `useUpdateHomeFields`
does above. An online-only write settles through `settleMutation`, which offers
the caller's refresh on a conflict:

```typescript
const settled = await settleMutation(
  () => updateItem({ variables: { input: { ...changes, id, version } } }),
  {
    document: UpdateItemDocument,
    fallback: t('errors.updateItemFailed'),
    onConflictRefresh: refetch,
  },
);
const updated = appliedPayload(settled.data)?.item;
```

### Every read carries `version`, and answers are ordered by it

- **Every network read of a versioned row selects `version`.** That covers
  operations and every fragment an operation spreads
  (`sous-chef/network-read-selects-version`). A fragment no operation spreads
  only feeds `readFragment` / `writeFragment` and is exempt.
- **A version is never invented, because a write sends it as the lock.** A
  hand-built row states the version from an answer, else the one the cache
  holds, else 1 for a row the device creates (`NEW_ROW_VERSION`,
  `src/replica/rowDefaults.ts`): the API creates every versioned row at
  `version Int @default(1)`. A reference to a row the cache doesn't hold,
  such as a planned meal's recipe, carries 0, and no write sends it: an input
  states only its own row's version.
- **`answerOrderingLink` keeps a newer row** (`src/apollo/links/`). When an answer's copy of a row has a lower
  `version` than the one the server last gave the device, the link lays the
  device's copy over the answer before Apollo stores it: scalars, embedded
  objects (a tick is `purchaseInfo`) and the rows it points at. The answer's
  other rows still land, and rows in a list or connection land as answered,
  since nothing numbers membership. It reads the root. A held row's copies are
  ordered by the replica, which keeps a newer copy over an older answer
  (`src/replica/__tests__/rowWrites.test.ts`).
- **Why a link, not a type policy:** nothing in the cache sees a normalized
  row's old and new copies together (`__tests__/apollo/normalizedRowMerge.library.test.ts`).

---

## Fetch policies

The global defaults (`src/apollo/defaultOptions.ts`) cover most reads, so a call
site states a policy only when it differs:

- **Default:** `cache-and-network`, then `nextFetchPolicy: 'cache-first'`,
  `errorPolicy: 'all'`, `returnPartialData: false`. A list, a detail and a
  picker all take it.
- **Read app-wide** (settings, flags, currencies, homes): `cache-first`, with
  one reader per session on the defaults, since no resync fires at launch.
- **Search, autocomplete, preview or analytics:** the defaults plus
  `refetchOn: false` ([Resync](#resync)).
- **A lazy query re-issued to refresh:** `nextFetchPolicy: 'network-only'`.
- **A one-shot warmer or time-to-live refresh:** `fromServer`.
- **A query that must not run yet:** `skipToken` in place of its options, never
  `skip:` with placeholder variables. `skipToken` keeps the last run's data, so
  a hook whose subject can change while skipped compares `result.variables`
  with the subject first (`skipTokenKeepsLastData.library.test.tsx`). `skip`
  is deprecated on `useQuery` and `useSubscription` (4.3), so
  `@typescript-eslint/no-deprecated` flags any `skip:`.
- **Never a fetch policy that follows store state:** a network-state change
  would re-run every query that reads it.

`loading` is true on every mount, warm cache or not
(`loadingOnMount.library.test.ts`), so a screen gates on `loading && !data`.
A read that fails while another answer lands stays empty, never partial
(`partialAfterFailedRead.library.test.ts`). From 4.3 an optimistic layer
landing does hand over the partial row (apollographql/apollo-client#13406),
one more reason no write makes one.

---

## Server events

### The one subscription is the feed's pokes

The app opens one subscription, `mySyncPokes` (`useChangeFeed`): a poke names
a scope and holds no row, so it runs `fetchPolicy: 'no-cache'` and the feed
pulls the change. The API caps each person's subscriptions, and no domain
event subscription is opened. A subscription is `useRecoveringSubscription`,
which pairs `useSubscription` with `useSubscriptionTransportRecovery`; a one-door
policy in `eslint/boundaries.js` keeps `useSubscription` to it. A
failure that is not transport churn is reported (`reportSubscriptionError`),
since the device then gets no live updates.

---

## Cache persistence and restoration

The app persists Apollo's normalized cache to MMKV so cold starts paint from cache instantly and so cached data remains available offline. Persistence is implemented in `src/apollo/offline/ApolloCachePersistence.ts`; `createApolloClient()` wires it as it builds the client, and `App.tsx` restores it on mount.

### Why not `apollo3-cache-persist`

Apollo's docs still point to [`apollo3-cache-persist`](https://github.com/apollographql/apollo-cache-persist), with AsyncStorage. It is not used:

- **MMKV is synchronous.** `apollo3-cache-persist` is async-only; with MMKV the blob is restored synchronously **before** `ApolloProvider` mounts, so the first render paints from the cache instead of waiting on `await persistCache()`.
- **It does not support Apollo Client 4.** Its last release (0.15.0, March 2024) declares `peerDependencies: { "@apollo/client": "^3.7.17" }`.
- **MMKV is already a native dependency.** No additional library or storage abstraction to maintain.

### One blob, one shape version

The whole `cache.extract()` result is one JSON string under `apollo-cache-v1`,
beside a version key holding `CURRENT_CACHE_VERSION`. That version names the
SHAPE of the blob, not the app that wrote it: bump it by hand for a `cache.ts`
change that makes old data unsafe, or a server change that redefines what
persisted data means. `__tests__/apollo/cacheSchemaVersion.test.ts` pins the
constant, hashes every type-policy module and pins the API schema package it was
reviewed against, so neither a policy edit nor a new contract lands without the
decision. A new contract also decides `QUEUE_FORMAT`. `load()` clears and returns null on any other version, so
a mismatch costs one cold network paint.

Restore happens once, in `restorePersistedCache()` (`src/apollo/client.ts`),
called from `App.tsx` at the hydration boundary — the first point where storage
is guaranteed ready and `ApolloProvider` has not mounted. `cache.restore()`
replaces contents wholesale, so it must not run once queries are watching.

### `apolloCachePersistence` API surface

| Method                              | Use when                                                                                                                                                 |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `load()`                            | Read the blob at restore; null when absent or of another shape                                                                                           |
| `scheduleExtractAndSave(extractor)` | Debounced persist after every cache write (wired in `setupCachePersistence`); the extractor runs once per window, at idle                                |
| `flushPending()`                    | Write an owed save now, synchronously — the app-background transition (`useAppStateLifecycle` → `flushCachePersistence()`); a no-op when nothing is owed |
| `cancel()`                          | Drop an owed save — sign-out, so the previous account's last seconds never reach disk                                                                    |
| `clear()`                           | Remove everything a later `load()` could restore — session end, version mismatch, parse failure                                                          |

Rules the module holds:

- A write is skipped when two extracts match by reference — entity identity per
  top-level key plus the `__META` pin count. `extract()` returns the store's own
  objects, so an untouched cache costs no stringify; a refetch that rewrote an
  entity in place is caught because the scan covers every key, not `ROOT_QUERY`.
- `__META.extraRootIds` is pruned to ids still in the extract before the write.
  `restore()` re-retains every id listed, so a pin whose entity is gone would
  otherwise survive every launch and the list would only grow.
- Nothing is written while `isRecoveryStorage()` is true: the recovery instance
  is plaintext. The check runs before the timer AND inside the write, since
  storage can fall back between the two.
- The three `cache_persist_*` metrics report from every build
  (`docs/telemetry-setup.md`); only the human-readable breadcrumb is dev-gated.

### The client's cache type

`TypeOverrides { cache: InMemoryCache }` (`src/apollo/apollo-masking.d.ts`, 4.3)
types `client.cache` and every `update` callback's cache as `InMemoryCache`, so
`gc({ resetResultCache: true })` after `clearStore()`
(`src/apollo/logoutCleanup.ts`) reaches `gc()`'s options without a cast, and a
helper that needs `release` (`releaseEntity` in `cacheUpdaters.ts`) takes an
`InMemoryCache`. A helper that uses only the abstract API keeps `ApolloCache`.
A read over a document built at runtime returns `unknown` and is narrowed
(`isRecord`), never given a type argument.

### Adding a new paginated connection

- Use `mergeConnectionByNodeId()`
  (`src/apollo/cacheFieldPolicies.ts`) for merge logic, and `extractNodes()`
  (`src/utils/connectionUtils.ts`), which returns `[]` for missing edges.
- The next page is read with `fetchPage` (`src/hooks/utils/fetchPage.ts`) beside
  the watcher, not `fetchMore` (`no-restricted-syntax` `fetchMore`): a
  `fetchMore` runs on the watcher, which hears no cache change until it ends,
  so a tick made meanwhile would show only once the page landed.
- Every selection of a connection selects `pageInfo`, and one that writes a
  merged connection's `edges` selects `{ hasNextPage endCursor }`, even for a
  fixed-size preview: the first-page merge reads a missing `hasNextPage` as
  "this page is the whole list" and cuts every other reader of the field down
  to it (`@graphql-eslint/require-selections`, `eslint/project.js`).
- **A complete read is not a whole collection.** A fragment that reads back
  complete holds its fields, not every row: a consumer that needs every row (a
  copy, a deduction, a total) judges its `CollectionCoverage` (`none`,
  `partial`, `complete`; `src/utils/connectionUtils.ts`) and acts only on
  `complete`, or says what it skipped (`copySource.ts`,
  `useGenerateShoppingList`). A replica scope is complete once the feed has
  read it in full. No gate catches this.
- **Every reader of a shared connection asks for one order**, or the order is a
  key argument. The merge keeps one cursor per entry, so a second order leaves
  the next page resuming from the wrong place. No gate holds this.
- **Where a list stands follows the latest cursor.** An answer to the cached
  `endCursor` sets `pageInfo` and `totalCount`, even with no new rows; a late
  answer for an earlier page moves neither (`pagingAfterPage`).
- A field `merge` identifies a row by its reference (`readEdgeNodeId`): a row
  selecting its parent is not stored yet when the parent's merge runs
  (`normalizedRowMerge.library.test.ts`).
- The default `cache-and-network` → `cache-first` pair fires the network at
  once on restore, so stale persisted `pageInfo`/edges self-correct when the
  response arrives.

---

## Fragment composition & data masking

`dataMasking: true` is enabled globally (`src/apollo/client.ts`), as Apollo
recommends for every app. Apollo's own pattern colocates a fragment with each
component; here it is colocated with the **hook** that owns the online read, so
masking still gives each consumer only what it selected while components stay
free of GraphQL (`docs/architecture.md` § Dependency rule). A fragment is
masked at runtime and in the types, and materialized through `useFragment`
(anything that renders or derives from the data) or `cache.readFragment`
(one-shot reads in handlers, effects, writes and event handlers). Apollo never
masks what a cache API or an `update` callback sees. `data-layer.md` states the rules;
this section carries the mechanism and the templates.

### Never read a fragment while rendering

With masking on, Apollo compares a query's results on the masked selection and
keeps the same `data` object when that selection is unchanged. A change to a
field that lives only behind a spread therefore neither re-emits the query nor
changes `data.x`'s identity, and a render-time `cache.readFragment(data.x)` —
memoized by the React Compiler on that identity — stays on the old value for
the whole mount (`maskedResultIdentity.library.test.ts`). Read it with
`useFragment({ from: data?.x ?? null })`, or for a list with `useFragmentList`
(`src/hooks/apollo/useFragmentList.ts`), which wraps Apollo 4.1's array `from`:
one live result per entry, `null` for an entry not completely cached, left to
the caller to count rather than drop. Don't re-select a field inline in the
query just so the query re-emits; that dependency is invisible and the next
cleanup freezes the value. The lint entry `renderTimeReadFragment`
(`docs/rules/restricted-syntax.md`) bans a `readFragment` in a feature hook's
render body; a module-level helper called while rendering is not caught, so
review holds that part.

A write or handler reads the entity it changes by its own colocated fragment:
`cache.readFragment({ fragment, fragmentName, from: { __typename, id } })`.
`from` takes only a row of the fragment's own type (`FromOptionValue` in
`src/apollo/apollo-masking.d.ts`), where an `id: cache.identify({ … })` takes
any name. `evict` and `modify` have no `from`: write theirs as
`cache.identify({ __typename, id } satisfies EntityKey)`.

### Fragment locations

- A hook owns its fragment in a sibling `<Name>.graphql` file
  (e.g. `useProductOrigin.graphql` next to `useProductOrigin.ts`). A
  component owns none; one that still does moves when a change touches it.
- Naming: `<Consumer>_<entity>` (e.g. `useProductOrigin_item`). A fragment describes one consumer's needs;
  it is for colocation, not reuse.
- A query spreads the fragments of the hooks it feeds; mutations spread the
  hook-owned fragment.
- **Shared fragments** live in per-feature `*Fragments.graphql` files (find
  them: `ls src/features/*/graphql/*Fragments.graphql src/graphql/operations/*/[a-z]*Fragments.graphql`),
  and each carries a header naming the operations that spread it and the hooks
  that read it — that header is the contract for keeping the fragment shared.
  Don't add one without 2+ operations and 1+ hook needing the identical shape.
- Generated catalog-fragment names (`ItemFragment*`, `PantryItemDisplay*`, …)
  are banned imports; the authoritative list is the `no-restricted-imports`
  patterns in `eslint/restrictedImports.js`. If you need those fields, create a colocated
  `<Consumer>_<entity>` fragment instead.
- Use the `#operations/<domain>/...` alias rather than long relative paths.

### The two consumer shapes

A read over Apollo-cached data takes one of two shapes. The hook that owns the
read applies it and hands the cell the app's value, or `null`; a cell not yet
moved applies it itself, as the examples below still do. A cell over a held row
takes the app's type from its entity's data module, which returns `null` until
the row is whole, and renders nothing without it.

| Shape                  | Prop type                          | Cache miss                   | Use for                                                                                        |
| ---------------------- | ---------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------- |
| **Strict**             | `FragmentType<typeof XDoc>`        | `return null` on `!complete` | List cells (`HomeInviteCard`) — brief blanking is OK                                           |
| **Resilient fallback** | `XFragment`, the parent's full row | Fall back to the source prop | Cells whose parent already reads the full entry live to sort it — must render without blanking |

Pass the masked ref directly as `from`. `useFragment` runs `cache.identify(from)`
internally (which reads only `__typename` + the type's key fields), so the
masked ref shape `{ __typename, id, $fragmentRefs }` and a bare
`{ __typename, id }` produce the same cache lookup.

The resilient fallback is real data only because the parent passes the full,
unmasked row:

```tsx
const fragmentResult = useFragment({
  fragment: RecipeReview_RowFragmentDoc,
  fragmentName: 'recipeReview_row',
  from: reviewSource,
});
const review = fragmentResult.complete ? fragmentResult.data : reviewSource;
```

A masked ref falls back to nothing but `{ __typename, id }`, and casting it to
the fragment type hides that from every read after it. A consumer handed a
masked ref takes the strict shape; one that must render offline reads a smaller
complete fragment ([A row shown offline opens](#a-row-shown-offline-opens)).

### `id` must stay visible under masking

The masked ref only carries `id` if the operation selects `id` directly. Under
`dataMasking`, a named fragment spread (`...Frag`) is hidden from its parent —
the parent sees only the fields it selects itself plus `__typename`. So a
field written as `recipe(id: $id) { ...useRecipeData_recipe }`
masks to just `{ __typename }`: the `id` is inside the (masked) fragment. When
that object reaches `cache.identify`, it logs a development warning and returns
`undefined`; `useFragment` answers `{}` marked complete, so even a strict
reader renders an empty row, and code reading `.id` off it reads `undefined`.
Probe: `src/apollo/__tests__/maskedResultIdentity.library.test.ts`.

**Rule: any selection set that spreads a fragment identifying its type also
selects `id` directly** (e.g.
`recipe(id: $id) { id ...useRecipeData_recipe }`), as Apollo's
docs require of any object passed to `from`. It's free — `id` is already fetched
inside the fragment. Enforced for every operation and fragment by
`sous-chef/selects-key-field-directly`; `@graphql-eslint/require-selections`
asks for the `id` of any type carrying one but accepts it inside a spread, so it
cannot hold this alone.

### `Unmasked<>`

`Unmasked<>` appears only where Apollo's own signature carries it: the data a
cache writer round-trips through `cache.readFragment` / `writeFragment` (both
typed `Unmasked<TData>`). Never a prop, state or a hook's return that reaches what
renders. `@unmask` is Apollo's escape hatch for adopting masking in an existing
app and is not used here.

### Testing masked components

A cell that takes the app's values is tested without Apollo: what the person
sees, given those values (`.claude/rules/testing.md`). A cell not yet moved off its
fragment is tested as before until it moves: wrap with `renderWithApollo` from
`#/test-utils/apolloMockProvider` (so `useFragment` has an Apollo context) and
include `__typename` on the literal fixture. For hooks that read from cache via
`cache.readFragment`, seed the
entity with `seedFragment` / `seedQuery`. Do not
`jest.mock('@apollo/client/react', …)` directly — banned by lint
(`no-restricted-syntax`: `apolloReactMock`).

### Codegen

`@graphql-codegen/cli` with the `near-operation-file` preset and the
`typescript-operations` + `typed-document-node` plugins: each `*.graphql` file
in `src/` gets a colocated `*.generated.ts` exporting a `TypedDocumentNode`
(e.g. `GetPantryItemDocument`) and its result and variable types. Call sites do
`useQuery(GetPantryItemDocument, options)` directly and pass no generics; there
are no wrapper hooks like `useGetPantryItemQuery`.

Masking needs `inlineFragmentTypes: 'mask'` (spreads become `$fragmentName`
markers) and `nonOptionalTypename: true` in `codegen.ts`, and the
`TypeOverrides extends GraphQLCodegenDataMasking.TypeOverrides` registration in
`src/apollo/apollo-masking.d.ts`, without which `FragmentType<X>` is `never`.
Apollo advises against `@graphql-codegen/client-preset`: it adds runtime code,
and its type-level fragment masking conflicts with Apollo's runtime masking.

---

## Apollo Client 4.x notes

| Hook / API                                    | Since                   | Status                                                                                                                                                                        |
| --------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dataMasking: true` + `useFragment`           | 3.12                    | **Adopted.** See [Fragment composition and data masking](#fragment-composition--data-masking).                                                                                |
| `useFragment` with an array `from`            | 4.1                     | **Adopted** through `useFragmentList` for lists of masked refs.                                                                                                               |
| `from: null` on `useFragment`                 | 3.12                    | **Adopted** for a fragment whose source may be absent (`from: x ?? null`), in place of a placeholder id.                                                                      |
| `from` on `readFragment` / `updateFragment`   | 4.1                     | **Adopted**, and typed to the fragment's own type by `FromOptionValue` (4.3).                                                                                                 |
| `skipToken` on `useQuery`                     | 4.0.4                   | **Adopted** for queries ([Fetch policies](#fetch-policies)); the one subscription (the change feed) never skips.                                                              |
| Modern signatures (`DeclareDefaultOptions`)   | 4.2                     | **Adopted.** `src/apollo/apollo-default-options.d.ts` declares `errorPolicy: 'all'` and `returnPartialData: false`, so result types carry them; manual generics are rejected. |
| `RefetchEventManager` + `refetchOn`           | 4.2                     | **Adopted** with app-owned sources. See [Resync](#resync).                                                                                                                    |
| `extensions` on cache writes, read in `merge` | 4.1                     | Not used: no merge policy tells a local write apart.                                                                                                                          |
| Hook-level `context` on `useMutation`         | 4.0 (callback form 4.1) | **Adopted.** `localFirst` is set on the `useMutation` options; a per-call context object replaces it, so extra keys use the callback form.                                    |
| `cache.updateFragment`                        | 3.5                     | Available; no write needs it: a local write changes rows, not Apollo's cache.                                                                                                 |
| `dataState`                                   | 4.0                     | Not used. Screens gate on `loading && !data` and classify a surface with the app's own `useDataState`.                                                                        |
| Suspense hooks                                | 3.8                     | **Not adopted** (below).                                                                                                                                                      |
| `@defer` / `@stream`                          | 3.7 / 4.1               | **Not adopted.** The API has no incremental delivery: its schema declares neither directive.                                                                                  |
| `TypeOverrides { cache }`                     | 4.3                     | **Adopted.** `client.cache` and `update` callbacks are typed `InMemoryCache` ([above](#the-clients-cache-type)).                                                              |
| Cache feud warning                            | 4.3                     | On in development: two queries overwriting each other's data warn, a missing key field or `merge`.                                                                            |

### Why suspense hooks are not adopted

The reasons are this app's, not limits of the hooks. Under `errorPolicy: 'all'`
(our default) a suspense hook returns its error rather than throwing it: Apollo
rejects a query reference only under `'none'` (`QueryReference.shouldReject`).
Both hooks take `skipToken`, which every query here already uses.
`useBackgroundQuery` starts its request in the parent and reads in the child, so
optimistic writes reach `useReadQuery` through the cache as they reach any
watcher ([Apollo: Suspense](https://www.apollographql.com/docs/react/data/suspense)).

#### `useSuspenseQuery` / `useReadQuery`: list data would render in a transition

- **A list's data must never render in a transition.** A suspense hook keeps the
  current UI through a variable change only when the change is made inside
  `startTransition`; otherwise the nearest fallback replaces the screen. A
  FlashList fed from a transition reaches the production fatal described in
  [flashlist-layout-index-race.md](flashlist-layout-index-race.md). `useQuery`
  is safe because its updates arrive through `useSyncExternalStore`, which React
  renders synchronously, even inside a transition.
- **Screens classify a read, rather than wait for one.** A screen gates on
  `loading && !data`, keeps its last rows through a failed read with
  `usePreservedConnection`, and tells offline from empty with `useDataState`.
  A suspense hook moves the waiting state into a boundary above the screen,
  where none of these can see it, so adopting one means rebuilding each screen's
  state handling, not swapping a hook.

#### `useBackgroundQuery` + `useReadQuery`: nothing to gain yet

- **Render separation is already there.** Screen hooks such as
  `useShoppingListScreen()` run the queries in a parent, and children receive
  plain values; cells read their own fragment with `useFragment`.
- **No screen has a measured waterfall** that starting the request in a parent
  would remove. The reading side is `useReadQuery`, so the transition rule
  above applies to it too.

#### `useFragment` — safe for offline-first

- Reads from cache only, never triggers network requests — no offline conflict.
- Works independently of Suspense boundaries.
- Per-entity cache subscription: each item re-renders only when its own fields
  change.

### When to re-evaluate Suspense/BackgroundQuery

- FlashList guards the layout lookup a transition races
  ([flash-list#2291](https://github.com/Shopify/flash-list/issues/2291)), so a
  list's data may render in one.
- A new screen genuinely has 2+ independent parallel queries whose waterfall
  `useBackgroundQuery` would avoid — the one shape where re-measuring the
  trade is worth it.

---

## Shared mechanisms

- **Writes**: `defineRowWrite` and `useLocalWrite` (`src/apollo/pendingWrites/useLocalWrite.ts`, every local-first send), `cachedRecord` (`src/replica/cachedRecord.ts`, a create's online-only entities), `entityFieldsMutator` (`src/replica/entityFieldsMutator.ts`, plain field edits), `createShoppingListRow` (`src/features/shoppingList/offline/createShoppingListRow.ts`, the shopping-row create every add site shares).
- **Replay reconciliation**: `REPLAY_RECONCILERS` in `src/apollo/offlineQueue/replayRegistry.ts`.
- **Resync**: `src/apollo/refetchEvents.ts`.
- **Fragment reads**: `useFragmentList` (`src/hooks/apollo/useFragmentList.ts`) for a list; `useFragment` with `from: x ?? null` for one entity.
- **Cache updaters** (online-only data): `src/apollo/utils/cacheUpdaters.ts`.
- **Subscriptions**: `useRecoveringSubscription` and `useChangeFeed` (`src/hooks/apollo/`).
- **Error handling**: `src/apollo/utils/settleMutation.ts` (it also reports a failed write, quiet for a network failure during a known outage), `src/services/errorService.ts`, `src/apollo/utils/versionConflict.ts`.
