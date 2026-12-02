# Apollo Client patterns

How this app uses Apollo Client 4.2.12, pinned
([development.md § Pinned dependencies](development.md#pinned-dependencies)),
offline-first: writes land in the cache at once and replay through the offline
queue. CLAUDE.md states the rules; this doc carries the mechanisms behind them.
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

A screen, sheet or list cell gets its data from a hook in its feature's `hooks/`,
or from one beside it when the query is that UI's own: a display query spreads
the fragments its screen's components own, so the query and the hook that runs
it live with that screen (`COLOCATED_DATA_HOOKS` in `eslint/boundaries.js`).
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

`useFragment` and the masking types stay allowed in a cell: with `dataMasking`
on, a cell subscribing to one entity is the documented pattern
([Fragment composition and data masking](#fragment-composition--data-masking)).

A core document includes only core fragments
(`__tests__/architecture/documentOwnership.test.ts`): a write spreads
`...<Type>Readers`, and a list a core hook runs (`GetHomes`, `GetPantry`,
`GetShoppingListItemsFiltered`) spreads a core `<entity>_listed` fragment of
what its rows show. Each cell of such a list reads its own fragment by id
(`from: { __typename, id }`). `listedFragmentsCoverCells.test.ts` finds every
read by id in the source and holds it to a query that selects it whole, and
holds each listed fragment to the cells its header names. At runtime a strict
cell calls `useIncompleteCellReport`, which warns once per fragment when its
entity is cached without a field it reads; a row missing whole, as one deleted
mid-update is, is not reported.

---

## Two decisions that look like gaps

**`errorPolicy: 'all'` stays global.** Apollo discourages a global error policy
because result types cannot see it; `DeclareDefaultOptions` (4.2,
`src/types/apollo-default-options.d.ts`) declares it, so they do. `'none'`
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

Apollo's order holds: the response updates the cache; a cache write covers only
what the response cannot state; `refetchQueries` comes last.

| Pattern                                  | Use when                                                                    | Example                                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| The response normalizes (no `update`)    | The mutation returns its entity                                             | `useAdjustPantryItemQuantity`                                              |
| A pending write                          | The change shows before the answer and survives being queued               | `useToggleShoppingItem`, `usePublishRecipe`                                |
| A binding to `entityFields`              | A plain edit of one row's fields                                            | `useUpdateSettings`, `useUpdateHomeFields`                                 |
| A cache updater on edges and counts      | A row joins, leaves or moves between filtered connections                   | `moveShoppingListItemTo*`                                                  |
| `cache.modify` on parent aggregates      | Parent stat fields the response does not carry                              | `useRecipeReviews` (`Pantry.stats` merges by its policy instead)           |
| A read-back by query                     | A server event, whose envelope carries only an id                           | `usePantrySubscriptions` (`PantrySummaryForEvent`)                         |
| `refetchQueries` (last resort)           | Reproducing the result would duplicate server logic                         | `useMealPlanActions`, `useUpdateShoppingList`                              |

- No write passes an `optimisticResponse`: what shows before the answer is a
  pending layer ([A pending write](#a-pending-write)).
- A queueable write takes no `update` (`queueableWritesTakeNoUpdate.test.ts`):
  what its answer leaves goes in its `commit`.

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
whose rules live in a merge policy (`ShoppingListItem.purchaseInfo`) is written
through `cache.writeFragment`. `writePurchaseInfo` is the worked example: it
writes with `extensions: { local: true }`, which Apollo hands to the merge
function (4.1+; `writeFragment`'s options type omits `extensions`, but `write`
forwards them), and the policy merges a local write field-wise instead of
clearing on a flip.

### A nested value is selected whole, or its policy says how it merges

A value with no id (`PantryItem.image`, `MealPlan.nutritionSummary`) is
replaced on write. When one document selects part of it, that write strips
the rest, and a strict reader of the whole value goes incomplete: the pantry
item detail blanked this way under every list refresh. Each such field is
selected in one shape everywhere, or its type policy states the merge
(`purchaseInfo`, `Pantry.stats`). A merge suits fields that stay true
separately. It does not suit fields that describe one thing together: merging
a new photo's `url` into the old `catalogImageId` would name two photos.
`__tests__/graphql/nestedValueSelections.test.ts` fails on any entity field
selected in two shapes with no merge.

### A pending write

Editing fields of an entity the cache already holds — a toggle, a setting, a
rename — where the change shows at once and survives being queued.

Bind the operation's document to its `LocalWrite` with `bindLocalWrite`, beside
the write (a feature's `offline/localWrites.ts`), list the binding in
`registry.data.ts`, then send it through `useLocalWrite(binding, settle).send`
(`src/apollo/pendingWrites/useLocalWrite.ts`), which owns the mutation, its
local-first marker, the pending layer and the settle step; `sending` says a send
is on its way. A send held behind an earlier step passes `ready`, which hands
back the write to send or null when there is nothing to send. Code that is not
a hook, or that is handed its caller's mutate, uses its core, `sendLocalWrite`.
The change is an optimistic layer over the server's data until the server
answers; a refusal drops the layer, so there is nothing to revert
(`docs/local-first-architecture.md` § 2).

- **The layer is the write's own, not an `optimisticResponse`.** Apollo removes
  an `optimisticResponse` layer when the mutation settles, and the offline queue
  settles a queued write with a null result, which would take the change away
  while it is still queued. `PendingWrites` rebuilds its layers from the queue
  after a restart.
- **`apply` re-runs.** It runs on every rebuild and after a restart, so it reads
  only the write's variables, its inputs and the cache
  (`sous-chef/local-write-is-deterministic`). A clock or a minted id goes in
  `inputs`.
- **It goes through `writeEntityFields`** (`src/apollo/utils/localFirstFields.ts`),
  a `cache.writeFragment`: `cache.modify` cannot introduce a field the cached
  record lacks. A field whose rules live in a merge policy takes its own writer
  ([one writer](#a-field-with-a-write-time-invariant-has-one-writer)).
- **`commit` writes what the answer does not state.** Read the mutation's
  selection: a plain field edit's answer states its row, so `entityFields` has
  no `commit`.
- **`queued` is not a failure.** `settleMutation` answers
  `applied | queued | failed`. Queued keeps the layer, and failed drops it.
- **The settle shows the failure.** It alerts by default; `present: 'toast'`
  shows the same copy as an error toast, and `present: 'none'` hands it to the
  caller as `failure`, for a caller that combines several writes into one
  message.

A plain field edit (`useUpdateHomeFields`, `useUpdateSettings`) is bound to
`entityFields`, so the send's inputs are the row and the fields it names,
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

A field with a merge-policy invariant (`useToggleShoppingItem`) has its own
`LocalWrite`: a tick writes `purchaseInfo` through its one writer and moves the
row between the filtered `itemsConnection` variants, and the call states what
`apply` cannot re-derive:

```typescript
export const updateRow: LocalWrite<UpdateRowInputs> = {
  apply(cache, { variables, inputs: { purchase } }) {
    const row = rowOf(variables);
    if (!row || !purchase || !isHeld(cache, row)) return;
    const { listId, isPurchased, now } = purchase;
    writePurchaseInfo(cache, row.id, { isPurchased }, { updatedAt: now });
    moveShoppingListItemToPurchased(cache, listId, row);
  },
};
```

A change the server must compute (a total, a merged quantity) is sent and left
to the response to normalize.

### A create

A create's `apply` writes its whole entity under a client-minted id, and its
`commit` lists the answered row (`docs/local-first-architecture.md` § 2).
`usePantryIntake.addItem` is the worked example: `generateEntityId`, then
`useLocalWrite(createPantryItemWrite).send`, whose `createItem` write calls
`writeLocalPantryItem` + `addPantryItemLocally`. `writeLocalPantryItem` states
only what the create knows; `writeLocalEntity` fills the rest of the row
fragment (the entity's readers plus its empty connections) from the cache where
held, else from the SDL-derived neutral base. A nested record completes the same
way from its type's neutral (`NEUTRAL_*_BY_TYPE`), so a create names a related
entity (an owner, a home) by `id` only when `isHeld` says the cache has it;
otherwise it leaves the field to its neutral, since a reference to an absent
entity reads incomplete.

### List membership: the cache updaters

`src/apollo/utils/cacheUpdaters.ts` holds every edge write; a `LocalWrite`'s
`apply`/`commit` or an event handler calls them, never inline `cache.modify`.
Every updater returns whether it changed the cache. An add takes
`{ position?: 'start' | 'end', skipStoreField? }` and always dedupes by id; a
remove takes `{ evictItem? }`. `totalCount` moves only where the record already
holds one, so an add never introduces a count a later query reads as a cache
hit.

| Utility                                   | Use case                                                             |
| ----------------------------------------- | -------------------------------------------------------------------- |
| `createAddToParentConnectionUpdater`      | Add a row to `parent.connectionField` (`Pantry.itemsConnection`)     |
| `createRemoveFromParentConnectionUpdater` | Remove a row from `parent.connectionField`, optionally evicting it   |
| `createAddToQueryConnectionUpdater`       | Add a row to a root `Query.connectionField`                          |
| `createRemoveFromQueryConnectionUpdater`  | Remove a row from a root `Query.connectionField`                     |
| `createAddToMeConnectionUpdater`          | Add a row to the signed-in user's `me.connectionField`               |
| `createRemoveFromMeConnectionUpdater`     | Remove a row from the signed-in user's `me.connectionField`          |

```typescript
const addToPantryItems = createAddToParentConnectionUpdater<PantryItem>(
  'Pantry',
  'itemsConnection',
  'PantryItem',
);
addToPantryItems(cache, pantryId, row);
```

**A cached variant is told apart by its arguments, parsed.** A `cache.modify`
modifier gets `storeFieldName`, not `args`, and Apollo serializes key arguments
in two forms (`cacheShapes.library.test.ts`): the colon form of an array-`keyArgs`
field and the paren form of an unkeyed one. `variantArgument`, `matchesFilter`
(`src/entities/shoppingList/connections.ts`), `skipUnmatchedFilterVariants`,
`skipOtherHomeVariants` and `isUnfilteredVariant` parse both; a substring match
on the name is never the test.
`cacheUpdaters.test.ts` captures the real store key off `makeCache()`, so a
fixture cannot drift from what Apollo writes.

### Removing a row

Apollo's default `read` drops an evicted entity's reference from a plain list
field, but an edge in a connection is not a reference: the remove updaters
filter the edge out and move `totalCount`, so a delete response that writes
back the deleted `{ id }` cannot make the row readable again. `evictItem: true`
evicts, releases the entity's retains and runs one `gc()`; `safeEvictMany`
evicts several with one `gc()`, since `gc()` walks the whole cache. A plain
`gc()` drops what an eviction left; `resetResultCache` only makes every watcher
re-read cold (`gcResultCache.library.test.ts`). A local-first removal hides the
row in `apply` and removes it in `commit`.

### `refetchQueries`

A cache update is instant, works offline and costs no request, so
`refetchQueries` stays off the offline-critical paths (shopping list, pantry)
and off frequent writes. It is acceptable where reproducing the result would
duplicate server logic — an aggregate the server computes, a meal plan's
derived days — on paths that are not offline-critical. `grep -rn
"refetchQueries" src/` lists the call sites.

---

## Query data preservation

A query on `errorPolicy: 'ignore'` reads `undefined` both while loading and
after a failure, so a hook that must keep showing the last good value wraps it:

| Hook                                        | Holds                                             |
| ------------------------------------------- | ------------------------------------------------- |
| `usePreservedQueryData(data, initial, key)` | Any value                                         |
| `usePreservedConnection(connection, key)`   | A connection's nodes, `totalCount` and `pageInfo` |
| `usePreservedNodes(connection, key)`        | An `edges`-only connection's nodes                |

All three live in `src/hooks/apollo/`. `key` names the SUBJECT the value was
loaded for (the variables that identify it, or the operation name for a query
with none): a value is only ever handed back for the key it was loaded under,
so switching pantry, list or category never re-serves the previous subject's
data, even when the new subject's fetch fails. Apollo's `previousData` is not
variable-scoped; a hook that falls back to it compares the data's own id with
the current subject first (`useShoppingListItemsQuery`).

```typescript
const { data } = useQuery(GetPantryDocument, {
  variables: { pantryId, filter },
  errorPolicy: 'ignore',
});
const items = usePreservedNodes(
  data?.pantry?.itemsConnection,
  JSON.stringify([pantryId, filter]),
);
```

### Catalog answers

`catalogRecipesByIngredients` and `randomCatalogRecipes` decline resync
(`refetchOn: false`) and are kept in the cache instead. The field policy in
`src/features/recipes/cache/typePolicies.ts` keeps a complete page over one the
API answered with `catalogAvailable: false`, so a refresh during an outage keeps
the list. `createAnswerNotesLink` records when each complete page arrived
(`noteCatalogAnswer`, `features/recipes/store/catalogFetchTimes.ts`). A link and
not `merge`, which also runs on a rebuilt layer and on an answer served from the
device, so a week-old page read offline would count as fresh. A reader takes its
options from `useCatalogReadOptions`: `network-only` when the held page is
degraded, `cache-and-network` when it has no recorded time or is older than the
reader's window (24 h for discovery, 7 days for a pantry item's suggestions),
`cache-first` otherwise; and `refetchWritePolicy: 'merge'`, because Apollo's
default for `refetch()` overwrites and hands the merge no `existing`. A new
catalog query reads through the same hook.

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
| `householdLeft`   | The caller leaves a home or is removed from one (`forgetHome`, `src/domain`)     |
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
`src/types/apollo-default-options.d.ts`. `createRefetchEventManager()` is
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

**A list the change feed holds opts out too**: `useListReadPolicy` reads it from
the device, and a resync reaches it through `feedEngine.catchUp()` once the queue
is idle (`docs/local-first-architecture.md` § 1a).

**A transient query opts out** with `refetchOn: false`: searches,
autocompletes, analytics, conversion and join-code previews, barcode lookups,
`CanDeleteAccount`. `__tests__/apollo/transientQueriesDeclineResync.test.ts`
fails when a Search*, Autocomplete*, \*Analytics or named preview query lacks
it. A one-shot `client.query` needs no opt-out; nothing re-runs it.

**A refresh must reach the server.** A `useLazyQuery` re-execute reuses the
observable's current policy, which the global `nextFetchPolicy: 'cache-first'`
has already switched, and `execute` takes only `variables` and `context` (4.0).
A lazy query that re-issues to refresh sets `nextFetchPolicy: 'network-only'` on
the hook (`useRecipeIngredientMatching`); a time-to-live warmer uses
`client.query({ fetchPolicy: 'network-only' })` through `fromServer`
(`src/apollo/utils/fromServer.ts`), which returns nothing while the API is
unavailable so a cached answer is never stamped fresh. Probe:
`src/apollo/__tests__/lazyReexecuteFetchPolicy.test.tsx`.

---

## A row shown offline opens

A row is the only thing the device is sure to hold of a subject, so what it opens
on offline is read from the row, by entity id.

- **An edit form** cannot run on part of its data, and a local-first edit needs the
  row's `version`. Its row (`shoppingListItem_listed`, `pantryItem_listed`) carries
  every field the form's fragment selects, and so does every writer that links a
  row. The form reads its fragment with `useFragment` by entity, not off the query
  result, so a row a list holds opens with no read. Incomplete, it shows
  `DataStateView` and no Save.
- **A detail screen** reads its full fragment by entity. When that is incomplete
  offline, it reads a complete smaller fragment by entity (`pantryItem_listed`,
  `useRecipeData_heldRecipe`) and shows `PartialDataNote` above it. A smaller
  complete fragment keeps the types strict; a partial read of the full one would
  need a guard on every field.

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
  hand-built row states the version it knows from an answer, else the one
  the cache holds, else 0, and 0 only for a row the server hasn't created.
- **`answerOrderingLink` keeps a newer row** (`src/apollo/links/`, under
  `localWritePrecedenceLink`). When an answer's copy of a row has a lower
  `version` than the one the server last gave the device, the link lays the
  device's copy over the answer before Apollo stores it: scalars, embedded
  objects (a tick is `purchaseInfo`) and the rows it points at. The answer's
  other rows still land, and rows in a list or connection land as answered,
  since nothing numbers membership. It reads the root, never an optimistic
  layer. A local write keeps its row's version, so the link never keeps a
  pending write over an answer at that version; that is the precedence link's
  job.
- **Why a link, not a type policy:** nothing in the cache sees a normalized
  row's old and new copies together (`__tests__/apollo/normalizedRowMergeProbe.test.ts`).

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
  with the subject first (`useShoppingListItemsQuery.test.ts`, "serves nothing
  of the old list once no list is selected"). `useSubscription` takes no
  `skipToken` before 4.3, so subscriptions stay on `skip`.
- **Never a fetch policy that follows store state:** a network-state change
  would re-run every query that reads it.

`loading` is true on every mount, warm cache or not
(`loadingOnMount.library.test.ts`), so a screen gates on `loading && !data`.

---

## Server events

### Event subscriptions are uncached

An event subscription is an envelope whose `node` is `__typename` + `id`, so it
runs `fetchPolicy: 'no-cache'` (`eventSubscriptionFetchPolicy.test.ts`): cached,
an event would re-create a row it announces gone as a bare `{ id }` and leave
every query over it incomplete, costing a full-page refetch. Nothing is
normalized; each handler acts on the event's `subtype` — reads a changed row
back by query, removes and evicts a deleted one through the remove updaters,
moves a row between filtered connections — because the payload says what
happened and the cache cannot. Every `useSubscription` is followed by
`useSubscriptionTransportRecovery` (`transportRecoveryCoverage.test.ts`).

### Server events, the unread badge, and write scoping

The notification feed, each row's read-state and the unread badge live in the
Apollo cache and nowhere else ([architecture.md](architecture.md) § State).
The badge is `me { notificationSummary { id unreadCount hasUrgent } }`, whose
`id` is the caller's user id, so it normalizes as `NotificationSummary:<userId>`;
`GetUnreadNotifications` and `GetNotifications` select it on `me`, and
`useUnreadNotificationCount` and the OS badge (`badgeSync.ts`) read it from the
cache. `src/features/notifications/utils/notificationCacheWrites.ts` is the one
place the transitions are applied — by the user acting locally AND by the
subscription handler. The Zustand slice keeps only `openedFromPush`, which the
cache genuinely cannot hold: a push tapped before the signed-in app is there to
mark its notification read.

**Every notification write states the badge; a local delta stands in only until
it answers.** Each notification mutation selects `notificationSummary` on its
payload, so the response lands on the same `NotificationSummary:<userId>`
record `me.notificationSummary` points at and settles the badge by
normalization — a response that states a count settles it. The local write
moves the badge by a delta BEFORE the mutation fires
(`notificationBadgeCacheUpdaters.ts`, which finds the record through
`ROOT_QUERY.me`'s `notificationSummary` and no-ops when none is cached), so a queued or
offline write shows at once; no handler applies a delta after a response. A
queued write's replay writes its response the same way. A refusal carries no
summary, so its rollback is the one delta that follows a response.

**A server-delivered event re-reads the badge.** The event carries a row's id
and new status, not what it was before, so a handler cannot know whether the
count moved; and the server counts unread notifications this device never paged
in, which a local ±1 could only approximate. `useNotificationListener` calls
`reseedUnreadCount()` on every server event instead, which re-reads
`me.notificationSummary` through the `NotificationSummary` query
(`network-only`, coalesced over 300 ms); an aggregate `BULK_*` event, whose rows
are unknown here, re-reads the unread feed (`GetUnreadNotifications`), which
states the badge too.

**The pantry's counts follow the same rule.** A local write moves
`stats.totalItems` by a delta (`adjustPantryItemCount`), the one count a row
alone can settle, and its answer states the whole `stats` (every pantry-item
mutation spreads `PantryReaders`). For a pantry the change feed holds, a pull
re-reads `stats` only when it brings a change this device does not already show
(`pantryFeed.ts`). Without the feed, every `ITEM_CHANGED` event, another
device's AND this device's own echo, re-reads the whole `stats`, header and
location tabs together, through `PantrySummaryForEvent`, coalesced in
`usePantrySubscriptions`.
The server pushes no stats event: `PANTRY_UPDATED` is pantry metadata (its
schema doc), so without the re-read a remote delete removes the row and leaves
the header and tabs counting it.

**`addNotificationToFeed` must scope its write.** `notificationsConnection` is
keyed on `filters` and `cache.modify` runs for EVERY cached variant, so the
`skipStoreField: skipUnmatchedFilterVariants({ category, unreadOnly: true })`
guard is what keeps a pantry notification out of the recipes feed
([a cached variant is told apart by its arguments](#list-membership-the-cache-updaters)).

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
constant and hashes every type-policy module, so a policy edit cannot land
without the decision. `load()` clears and returns null on any other version, so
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

### The `client.cache as InMemoryCache` cast

`ApolloClient.cache` is typed as the abstract `ApolloCache`, which declares
`restore()` and a plain `gc()` but neither `gc()`'s options nor
`retain`/`release`. One production cast reaches them (`src/apollo/logoutCleanup.ts`,
`gc({ resetResultCache: true })` after `clearStore()`); a helper narrows with
`instanceof` instead (`releaseEntity` in `cacheUpdaters.ts`). Application code
never casts.

### Adding a new paginated connection

- Use `itemsConnectionFieldPolicy()` or `mergeConnectionByNodeId()`
  (`src/apollo/cacheFieldPolicies.ts`) for merge logic, and `extractNodes()`
  (`src/utils/connectionUtils.ts`), which returns `[]` for missing edges.
- The next page is read with `fetchPage` (`src/hooks/utils/fetchPage.ts`) beside
  the watcher, not `fetchMore`: a `fetchMore` runs on the watcher, which hears no
  cache change until it ends (`usePaginatedShoppingItems.pageDuringTick.test.ts`),
  so a tick made meanwhile would show only once the page landed.
- Every document that writes a merged connection's `edges` also selects
  `pageInfo { hasNextPage endCursor }`, even for a fixed-size preview: the
  first-page merge reads a missing `hasNextPage` as "this page is the whole
  list" and cuts every other reader of the field down to it. A fragment used
  only to read the cache (`readFragment`, `useFragment`) writes nothing and is
  exempt on its own; there is no allowlist (`sharedConnectionSelections.test.ts`).
- **A complete read is not a whole collection.** A fragment that reads back
  complete holds its fields, not every row: a consumer that needs every row (a
  copy, a deduction, a total) judges `coverageOf(connection)` (`none`,
  `partial`, `complete`; `leastCoverage` across several) and acts only on
  `complete`, or says what it skipped (`copySource.ts`,
  `useGenerateShoppingList`). No gate catches this.
- **Every reader of a shared connection asks for one order**, or the order is a
  key argument. The merge keeps one cursor per entry, so a second order leaves
  the next page resuming from the wrong place (`listLinesReadInOneOrder.test.ts`
  holds `ShoppingList.itemsConnection`).
- **Where a list stands follows the latest cursor.** An answer to the cached
  `endCursor` sets `pageInfo` and `totalCount`, even with no new rows; a late
  answer for an earlier page moves neither (`pagingAfterPage`).
- A field `merge` identifies a row by its reference (`readEdgeNodeId`): a row
  selecting its parent is not stored yet when the parent's merge runs
  (`normalizedRowMergeProbe.test.ts`).
- The default `cache-and-network` → `cache-first` pair fires the network at
  once on restore, so stale persisted `pageInfo`/edges self-correct when the
  response arrives.

---

## Fragment composition & data masking

`dataMasking: true` is enabled globally (`src/apollo/client.ts`), as Apollo
recommends for every app: **per-component / per-hook colocated fragments**,
masked at runtime and in the types, materialized through `useFragment`
(anything that renders or derives from the data) or `cache.readFragment`
(one-shot reads in handlers, effects, writes and event handlers). Apollo never
masks what a cache API or an `update` callback sees. CLAUDE.md states the rules;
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
`cache.readFragment({ fragment, fragmentName, from: { __typename, id } })`
(`from` since 4.1; older writers pass `id: cache.identify(...)`, the same
lookup).

### Fragment locations

- A component / hook owns its fragment in a sibling `<Name>.graphql` file
  (e.g. `PantryDetailInfo.graphql` next to `PantryDetailInfo.tsx`,
  `useUpdatePantryItem.graphql` next to `useUpdatePantryItem.ts`).
- Naming: `<Consumer>_<entity>` (e.g. `PantryItemCard_pantryItem`,
  `useToggleShoppingItem_item`). A fragment describes one consumer's needs;
  it is for colocation, not reuse.
- Screen-level fragments compose children via spread:
  `fragment ItemDetail_X on X { ...ChildA_X ...ChildB_X /* + screen fields */ }`
  — the screen owns one fragment, children own theirs, the screen spreads them.
- Queries spread the screen-level fragment(s); mutations spread the hook-owned
  fragment.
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

| Shape                  | Prop type                                | Cache miss                   | Use for                                                                                                                                                                    |
| ---------------------- | ---------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Strict**             | `FragmentType<typeof XDoc>`              | `return null` on `!complete` | List cells (`MyRecipeCard`, `SavedRecipeCard`, `PantryItemCard`, `HomeMemberCard`, `MealPlanItemCard`, `TemplateCard`), and `MealPlanSettingsSheet` — brief blanking is OK |
| **Resilient fallback** | `XFragment`, the parent's full row       | Fall back to the source prop | Cells whose parent already reads the full entry live to sort it (`BatchListItem`, `ReviewCard`) — must render without blanking                                           |

Pass the masked ref directly as `from`. `useFragment` runs `cache.identify(from)`
internally (which reads only `__typename` + the type's key fields), so the
masked ref shape `{ __typename, id, $fragmentRefs }` and a bare
`{ __typename, id }` produce the same cache lookup.

The resilient fallback is real data only because the parent passes the full,
unmasked row:

```tsx
const fragmentResult = useFragment({
  fragment: PantryItemBatchFragmentDoc,
  fragmentName: 'PantryItemBatchFragment',
  from: batchSource,
});
const batch = fragmentResult.complete ? fragmentResult.data : batchSource;
```

A masked ref falls back to nothing but `{ __typename, id }`, and casting it to
the fragment type hides that from every read after it. A consumer handed a
masked ref takes the strict shape; one that must render offline reads a smaller
complete fragment ([A row shown offline opens](#a-row-shown-offline-opens)).

### `id` must stay visible under masking

The masked ref only carries `id` if the operation selects `id` directly. Under
`dataMasking`, a named fragment spread (`...Frag`) is hidden from its parent —
the parent sees only the fields it selects itself plus `__typename`. So a
field written as `shoppingListItem(id: $id) { ...ItemDetail_shoppingListItem }`
masks to just `{ __typename }`: the `id` is inside the (masked) fragment. The
moment that object reaches `useFragment` / `cache.readFragment` /
`cache.identify` — or any code reads `.id` off it — key-field extraction
throws `Missing field 'id' while extracting keyFields…`.

**Rule: any selection set that spreads a fragment identifying its type also
selects `id` directly** (e.g.
`shoppingListItem(id: $id) { id ...ItemDetail_shoppingListItem }`), as Apollo's
docs require of any object passed to `from`. It's free — `id` is already fetched
inside the fragment. Enforced for every operation and fragment by
`sous-chef/selects-key-field-directly`; `@graphql-eslint/require-selections`
asks for the `id` of any type carrying one but accepts it inside a spread, so it
cannot hold this alone.

### `Unmasked<>`

`Unmasked<>` appears only where Apollo's own signature carries it: the data a
cache writer round-trips through `cache.readFragment` / `writeFragment` (both
typed `Unmasked<TData>`, e.g. `writeEntityFields`, `writeLocalEntity`) and the
generated neutral rows. Never a prop, state or a hook's return that reaches what
renders. `@unmask` is Apollo's escape hatch for adopting masking in an existing
app and is not used here.

### Testing masked components

Tests wrap with `renderWithApollo` from `#/test-utils/apolloMockProvider` (so
`useFragment` has an Apollo context) and include `__typename` on the literal
fixture. For hooks that read from cache via `cache.readFragment`, seed the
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
`src/types/apollo-masking.d.ts`, without which `FragmentType<X>` is `never`.
Apollo advises against `@graphql-codegen/client-preset`: it adds runtime code,
and its type-level fragment masking conflicts with Apollo's runtime masking.

---

## Apollo Client 4.x notes

| Hook / API                                     | Since                   | Status                                                                                                                                                                    |
| ---------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dataMasking: true` + `useFragment`            | 3.12                    | **Adopted.** See [Fragment composition and data masking](#fragment-composition--data-masking).                                                                            |
| `useFragment` with an array `from`             | 4.1                     | **Adopted** through `useFragmentList` for lists of masked refs.                                                                                                           |
| `from: null` on `useFragment`                  | 3.12                    | **Adopted** for a fragment whose source may be absent (`from: x ?? null`), in place of a placeholder id.                                                                 |
| `from` on `readFragment` / `updateFragment`    | 4.1                     | **Adopted** by newer writers; older ones pass `id: cache.identify(...)`.                                                                                                 |
| `skipToken` on `useQuery`                      | 4.0.4                   | **Adopted** for queries ([Fetch policies](#fetch-policies)). Subscriptions stay on `skip` until 4.3.                                                                     |
| Modern signatures (`DeclareDefaultOptions`)    | 4.2                     | **Adopted.** `src/types/apollo-default-options.d.ts` declares `errorPolicy: 'all'` and `returnPartialData: false`, so result types carry them; manual generics are rejected. |
| `RefetchEventManager` + `refetchOn`            | 4.2                     | **Adopted** with app-owned sources. See [Resync](#resync).                                                                                                                |
| `extensions` on cache writes, read in `merge`  | 4.1                     | **Adopted** for `writePurchaseInfo` (`extensions: { local: true }`).                                                                                                      |
| Hook-level `context` on `useMutation`          | 4.0 (callback form 4.1) | **Adopted.** `localFirst` is set on the `useMutation` options; a per-call context object replaces it, so extra keys use the callback form.                               |
| `cache.updateFragment`                         | 3.5                     | Available. Most local writes need a snapshot for their revert, so `snapshotFields` + `writeEntityFields` is used instead.                                                 |
| `dataState`                                    | 4.0                     | Not used. Screens gate on `loading && !data` and classify a surface with the app's own `useDataState`.                                                                   |
| Suspense hooks                                 | 3.8                     | **Not adopted** (below).                                                                                                                                                  |
| `@defer` / `@stream`                           | 3.7 / 4.1               | **Not adopted.** The API (Apollo Server 5 on graphql 16) has no incremental delivery.                                                                                     |

### When the pin lifts

4.3 brings what this app would adopt in the same upgrade, once
`partialAfterFailedRead.library.test.ts` passes:

- `skipToken` on `useSubscription`, and `skip` deprecated on `useQuery` and
  `useSubscription`: `@typescript-eslint/no-deprecated` flags every `skip:`.
- `TypeOverrides { cache: InMemoryCache }`, which types `client.cache` and every
  `update` callback and retires the cast above.
- `variables` in an `update` callback is always defined, so `!variables` guards
  become dead branches (`no-unnecessary-condition`).
- A development warning when two queries keep overwriting each other's data
  (a cache feud).
- TypeScript 5.9 or newer.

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

## Reference implementations

- **Writes**: `useLocalWrite` (`src/apollo/pendingWrites/useLocalWrite.ts`, every local-first send), `usePantryIntake.ts` (a local-first create), `useAddShoppingRows` over `createShoppingListRow` (`src/entities/shoppingList/createShoppingListRow.ts`, the shopping-row create every add site shares), `useToggleShoppingItem.ts` (a pending write with its own `LocalWrite`), bindings to `entityFields` (plain field edits).
- **Replay reconciliation**: `REPLAY_RECONCILERS` in `src/apollo/offlineQueue/replayRegistry.ts`.
- **Resync**: `src/apollo/refetchEvents.ts`.
- **Fragment reads**: `useFragmentList` (`src/hooks/apollo/useFragmentList.ts`); `useRecipeData` for a single masked entity.
- **Cache updaters**: `src/apollo/utils/cacheUpdaters.ts`; field patches in `src/apollo/utils/localFirstFields.ts`.
- **Subscriptions**: `src/hooks/subscriptions/` and `src/services/subscriptions/SubscriptionService.ts`.
- **Error handling**: `src/apollo/utils/settleMutation.ts` (it also reports a failed write, quiet for a network failure during a known outage), `src/services/errorService.ts`, `src/utils/errors/versionConflict.ts`.
