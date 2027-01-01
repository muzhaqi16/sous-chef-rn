# Local-First Architecture

**Status:** Implemented for every write `queueLink` can replay (§10).

**Goal.** A user can add, remove, and adjust items on their own data **instantly, with no network
round-trip and while fully offline**. The API is for **syncing across collaborators and devices**, not a
prerequisite for the action. Online-only features (smart search, barcode lookup, recipe
discovery/AI, invites/sharing, auth, image upload) degrade rather than block.

This document describes how the system works today.

---

Everything below that is "on disk" — the persisted cache, the offline queue,
the store's persisted slices — is written through `storage` and `zustandStorage`
from `src/store/deviceStorage.ts`, the platform's key-value store. On mobile
that is the encrypted MMKV instance (`src/native/storage/mmkv.ts`, adapted in
`keyValueStore.ts` beside it), so "MMKV" below means device storage there. When
storage falls back to the unencrypted recovery instance, neither the cache nor
the queue is written: the queue then lives in memory for the session. How the
device shows the app (`src/store/displayStore.ts`) is the one exception: it is
written to its own unencrypted file, `backedUpStore`, which the OS backup
carries to a new phone, so nothing secret or an account's goes there.

## 1. Read path — local-first

- **Every scope a person changes offline is rows in the local replica** (`src/replica/`, §6): shopping
  lists, pantries and homes with their storage locations, meal plans and templates, the account, the
  recipes the person wrote or saved and the stores they or their homes own. The server's change feed
  fills them (§1a). Their screens read the app's own types, written in a `domain/` folder: the
  entity's data module (`src/entities/<entity>/*Data.ts`) maps the generated row types
  (`*Rows.generated.ts`) to them. None of them reads Apollo's cache for a held row. Online-only
  data reads through Apollo `InMemoryCache`,
  persisted to MMKV as one blob (`ApolloCachePersistence.ts`):
  `cache.extract()` / `cache.restore()`, so connection wrappers (`edges`, `pageInfo`) survive across
  launches. The only changes on the way are pruning `__META.extraRootIds` whose entity is gone, and
  skipping a save when no entity changed. The blob is stored with its shape (`apollo-cache-version`,
  `CURRENT_CACHE_VERSION`; a mismatch wipes it). `onCacheWrite`
  (`src/apollo/utils/onCacheWrite.ts`) wraps `cache.write/modify/evict/gc` so each re-persists it
  (debounced 3 s, then saved when idle). Cold start paints from disk. On app **background**,
  `useAppStateLifecycle` calls `flushCachePersistence()` (`ApolloCachePersistence.flushPending`) to write
  the owed snapshot immediately; a no-op when nothing is owed (see §6).
- Default fetch policy `cache-and-network` → instant cache read + background refresh; after the first
  fetch a watcher settles on `cache-first`. What the device may have missed while backgrounded, offline
  or with the socket down is re-requested by the resync (`src/apollo/refetchEvents.ts`, Apollo 4.2's
  `RefetchEventManager`). Its sources (`connectResyncSources`) are a return to the app with the live
  channel closed (or after 30 s away), the API reachable again, a WebSocket reconnect,
  leaving a household, and a screen shown again. Triggers settle together (1.5 s, at most
  5 s); the resync waits for the queue to drain, then refetches the active queries on screen that have
  not opted out with `refetchOn: false` and have not answered since the trigger. A hidden home tab
  catches up when it is shown (`docs/apollo-client-patterns.md` § Resync).
- A transient API failure does not wipe a cached read: `createHeldFieldLink` answers a read that
  failed with the copy the cache holds, and the error beside it.
- A first-page background refetch that lands **before** the queue replays an offline create cannot
  lose that item: the row is in its pending write (§2), over the page, so the page lands as it
  stands. A genuinely **server-deleted** item has no pending write holding it and drops.

## 1a. The change feed

The API answers what changed in a scope since a cursor. One shopping list is one scope, one pantry
another and one home a third; a meal plan, a meal template and the person's account (profile,
settings, dietary profile, brand lists, notifications) are scopes too; which kind carries what is
[`data-tiers.md`](data-tiers.md) § What the replica holds. The contract is
`docs/api/offline-sync.md` in `sous-chef-api`. `FeedEngine` (`src/apollo/feed/feedEngine.ts`) runs one
pass at a time, and what arrives during a pass joins it. It asks `syncScopesConnection` and `mySyncPokes` for
every kind a feed adapter registers (`FEED_KINDS`, `feedRegistry.ts`), `REFERENCE` included, since the
server lists and pokes only a kind it is asked for.

- **Triggers.** A resync, once the queue is idle (`refetchEvents.ts`), a drained queue, and
  `mySyncPokes` (`useChangeFeed`), which holds no row, so a lost poke only delays a pull. A poke for the
  position held, or naming only this device's own write, pulls nothing: a row write's answer
  states every row it moved.
- **A pass.** `syncScopesConnection` read to its last page, then each kind's pulls of what moved (at most 25
  scopes a request) and its full reads. Kinds run four at a
  time in `FEED_ADAPTERS` order: home, pantry, lists, plans, account, templates, reference data,
  recipes, so Today's gate goes first. Four, as Android's OkHttp sends at most five requests a host and
  the start-up queries need one. Each kind sends its own documents:
  one naming several kinds fails the API's validation and its query-size caps, and the API refuses
  HTTP batching; production serves HTTP/2, so the four share a connection. A kind that fails leaves
  its scopes owed while the others go on. `RESYNC_REQUIRED` reads the scope in full and pulls from the
  first page's cursor, once a pass: a server stuck answering it must not become a snapshot loop.
- **One wait holds every request** (`mayAsk`, asked before each, a full read's next page included):
  the API unavailable, or a wait the server named (a rate limit, a shed), which only ever moves later.
  Another transient fault wakes the engine after a backoff that grows with each failed pass; the
  earliest wake owed stands.
- **A page lands as rows** (`src/apollo/feed/rowFeed.ts`, `feedOnReplicaOnly`). Each kind sends
  documents of its own through the client's link chain, unmasked and never cached (`rawQuery`), so the
  links hold it like any request and nothing reaches Apollo's cache. The documents select only stored
  columns, as the feed alone fills the replica. A page's rows, its removals and the scope's position
  land in one transaction (`RowWrites.applyServer`), under the pending writes, which run again over
  them (§2). A row the page's `applied` says a waiting write reached already shows it, so that write
  leaves that row alone (`row_reached`, kept with the rows through a restart until the write settles):
  a use is taken off once, and a line someone put back after a removal stays.
- **A full read** makes the scope's server rows exactly what it lists, including a row a pending write
  holds, and dates the position. It names no `applied`, so while writes wait it asks a pull from the
  scope's last cursor which of them its rows hold, before the rows land; one named at a newer version
  than the row read is not in it. An update that adds or changes a table drops the positions of its
  kinds and keeps their cursors for this (`lapsed_cursor`). A scope never read has no cursor to ask from.
- **What no first screen waits on fills after the pass** (`fillsLater`): a recipe no held plan or
  template names. A session's first `syncScopesConnection` read leaves out the kinds that have it, so a person
  with many recipes still gets the first screen's scopes in one page; their reach is read once the
  other kinds' work is done, and a recipe a held plan names is read with the pass. Until it is held its screens read it online (`rowFirst`), the Saved list shows its
  save's card, and My recipes lists the ones held, its footer saying more are coming (`holdsKind`).
  With no position it is never pulled; it is read in full once the pass ends and the host is idle
  (`scheduleIdle`), a batch at a time, and its position is pulled by the next pass a signal starts, so
  a stuck `RESYNC_REQUIRED` costs a read a signal, never a loop. A read asked for by name (`refresh`)
  goes at once, and `whenSettled` waits for the pass alone.
- **Today's plan goes ahead of the reach** (`readFirst`, `src/features/mealPlan/offline/todaysPlan.ts`).
  A session that holds no plan covering today asks `currentMealPlan` beside its first
  `syncScopesConnection` read, so Meals today waits on neither the reach nor the kinds ahead of it.
  Every page is read before a row lands, each recipe's card with them, and the plan then reads as held
  whole (`kept_table`). The answer dates no position, so the pass still reads the plan in full. It lands
  nothing once the feed holds the plan, a write waits or the session has ended. A failed read costs
  only the head start, and a wait it is told holds the pass's requests too.
- **A full read is never a call per scope**: `syncSnapshots` reads up to 25 scopes of a kind a call,
  paged by rows across them at the server's size (no `first` is sent, so a larger page needs no
  release), and a scope's rows replace the held ones only on the page that completes
  it, with the cursor taken before them. A read that stops on a fault or a wait lands the scopes it
  finished (`readWholeScopes`); the rest stay owed.
- **Eviction takes one of two answers**: `UNAVAILABLE`, or a held scope of a kind a `syncScopesConnection` read
  named, missing from that read to its end. A fault, a partial answer or an unacknowledged create removes nothing. A scope
  with a position counts as held, and so does one whose tables are named whole without one: today's
  plan read ahead, or a scope an update left without its position. The scope's rows and its position
  leave in one transaction.
  Queued writes stay, and reach the changes not saved when their replay is refused.
- **A scope with an unacknowledged create is not pulled** (`queueStore.holdsCreateFor`): its rows would
  race the pending copy. A drained queue catches it up.
- **Not held reads as not held, never as none.** A kind is held once its reach is read and each scope
  in it read in full (`holdsKind`, `src/replica/localReplica.ts`). A read names the tables it reads, as an
  update can empty one and leave the scope's others whole. Offline, a screen whose data the
  device does not hold says so (`HeldDataGate`).
- **`Idempotency-Key` is `pendingWrite.id`**, quoted (an RFC 9651 String), stable across replays. A
  pull's `applied` settles a waiting write only when its write sets `settlesFromFeed` and it names
  that one row, dropping the pending write, as the page has placed the row; writes behind it move to
  the version it reached. Any other write replays and converges, so a miss costs a send. `applied`
  speaks for a row, not a write. A pull from no position (a null cursor) answers no `applied`, so a
  scope with no position is read in full, never pulled first, queued writes or not.
- **No event stream runs beside the feed**: its pokes are the one subscription, and what it does not
  hold is read again on a resync. A poke naming finished work
  (`WORK_SETTLED`) goes to `announceWorkSettled`, never to the feed.
- **A change of reach made elsewhere is announced** (`onReachChanged`, `useReachAnnouncements`): a
  `REACH_CHANGED` poke from another person or device re-reads the reach and says which lists or homes
  were shared or stopped being shared. One from this device, and what a catch-up finds (sign-in,
  launch, reconnect), says nothing; a scope with a position or any held row is not news.
- **A held row has one copy.** A document answered into Apollo's cache selects a replica type's key
  (`id`, `version`) and what the server computes beside it, never a column the rows hold
  (`cacheTierSelectsNoRowFields.test.ts`). An online write of held rows names them, and the server's
  poke for it names this device, so `onlineWriteCatchUpLink` catches the feed up after it; a joined
  home or list is awaited with `readInRow`. What an invite names is exempt: the invitee holds no row
  of it.
- **A signal is taken up before its request is sent**, so one landing during a pull or a scopes read
  costs another, and a failed request puts it back. Cleared after the answer, a poke landing while a
  pull was out was lost until the next trigger.
- **Positions live with the rows** (`sync_cursor`, `src/replica/feedPositions.ts`), written in the
  transaction that lands them, so a position never outruns its rows. A scope with none reads in full.

**Pantries.** A pantry, its stacks and their batches.

- **Counts are counted from rows.** `useRowPantry` counts the stacks the device holds
  (`pantryCountsOf`), and filters and orders them itself, so every filter answers offline and a page
  needs no summary read.
- **Usage rows are history**, which no scope holds: the detail screen reads them online
  (`usageRecordsConnection`).

**Homes.** A home with its ACTIVE members and live storage locations.

- **Invites, `joinCode` and `joinLink` stay online**, read by the home's invite surface
  (`useHomeInviteSurface`).
- **A home's dietary needs name their membership** (`membership { id }`), and the screen joins the
  scope's membership row, so a member's card follows that row.
- **The viewer's own membership is the member row with their user id.** The default home is the
  account row's `defaultHomeId` (`useDefaultHomeId`).
- **A location's count is counted from the pantry rows** (`useRowStorageLocations`).
- **Eviction also runs `dropHome`** (`src/features/home/offline/dropHome.ts`): the selection moves to a home the
  device still holds, with no announcement. `forgetHome` adds the announcement through
  `refetchEvents`, which imports the engine, so the feed can't use it.

## 2. Write path — the implemented pattern

A local-first write is **held on the device's rows until the server has it** (`src/replica/rowWrites.ts`).
A write's `rows` part changes the rows, and each row it touches keeps the server's copy in `row_shadow`
until the write is answered. The writes run again, in order, over the newer server rows the feed or an
answer lands, and a refused, superseded or withdrawn write is dropped, so the rows end on the server's
copy. So the change shows at once, a queued write keeps showing across a restart, and a refusal takes it
away, with nothing to undo. No local write touches Apollo's cache: a write is sent `no-cache`, and its
answer lands on the rows (`rowWritesRouting.test.ts`).

`PendingWrites` (`src/apollo/pendingWrites/pendingWrites.ts`, one per cache through `pendingWritesOf`)
hands each write to the rows; before the replica opens it holds the write unshown (`UnshownWrites`) until
the rows take it. An `optimisticResponse` cannot do this job: Apollo removes that layer when its mutation
settles, and the queue settles a queued write with a `null` result, so the change would vanish while it
waits.

**One declaration per write.** `defineRowWrite(Document, { rows, … })`
(`src/apollo/pendingWrites/defineRowWrite.ts`) pairs a document with the write it sends as: its queue
settings, its row mutator and its replay hooks, on one input type, so a send's variables, inputs and
answer are checked against that one write and a missing or mistyped input fails typecheck. A feature
lists its writes in its `*_ROW_WRITES` (`offline/localWrites.ts`, which its own hooks import and no other
feature may); the shared `#operations` documents' sit in `src/apollo/pendingWrites/sharedWrites.ts`. No
hook sends another feature's document: one feature changes another's rows through that feature's public
hook (`useAddShoppingRows`). `registry.data.ts` lists the writes, and `localWriteRegistry.ts` derives
`LOCAL_WRITES`, `ROW_MUTATORS`, `REFUSED_WRITES` and the replay tables from them, keyed by operation name,
because a write restored from the queue carries a deserialized document.

| Part                          | Member                                                                                                      | Does                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Queue settings (`LocalWrite`) | `subject`                                                                                                   | Names the row, where it is not the input's `id`, and whether it is minted or deleted     |
|                               | `orderedBy`                                                                                                 | Names what the write stays in order behind, beyond the rows it names                     |
|                               | `makes`                                                                                                     | Names the rows it makes that its input names nowhere, as a copied plan's meals           |
|                               | `reads`                                                                                                     | Names rows it needs as they are, as the lines of a list it moves: writes on one go first |
|                               | `restsOn`                                                                                                   | Names the writes whose refusal, on a row its input names, keeps that row back unsent     |
|                               | `recoverable`, `isAnswer`, `conflict`, `settlesFromFeed`                                                    | How a refusal, a stale write, a feed pull and a resend settle it                         |
| Row mutator (`RowMutator`)    | `capture`                                                                                                   | Once, as the write is made: reads from the rows what its caller did not pass             |
|                               | `apply`                                                                                                     | When made, over every newer server copy, after a restart: shows the change               |
|                               | `removes`, `leftOut`                                                                                        | Names the rows the write takes away, or its answer leaves out                            |
|                               | `commit`                                                                                                    | Once, as the answer lands: lands what the answer does not state                          |
| Replay hooks (`ReplayHooks`)  | `prepare`, `mergeReporter`, `settled`, `converged`, `gone`, `refusedRows`, `followUp`, `overwritesQuantity` | How a replay is restated and settled                                                     |
|                               | `refused`                                                                                                   | The server refused it for good, on the field given: settles what lies beyond the rows    |

Unstated, a subject is the input's `id`, minted by a `Create*Input` and deleted by a `Delete*Input`
(`queuedSubject.ts`). A batch names its list with `key`; where an entry is an `@oneOf`, `mints` names
the choice that mints, as `newRestriction` does in a save of several restrictions. A delete takes the
place of the unsent writes to its row, unless its subject says `deletes: 'afterChanges'`: a restriction's
removal states the severity the changes before it left, so it goes behind them. Replay behaviour keeps its own registries, keyed by the same operation
(`preparationRegistry.ts`, `replayRegistry.ts`): it loads unit lookups and reconcilers, and
`LOCAL_WRITES` is on the launch path.

`recoverable: false` marks a write whose `refused` hands it back to a retry of its own, as a receipt
check-in does, so it stays out of the list of changes not saved. `isAnswer` says which refusal the write
asked for, as a delete meant only for an empty list: its rows go back, with nothing said or kept.
`conflict` declares the row a stale write is compared with: its query, a fragment of the fields a write
can change, and what the write changed. The write's `baseline` holds that fragment as the person saw it, and `conflictOutcome`
(`conflictRead.ts`) compares it with the server's row.

`apply` gives the same result from the same variables, inputs and rows, because it runs again whenever
the server's copy under it changes. `sous-chef/local-write-is-deterministic` bans clocks (`todayKey`
too), id minting and store accessors there and in the helper modules it runs through: what it cannot
re-derive is read once in `capture` and goes in `inputs`, which are queued with the write, so they are
JSON. What is known only after the write is made goes in through `amend`, before the send.

A write shows everything it changes, including what the server does because of it. A check-in adds its
store to the usual stores of the household and the shopper, so those rows are in the check-in's row
mutator, and in its `commit` since the answer states no list: it shows while the check-in is queued,
survives a restart, and goes with a refusal, with no change of its own to end.

Lifecycle of a local-first mutation:

```
1. id = generateEntityId()                  // creates only: a permanent cuid2, the row's PK
2. useLocalWrite(binding, settle).send(variables, inputs)   // or its core, sendLocalWrite
   │  the rows show the change now; the mutation leaves once the earlier writes it builds on
   │  have answered (an edit behind its row's create, a version behind the write that moved it)
   ├─ applied → the answer lands on the rows; `commit` lands what it does not state; the write goes
   ├─ queued  → the write stays; the queue stores the variables and inputs and replays them
   └─ failed  → the write goes; the rows end on the server's copy
```

A replay ends the same way: `queueManager` confirms with the replay's answer, so `commit` runs for a
foreground write and a queued one alike, and the two cannot drift. A write on a row whose create was
refused is refused with it, and only the create's failure is reported.

**What the answer and `commit` owe.** A row write's answer states each row it lands whole, every column
of its table, or names it by its key; a partly held type is whole at its `reach.roots`
(`optimisticEntityCompleteness.test.ts`). A created row settles on what the answer states, so a column
it leaves out would be empty. `commit` lands only what the answer does not state, and writing one starts
from the mutation's selection: `DeleteRecipeFolder` answers a count, so its `commit` lands the saves it
moved. A removal answered "not found" counts as applied.

**A read in flight.** Its copy of a held row lands as the server's, under the pending writes, which
apply again over it, and an older copy never lands over a newer one
(`src/replica/__tests__/rowWrites.test.ts`), so no hook refetches for this.

**Where the marker lives.** `localFirst` is set once, on the hook's `useMutation` options, not on each
call. Apollo 4.2 merges execute-time options over the hook's, and a per-call `context` object REPLACES
the hook's context rather than merging into it (`src/apollo/__tests__/hookMutationContext.test.ts`), so a
call that needs another context key passes the callback form, `context: hook => ({ ...hook, key })`.
`send` hands its `settle` a context that carries the marker and the write's id, which is how `queueLink`
finds the write. `sous-chef/queueable-write-is-local-first` enforces it: a queueable write carries the
marker, a per-call `localFirst` on a hook that already sets it is redundant, a per-call context object on
such a hook drops it, and a local-first write takes no `optimisticResponse`. A helper that fires whatever
mutate function its caller passes (`createShoppingListRow`, under `useAddShoppingRows`) and `client.mutate`
callers pass it per call.

**Settling.** Under the global `errorPolicy: 'all'` a `ValidationError` / `ConflictError` **resolves**
(it's a valid union member, not a thrown error), so `onError` never fires and only inspecting the result
catches it. `settleMutation` / `settledStatus(result) → 'applied' | 'queued' | 'failed'`
(`apollo/utils/settleMutation.ts`) centralizes that decision: a queued write is no failure, a refusal
member is one. It takes the result (and `removal`, under which "not found" means applied). The payload
field and the success member are derived structurally via `apollo/utils/mutationPayload.ts`, shared with
`classifyReplayResult` (§ replay), so the foreground and replay paths apply one rule. What stays
per-site — input construction and success UX (navigate / close / toast / restock) — is irreducibly
site-specific.

**Field edits share one row mutator.** `entityFieldsMutator(tables)` (`src/replica/entityFieldsMutator.ts`)
applies fields on one row, in that row's own field names, the entries that are its table's columns; the
answer states the row, so nothing is left to commit. A document declared with it is sent like any other:
`send(variables, { entity, fields })`. A send returns the outcome rather than reporting it, because its
callers surface a refusal differently, and deciding that centrally is what produces double alerts.

### Without an account

A person who uses the app without an account (a device profile,
`src/store/deviceProfile.ts`, behind the `useWithoutAccount` flag) makes the
same writes, and nothing is sent. `queueLink` keeps each write where it would
have queued it: `PendingWrites.keep` makes the rows as shown the base rows and
drops their shadows, so nothing waits, nothing is queued and no limit applies.
The write answers as a queued one does, with a null field; a caller that tells
the person what happened asks `awaitsServer(settled)`, not for `queued`. A write
no open row store could show fails, as nothing else would hold it. What the rows
mean then is in `docs/data-tiers.md` § Rows only the phone holds.

**Packages.** A stack is kept as its packages, one `pantry_item_batch` row per
purchase with its own amount, size, date, price, store and notes. Every stock
write changes the packages first (`src/entities/pantryItem/packageRows.ts`) and
then writes the stack from what they hold, so the two cannot disagree. The rules
are pure (`domain/packages.ts`). A use takes an opened package first, then the
soonest to expire, then the oldest, and a recount moves whole packages, both as
the API's do: lower, it takes the difference as a use does; higher, whole
packages take the date of the stock they join and the part fills those already
started. A stack with no package row holds its stock on its own row, which
becomes its first package at the next change.

**Opening splits a row.** The row a package is opened in keeps its id and only
what was opened, dated by its opened life; what stays sealed becomes a row of the
same purchase under `sealedBatchId`, which the write mints so the server uses the
same id. `leftSealedBy` says how much that is: a use opens the package it leaves
part-used, a person opens one container, and food counted in pieces asks how many
(`OpenedCountSheet`), as one piece may be a pack or a slice of one. Each row is
worth what is left of it (`totalCost`); both keep the price of the whole purchase
(`totalPrice`), so it is never added up. More found beside an opened package
takes the date that package had while sealed (`dateWhileSealed`).

**A list holds a food once.** An add, or a line a new list carries, lands on the
list's line of the same food (`landLines`, `sameFood`), by the API's rule
(`lineAfterAdding`). On a line still to buy, the amount adds up in the line's
unit, a price the add states replaces the line's, and an amount in a unit
that doesn't convert goes in the notes ("+ 2 cup"). A bought line goes back to
buy with the add's amount, its purchase and its move to the pantry cleared. The
line keeps its id, so it goes to an account as one line. With an account each add
shows as a line of its own until the server answers.

### Signing in from the phone

A sign-in (`handleLogin`) from a phone that owns its rows starts the session but
lands nothing of the account over them, and opens the upload step
(`DeviceUploadScreen`). An account signed up on this phone takes the rows at
once; any other account is asked first, and "Don't add it" deletes them after a
confirmation. The question also offers to sign out, for a person who signed in
to the wrong account: the rows stay, and nothing was sent.

Writes the account left waiting on this phone in an earlier session
(§ 5) are held unshown and unsent while the phone owns its rows
(`PendingWrites.setReplica`, `processQueue`): those rows are another person's.
They show, and the queue drains, once the account has taken the phone's data. A
sign-in keeps only its own user's entries.

`FEATURE_DEVICE_UPLOADS` (`src/features/registry.data.ts`) names, for every
table a phone makes, what states its row (one create, then its details), or why
it isn't sent; a table missing from it fails the typecheck. A detail that isn't
sent is named in the table's `leavesOut` with its reason, and
`detailsAreSentOrExplained.test.ts` fails for one that is neither.
`uploadDeviceRows` reads each table once and sends each row
after the rows it names, those of its own table included (a shelf after its
fridge), under the row's id and an `Idempotency-Key` that is
the SHA-256 hex of `<table>:<id>` (the API takes 1 to 64 letters, digits, `-`
or `_`), with `skipQueueLink`, so the queue never holds them. A list holding an
amount is put in its own currency, with its budget, before its lines go: the API
makes it in the account's and refuses an amount in another. The phone records
that currency with the list's first price or budget (`priceListIn`). The list's
store and price tracking go before its lines too, as a purchase that names no
store is recorded at the list's. A line sends the store it was bought at, and
one the account does not have is recorded as none. Its schedule, template,
completion or archiving goes once every table is sent, at the version the
account reads for it.

A line moved to the pantry goes as bought and already there. Lists go before the
pantry, so that the stock a line became can name it (`shoppingListItemId`): the
two are then one purchase, counted once, and both state its price. No row names
the other on the phone; a move dates the line and its package alike, which pairs
them (`movedLines.ts`). Stock records a purchase of its own where the account
didn't take its line whole, or where it was paid in another currency than its
list's.

The account table also holds the row of an account that signed in here. Only the
phone's own person is sent (`phoneRowsOf`), as details of the account, without
the profile's empty fields: a null would clear the name typed at sign-up. An
account made elsewhere keeps its settings, and takes the diets, intolerances and
health goals the phone holds beside its own, so nothing a person must avoid is
lost. It holds one religious diet, so the phone's is named as not added where
the account has another. A save of a recipe the phone deleted isn't sent, and a
planned meal of one is named "Recipe unavailable", as the plan shows it.

A stack's create carries its first package that has the stack's own size and no
notes. Each other package is a step of its own (`pantry_item_batch`): a create
with `shouldForceAdd` under the package's id, which joins the stack, or a
restock where the package has notes or portions of its own, which only a restock
states. A stack whose packages all go on their own opens empty. A package used
up or thrown out is not sent, an opened one arrives closed, and one with no date
stays undated. A refused stack is named once, not for each package (`partOf`).

`ALREADY_EXISTS` counts as sent, as only this phone's row can hold the id; a
passing failure waits (for the connection, or the backoff the queue's error
policy gives) and sends the same row again. A create refused for good names the
row and skips each row that names it; a refused detail names the row as added
without some of its details, and the rest of it still goes. The stored device
profile records the last step answered, so a launch, or a later sign-in to the
same account, resumes from there and sends nothing twice.

The screen says that adding isn't moving while the phone is offline, from a
row's third failed try in a row, and when an error ended the run, which Try
again starts again. While it sends, it offers to sign out only then, which keeps
the rows and the position. A row store that would not open ends the run too, and
each try opens it again: rows that can't be read are never taken for none. A session on its way out sends nothing more, so a row it
fails isn't taken for refused.

That position holds only for rows no one changes, so from its first send until
the person closes its end screen an upload keeps the phone's person out
(`phonePerson`). The welcome screen offers both ways on: sign in to finish it,
or go on without an account. Going on, or signing in to another account, leaves
the upload, and an account may then hold the phone's ids: a resend under them
answers as the first send did, or is refused as another account's. So each later
upload sends the rows as a copy (`rowCopies.ts`), with every id the phone gave a
row or a food replaced, wherever it is named, by one derived from the upload's
own id, which a resumed run derives again.

Once the person has seen what wasn't added, the rows are emptied, `ownsRows`
turns off, the profile is forgotten and the account's row is read again; the
feed then reads the account in full. An account with no currency takes the
region's then, as the phone's own may still have been on its way.

A device profile that can't be read counts as one: the phone still owns its
rows, under the same person where the record still names them, and they go to an
account as a copy (`storedDeviceProfile`).

## 3. Identity — client-generated permanent ids

Rather than temp-ids + server reconciliation, **the client mints the real id at create time** and sends
it as the create input's `id`. `generateEntityId()` (`src/utils/generateEntityId.ts`, backed by
`@paralleldrive/cuid2`) returns a **cuid2** matching the backend's current `@default(cuid(2))` format.
The server's id check (`DATABASE_ID_REGEX`, in `sous-chef-api`'s
`packages/core/src/utils/validators/schemas.ts`) accepts both cuid2 **and** the older cuid v1
(`c` + 24 chars), so ids minted by a previous app version stay valid; only new ids use cuid2.

Consequences (this dissolves the entire temp-id problem class):

- **Idempotency via the primary key.** A re-sent create (lost-after-commit) carries the same id; the
  server resolves it find-by-id → update → no duplicate. No temp→real remap, no `idMapping`, no ghost
  rows, no edge re-keying.
- **Cross-entity offline refs** resolve immediately because the real id exists from creation.

The same cuid rides the create input as `input.id`, and its replay sends the same input.

## 4. Optimistic-offline appearance

A create writes the whole row, so a newly-added item is visible immediately and survives a
fully-offline create. In a replica scope, its `rows` part builds the row as its table's row type
(`<Table>Fields`): the table's default (`<TABLE>_DEFAULTS`, which `scripts/generate-row-tables.mjs`
writes beside the table from the feed's selection and the SDL), under what the create knows, with each
online-only entity it names (a catalog item, a user's profile) read from Apollo's cache by
`cachedRecord` (`src/replica/cachedRecord.ts`) over the neutral record the defaults' `records` give. For
a catalog item that record starts from the copy a held line, stack or recipe ingredient carries
(`src/entities/item/heldItem.ts`), which outlives a restart. The capture context hands the write the
cache. An entity two or more features write keeps what builds its row in `src/entities/<entity>/`, so
every add surface builds the same row:

- **`createLocalShoppingListItem(id, fields)`** (`src/entities/shoppingList/items.ts`) — what a line
  create knows. Barcode, pantry detail and filtered pantry add through `useAddShoppingRows`.
- **`completeLocalStacks`** (`src/entities/pantryItem/localStackRow.ts`) — created stacks, complete for
  every screen reading a stack, list and detail.
- **`localBrand`, `localStorageLocation`** (`src/entities/brand`, `storageLocation`) — the nested
  record a pending edit names: as held, else complete enough that no row reads a hole.

**A pantry use moves the amount a person reads.** `amountLeft` is the server's, and `amountLeftOf`
(`src/entities/pantryItem/domain/stockDisplay.ts`) is the client's copy of its rule for the moments before an answer, so
`heldStockFields` (`src/entities/pantryItem/stockRows.ts`) writes it beside `displayAmount` and a screen never
computes one. An amount goes in by the units' own factors, else by what one of the stack's packages holds
or divides into (`stackAmountIn`): 250 g is a quarter of a kilo, and half of a 500 g bag. One that only
the food could compare (a cup of flour kept in grams) leaves the row where it is until the server
answers, the write queued as usual; without an account it is refused before it is written. A whole package moves what is inside by the
stack's own per-package figures. A use remembers its unit in the same pending write; waste, a transfer and a
gift do not. With an account, batches are the server's, so a stack is part-used when it holds more than the unopened
packages the server last counted (`stockBreakdown.fullPackages`): two half-used bags read 5 lb, not
1 bag. `heldStockFields` keeps that count between answers: a use lowers it only once no part-used
package is left, since the server draws those first, and a restock adds its whole packages. Every
answer replaces the pending write's row, so a mutation that moves stock returns `amountLeft` and
`fullPackages`, or the row falls back to the old read when the write drops.

**Four figures, one stack.**

- `quantity` is the physical count, a part-used package counted whole (the API's `countOf`).
- `heldQuantity` is the exact fraction held, each batch by its own size (the API's `packagesHeld`).
- `stockBreakdown.fullPackages` is the unopened count.
- `remaining` (the net weight) and `remainingPortions` are what is inside.

A use stated in what is inside moves all four before the answer where every package holds the same, as
one batch's always do: its packages scale with its contents, whichever is drawn (`heldAfterDraw`). A
64 fl oz carton less 8 fl oz is 56 fl oz, 0.875 carton held, one carton, none unopened (USE-02); two
16 oz packs less 12 oz are 20 oz, 1.25 held, two packs, one unopened (USE-04). Where batches hold
different sizes only the total and `amountLeft` move at once, and the rest comes with the answer, which
says which package was drawn. An acquisition keeps the size it was bought in, so a 24 oz jar
restocked beside a 16 oz one adds 24 oz and restates neither (IN-05). A use in a unit the device cannot
convert changes nothing until the server answers, and the row shows the amount entered, "4 oz waiting to
sync" (`usePendingUses`); a use the device can prove is never held behind it (USE-05). The figures are the example catalog's
(`__tests__/helpers/fixtures/pantryTrackingFixtures.ts`), asserted in `usePantryItemActions.test.ts`
and the pantry `localWrites.test.ts`.

**From one batch.** The use and waste sheets take the batch they were opened on: what it holds is their
cap and their "all", and a use from it shows no hint of the order packages are drawn in. A use (`targetBatchId`) moves that
batch with its stack, as the server draws it: depleted once empty, split where it opens a package (the
food held by weight or volume opens whole), and still sealed where only whole packages went; all it holds is sent as `usageAmount: { isWholeStack: true }`. A whole batch thrown out is `WastePantryItemBatch` (`wasteBatch`), which marks it
wasted and takes what it held off its stack; part of one is a waste use from it. Which batches moved,
their dates once opened and their versions are the server's, so every write that moves a stack's stock
answers with all its batches (`restatedStack_batches`), a restock, an add, a count, a move and a cook
included.

**Stock checks.** `useStockCheck` reads `Pantry.stockToConfirm(limit: 5, today)`: at most five stacks
in the server's order, each with its `stockConfidence(today)` level and reasons. Both are views no
mutation owes, judged on the viewer's day. The check (`StockCheckSheet`, opened from `StockCheckEntry`
behind `pantryTrackingFoundation`) sends only the rows answered. Closing it is deferral, which moves
nothing and confirms nothing. A saved round or Not now puts the entry away until the household's next
day (`useStockCheckEntry`): each answer brings the next stacks in doubt, so the entry would otherwise ask
again at once. One `recordPantryStockCheck` carries the check's `checkedAt`, an
idempotency key, and each row's `version`, so a queued check keeps the time it was made, a
replay applies nothing twice, and a row whose stack moved since fails alone with `VERSION_CONFLICT`. That
row stays in the sheet to be counted again; the absolute count moves only onto the version the device's
own earlier write on that stack returned, as every queued write does, never onto another member's change
(CHECK-03), and accepted rows stand (REL-02). Its local write (`recordPantryStockCheckWrite`) sets each answered
row's absolute count ahead of the answer:

- **Still have** moves nothing.
- **A different amount** (`SOME_LEFT`) counts the stack in the fields Fix the count uses (`StockCountFields`): how
  many, how full the open package is where it can be judged by eye (`openPackageOf`), and where any
  beyond the record came from. A count left as recorded is Still have, and none at all is Gone.
  What was just bought goes in the same entry (`found.newStock`), as it does in Fix the count's one
  request: the server records the purchase whole, then the count.
- **Froze it** adds its move to the row's entry (`storage`), applied after its answer and count.
- **Gone** (`USED_UP`) and **Threw it out** (`THREW_OUT`) set zero.
  A count stated with what the packages hold (CHECK-04: one carton holding 40 fl oz) sets at once what
  the server records for it: the packages as stated, what they hold, and what is held as that over the
  package size (40 of 64 fl oz is 0.625 of a carton), each package by its own size where the device holds
  the stack's purchases (`countedStockFields`). Where it doesn't, the server owns that arithmetic. The ledger meaning is the API's:
- A different amount records an adjustment of the difference (10 eggs found as 6 is a correction of 4, CHECK-01).
- Gone is a correction to zero, never consumption.
- Threw it out is waste.
- Still have is a confirmation with no movement (CHECK-02).
  A confirmation does not force the level HIGH: the answer reads the stack's confidence again. The sheet
  keeps its answers in component state only, so a session end leaves nothing behind (REL-03).

**Cooking.** A recipe is cooked one way, from its planned meal: `useRecipeCookingActions`
under `CookMealSheet`. The sheet scales each draw once, by servings / `Recipe.servings`, and the
confirm sends one `markRecipeAsCooked` with `shouldUseExactStacks`, the stacks drawn and a cooking-log id minted
once and queued with it, so a replay converges on that log and draws nothing twice. Its row mutator
(`cookRows`) draws what the device can prove at once, as a use does; a draw only the server can
convert waits. COOK-01's 12 eggs and 64 fl oz less 4 eggs and 16 fl oz read 8 and 48 at once and after
any replay. A planned meal's cook names the meal and its version (C4), and the meal shows done with its
`cookingLogId` when the answer lands (COOK-02, `docs/meal-planning.md`). A draw stops at what its stack holds,
so the result is read from the rows the cook recorded (`cookOutcome`), never from what was asked:

- a stack another member emptied records no row, and is reported not deducted;
- a short draw states what it took ("Only 3 pc Eggs was left", COOK-03);
- rows past the answer's page are read while the cook is still the recipe's newest log, and a row that
  could not be read is reported as neither drawn nor undrawn.

A queued cook says only that it will sync. Nothing is cooked again to make up a short draw.

**A created row is COMPLETE, and stays so once it settles.** A create writes
every column, from what it knows, else an online answer, else its table's
default. Its answer lands as the server's copy of the row, so it states every
column of its table: one it leaves out would be empty once the write settles,
offline included. `__tests__/apollo/optimisticEntityCompleteness.test.ts`
reads every row write's document against the generated tables, so a field added
to a table reaches every write whose answer lands that row.

A nested online-only entity (`item`) is read from Apollo's cache by
`cachedRecord`, through the named fragment the feed spreads for it: a field the
cache holds whole is taken, one it holds in part keeps what a held row states of
the item, else its default. Of two copies of an item the newer `version` wins.

An edit that names a nested record holds to the same rule: `localBrand`
(`src/entities/brand/localBrand.ts`) returns it complete, as held or from what
the form shows, and a typed name shows under an id of its own. It lives in the
write's rows, so the answer replaces it. A unit is never minted: a write names
one by `{ id }` or a canonical `{ symbol }`.

The shopping add path is shared rather than copied:

- **`useAddShoppingRows`** (`features/shoppingList/hooks/useAddShoppingRows.ts`) is the one door, from
  any feature: `addRow({ listId, row, line, fallback })` for one line, `addRows` for a batch the API
  accepts in slices, each settled on its own and reported once to `onBatch`. Under it,
  `createShoppingListRow` (`features/shoppingList/offline/createShoppingListRow.ts`) holds the whole lifecycle
  of one row: mint the id, hold the row as a pending write, send `AddItemToShoppingList` local-first,
  settle with `settleMutation`. It returns `{ id, outcome, failure, data }`, where `id` is the row the
  line landed on (the server's when it folded the add into a line it held, else the minted id), and never
  presents the failure, so each surface keeps its own success and error UX. Only `useAddShoppingRows`
  calls it. A row names the item its line names, unless it states its own `itemId` (a scanned line
  naming a product record still names the record's item).
- **Catalog merge** — when the server folded the line into a row it held (a different id), the minted
  row was only ever the write's, so it goes with it, and `addRows.commit` lists the row the answer
  names. On replay, `reconcileShoppingAddReplay` moves the writes queued behind it (§ 7).

**Success is decoupled from `result.data`.** A queued create resolves with `data: null` and no error —
that counts as success (the write stays; the queue replays). A **real error** or a **non-success
payload** (e.g. `ConflictError` / `ValidationError`) settles `failed`, and the write goes.

## 5. Offline queue

- **`queueLink`** (in the link chain, after `errorLink`/`authLink`, before transport) queues a mutation
  on the replay allowlist — `localFirst` opt-ins or the operations registered for replay
  (`REPLAY_PREPARATIONS`, `hasReplayPreparation`) — when:

  - (a) the device is offline (`shouldTreatAsOffline`: NetInfo says offline and nothing has proven the
    API reachable);
  - (b) the reachability breaker is open (`apiReachable === false`);
  - (c) it names a row an undelivered queued write changes (`getUndeliveredIds`: pending, replaying or
    parked for re-auth), as its subject or a parent (`dependencyIdsOf`), or one of the two raises
    the version of a row the other goes in order on (`raisedBy`: a cook, and a count of a stack it
    draws on). Sent at once it would overtake that write: an edit before the create it names, or a
    second write at the same base version. It queues behind it (`queuedReason: 'behind-queued'`) and
    `drainAfterPass` sends it next. A write still on its way online holds later ones by the same
    rows (`PendingWrites.send`), and the drain holds those behind a deferred entry by them too;
  - (d) a `localFirst` write sent online gets no result: a network error or a 5xx. A 502, 503 or 504
    also counts towards the breaker, as the API is not there; a 500 says one request broke;
  - (e) a `localFirst` write sent online is refused with a wait: a rate limit, or a shed (the API's
    `SERVICE_UNAVAILABLE` naming a `retryAfter`) (`queuedReason: 'asked-to-wait'`). It holds what it
    covers for that wait plus up to a fifth more, so devices told the same second spread out
    (`queueManager.holdDrain`): one operation's own budget holds that operation's writes, and the
    client's budget (it names a `limiter`) or a shed holds every drain. Until it ends, a replayable
    write it covers is queued without being sent (`drainHoldMs`). A shed is the API answering, so it
    never counts towards the breaker. No dialog shows; the write's rows stay.

  Offline, a mutation NOT on the allowlist fails fast with `OfflineRejectedError`, an honest immediate
  failure instead of a ghost replay on reconnect; with only the breaker open it is forwarded and
  surfaces its own error. On success it calls `queueManager.requestDrain()` (covers API-recovery where
  `isOnline` never flipped). GraphQL/validation errors pass through to the hook.
  A write that needs an identity or a session (`isNeverQueued`, from its `defineOnlineWrite`) is never
  queued: it goes straight to transport, though an identity write made while the API is out of reach
  is refused with `OfflineRejectedError` like any online write. A queue at `MAX_QUEUE_SIZE` (500) with
  nothing terminal to evict refuses the enqueue, and `withdrawUnqueueableWrite` withdraws the local
  write.

- **`queueStore`** persists the queue to MMKV, user-scoped: each entry's operation name and variables,
  never its document. Survives restart. A reloaded entry is sent as this build's document for its
  operation (`MUTATION_DOCUMENTS`, which codegen writes from every `.graphql` mutation); an entry whose
  operation this build does not declare is dropped on load. The persisted `context` is an **allowlisted subset** (`localFirst`
  only) — the live Apollo operation context carries client internals that don't survive JSON
  serialization (functions silently drop; a circular value would make the MMKV write throw and lose the
  enqueue). Idempotency rides on the stored pending write's id, sent as `Idempotency-Key`, not
  on the context. The store also exposes `subscribe()` + `getPendingCount()` (`useSyncExternalStore`-compatible)
  so UI — the offline banner's pending-changes count — reads live queue state without polling.
- **`queueManager`** replays **in insertion order, holding back only dependents** — the queue is
  append-only from one user's actions, so insertion order IS causal order, and an entry the server
  did not accept holds back every later entry that names its subject or its parent
  (`PARENT_REFERENCE_KEYS`: the home a pantry joins, the pantry or list an item joins, …) while
  unrelated entries continue. A transport-class deferral (unreachable, 5xx, `INTERNAL_SERVER_ERROR`,
  pacing, `CLIENT_UPGRADE_REQUIRED`) pauses the pass instead, since every later entry would meet it too;
  only a row-scoped one (`QueueError.entryScoped`: a union member or batch row answering `RETRY`, an
  unbuildable replay, a `RESOLVE`) lets the rest replay. An entry parked for re-authentication still
  holds its dependents, and a session token that revives parked entries during a pass triggers one
  more pass.
- **The server's `disposition` decides.** Every refusal states one (a union error's field, a batch
  row's `failure.disposition`, `extensions.disposition` on a top-level error), so a code newer than
  the build still settles; `classifyError` reads a code only where the client has a recovery of its
  own. `RETRY`, or no answer, defers and resends under the same `Idempotency-Key`, honouring
  `retryAfter` (`OPERATION_IN_PROGRESS`: an earlier send under the key still runs). `FAIL` goes to
  the changes not saved, and takes precedence over a 5xx status; `OPERATION_ID_REUSED` (a key sent
  with other input) and `ALREADY_EXISTS` (a minted id another row holds) are the app's own faults,
  reported as errors. `RESOLVE`
  depends on the channel. A union member goes to the changes not saved, which is the choice it waits
  for; a version conflict settles from the row first. At top level the auth family refreshes,
  `CLIENT_UPGRADE_REQUIRED` pauses the pass, and anything else defers for that entry and is counted
  as a fault below: a queue resends its stored variables, so an update cannot cure a
  `BAD_USER_INPUT`, and nothing else would tell the person. `AUTH_ACCOUNT_SUSPENDED` is `RESOLVE` on
  the wire and refused here, as no refresh clears it.
- **A fault the server cannot name.** A resolver crash answers HTTP 200, `data: null`,
  `INTERNAL_SERVER_ERROR`. Masking hides a crash on one input from an outage, and a fault after a commit
  reads the same, so the write defers and `QueuedMutation.faults` counts it once per drain. Met again
  once the server has answered something else cleanly, the fault is scoped to the entry, so the rest of
  the pass runs. After 5 faults over at least an hour with the server answering, the write gives up
  (`serverAnswers.ts`). `GRAPHQL_VALIDATION_FAILED` defers too, scoped to the entry and not counted: a
  build sends its own document, so an API deploy or an app update cures it, and its dependents hold
  behind it. Otherwise the bound on a pending entry is `expireStalePending`'s age horizon, the
  replay window. Either way the entry goes through the failure handler to the changes not saved.
  The horizon is the API's: its daily `idempotency-key-cleanup` job deletes keys past
  `offlineLimits.replayWindowDays`, after which `claim` takes the same key as new and the write
  applies again. `replayWindow.ts` follows a shorter window and never exceeds this build's 90 days.
  It reads the window only when a pending entry is past the API's 30-day offline promise, so an
  ordinary drain spends no round trip, and an unanswered read keeps the limit. A retry's
  `overwrites` carries a versioned write past its lock too. So past it the list offers only Discard
  (`isPastSyncWindow`), and a retry keeps the entry's age in `agedFrom`, as it renews nothing on the
  server. A create or a plain edit could replay safely; one rule covers every change.
  Two rewrites happen at **enqueue time** in `queueStore.addMutation`: the latest move per item wins,
  and a delete supersedes the pending or parked non-create writes whose only subject is the deleted
  row (a create minted on the device goes with it, and neither is sent), but a create that went out,
  whose row the server may hold, and one a later queued write needs: a list deleted with lines queued
  for it is created, filled and deleted in turn. Writes to
  one entity queued from the same base `version` are replayed in turn: once one lands, the next is moved onto the
  version the server returned instead of conflicting with its sibling. That holds for each row the
  landed write names and each whose version it raises (`raises` in `replicaScopes.mjs`): a cook, a
  package opened or one thrown out raises its stack's. A row its answer states and it did not raise,
  as the list of a ticked line, moves nothing on, so another member's change of it is still met as a
  conflict. A converged answer is the row
  as it stands, so past one step it carries another device's change: the writes behind it keep their
  version and meet that as a conflict. A create the server merged into
  a row it already held (`outcome: MERGED`) moves every write still queued against the minted id to
  the surviving row, at its version; the server refuses the minted id from then on. Two kinds are not
  moved: a queued removal of the minted row is dropped, since removing the surviving row would remove
  stock the person never saw (they are told, `queuedRemovalKept`), and a write that overwrites the
  quantity or unit the merge combined (`MERGED_QUANTITY_OVERWRITES`) is refused as a conflict. An
  adoption's `restate` rewrites what a moved write states: taking off a restriction added here, or making
  it milder than the one the account held, goes out at a severity that one isn't at, so the server
  refuses it as changed elsewhere. Both moves are
  written to the queue itself, so a restart mid-drain keeps them. Retries use exponential
  backoff + jitter;
  an auth error forces ONE token refresh and then retries through the same bounded counter. A failed
  refresh PARKS the entry (`AUTH_ERROR`) until a new session token revives it (`onSessionToken`); a
  parked entry the 24 h terminal cleanup ages out goes through the failure handler. A rate
  limit or a shed, on a replay or a first send, holds every drain until its `retryAfterMs` plus
  up to a fifth more (`drainNotBefore`). Triggers: `useOnlineQueueSync`
  (offline→online), `useAppStateLifecycle` (every return to `active`), `onUserChange`,
  `onSessionToken`, the resync's `whenIdle`, `drainAfterPass` (a write queued while a pass runs) and
  the drain-on-recovery above. At drain start, an entry a killed process left PROCESSING goes back to
  PENDING. An answer, with what it does to the writes still waiting, is stored in one write
  (`queueStore.atOnce`), so an app closed meanwhile never sends the entry again without them. A replay
  times out after 30 s. A network/server error that exhausts in-run retries stays
  **PENDING** (never silently FAILED); only a real (validation) error → FAILED.
- **Failed-mutation entity identity is derived from the cache, not maintained.** The failure
  handler names the entity's `__typename` in its toast, and needs it to evict for a write the rows do not hold;
  `extractEntityInfo` reads it off the normalized cache key (`TypeName:<clientId>`) at failure time.
  Client ids are globally-unique cuids, so the cache is the source of truth. No per-operation map
  exists; an entity that isn't cached yields null and the handler skips the evict — the next refetch
  heals.
- **Replayed results are payload-classified** (`classifyReplayResult`, `queueErrorPolicy.ts`) — the
  replay-side counterpart of the foreground `settledStatus` rule. Under `errorPolicy: 'all'` a
  server refusal RESOLVES as an error union member (`ValidationError` / `ConflictError` / …) rather than
  throwing; without classification a rejected replay would be marked SUCCESS and its commit would
  keep a change the server refused. A rejected payload routes through the permanent-failure pipeline
  (drop + toast + dequeue, via `ReplayRejectedError` → the registered failure handler). A write
  that already committed answers its success payload with `converged: true` and the rows as they
  stand, so it is treated as applied; every write selects `converged`
  (`@graphql-eslint/require-selections`). A resend whose first answer cannot be restated answers
  `AlreadyApplied` (`RESULT_UNAVAILABLE`: its row is gone; `SECRET_SHOWN_ONCE`): **converged** — the
  write goes, the entry dequeues as success, and the resync after the drain shows what the server
  holds. Matched on the typename; a `ConflictError` is a real conflict → rejected.
  A batch settles row by row from `failure.disposition`, its results matched by position. The rows
  that landed are confirmed first. A resend under the key answers what the first send did, so a
  failed row can never land under it: the operation's narrower (`FEATURE_REFUSED_ROWS`) makes the
  failed rows a write of their own under a new key, and a row that landed is never counted again.
  A list create's lines go on as an add to the list it made (`NarrowedEntry.mutation`), since a
  create resent for a list that exists is refused. The results are `results`, or a list create's
  `itemResults` (`elementResultsOf`; codegen writes `ELEMENT_RESULT_FIELDS` from the schema).
  Rows answering only `RETRY` reopen that write and defer the entry (`BatchRowDeferredError`); any
  other refused row sends it to the changes not saved (`BatchRowRefusedError`). Online, a batch's
  refused rows are `Settled.refusedElements`, each by its place in the request, which the sending
  hook names to the person through `refusedNames`; `refusedElement` is the first of them. A write refused after waiting keeps each
  row's own code and field (`QueueError.rows`), so a list of adds can say what is wrong with each. A delete of several rows settles as one of those
  the server took, so a refused row comes back with all that was under it, and one the server did not
  find counts as gone (`refusedElementsOf`).
- **An answer can leave part of a write to send.** An add of something the person restricts already
  answers the restriction as the account holds it, so a stricter severity asked for is still to land.
  The write's `followUp` (`FOLLOW_UPS`) makes that a write of its own, saved behind its entry before
  the entry settles and sent next, ahead of the later writes to its row. It reads the rows before those
  writes move to the surviving row: one the person has since taken off, or made milder than the account
  holds it, is not raised. An answer online is followed the same way, before its entry settles
  (`followAnswer`); one that comes once its sender's session has ended settles nothing, and the write
  goes again at that person's next sign-in. A guest's data going to an existing account raises it in
  its upload (`sendAfterCreate`). One rule decides for both (`restrictionRaises.ts`).
- **A replay refused because its row is gone can settle silently.** A write that declares `gone`
  (collected into `GONE_REPLAYS`, `replayRegistry.ts`) treats a replayed `NotFoundError` as settled:
  its reconciler removes the row and what sits under it locally, and the entry dequeues with no
  failure toast, since the user's intent (read or gone) already holds. Notification mark-read
  declares one, and so does every delete of a row the server may have erased: a stack, list, list
  line, recipe, meal plan, template, or a meal on either, which goes once the replay window has
  passed, and a pantry or storage location, which goes with its home. Removing several list lines
  needs none: the server ignores a line that is gone.
- **Replay reconcilers read the UNMASKED result.** Data masking applies only to the value
  `client.mutate` returns, so `executeMutation` captures the payload in an `update` callback and hands
  that to `reconcileReplaySuccess`; a reconciler reading the returned value sees fragment spreads as
  `{ id }` only (list totals included).
- **A version conflict is decided from the row.** A stale `version` is refused as `ConflictError`
  coded `VERSION_CONFLICT` and applies nothing. For a write that declares `conflict`, the queue reads
  the row `network-only` and compares each field the write changed (`conflictOutcome`):

  | The server's row                                                                | Outcome                                                                                                                                     |
  | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
  | Every field holds what the write sent                                           | **Landed**: a lost reply, or both agreed. The write goes, nothing is reported, and the writes behind it move on as after a converged answer |
  | Every field holds what was sent or what the person saw                          | **Merge**: sent again at the row's version, nothing reported. The writes behind it meet the row themselves                                  |
  | Any field holds neither, or the write has no baseline or declares no `conflict` | **Clash**: the server's row stands, and the write goes to the changes not saved                                                             |

  A read that cannot run defers the entry. A row that moves again on each of 2 resends is a clash.

- **A local-first write is saved before it is sent.** Online, `queueLink` stores the entry as
  `PROCESSING` (`queueStore.journal`), forwards it, and removes it on any answer. With no answer, from a
  network failure or a 5xx, or refused with a wait (a rate limit or a shed), `handBack` turns it `PENDING` and the drain
  carries it. The drain's reset
  leaves an entry this run is still sending, by an in-memory set, and writes on its row wait behind it.
  Killed mid-send, the entry is still `PROCESSING` at the next launch: `restore` shows it on its rows, and the
  first drain returns it to `PENDING` and replays it. A create resolves to the same row, and a delta or
  an update converges on its key. A write that cannot be stored,
  with storage or the queue full, goes anyway, and `offline_queue_journal_failed_total` counts it.
- **Onboarding's setup waits for the account to be read.** Offline with nothing held, it cannot tell a
  new account from one that holds a home or an invitation, and a local-first create cannot be merged
  later. So setup (`OnboardingSetupRunner`, beside the questions) never creates on a guess: it sets
  `accountSetupOwed`, the questions go on, and `OwedAccountSetup` at the app root finishes setup once the
  reads answer. The kitchen step, which needs the pantry, offers to read again meanwhile.
- **Changes not saved keep what the server would not take.** `handleQueueFailure` drops the write, so
  the row ends on the server's state, and marks the entry `QueueStatus.REFUSED`, where it stays until
  the person acts: on the Changes not saved screen, reached from the toast's action and from a banner
  in Profile while any exists. `REFUSED` is not replayed and takes no place in `MAX_QUEUE_SIZE`,
  `cleanupTerminal` and eviction pass it by, and the sign-out warning counts it. It belongs to its
  account as a queued write does: it survives a session end, and a deliberate sign-out or a change of
  account clears it. Writes on a refused create's row follow it unsent (`heldBy`): the list shows the
  parent, and its retry or discard takes them along. So does a write that `restsOn` a refused one, as a
  move to the pantry does on a store correction of its lines, if it was made before the refusal; one made
  since is sent. A batch follows only by the elements held, parted by the entry that holds them
  (`partedByHolder`, over the write's `refusedRows` narrower): the rest goes at once, and each held part
  settles with its own parent. It follows whole where it needs the held row itself, has no narrower, or
  went out before, as its key stands for what it sent. A write with a retry of its own
  (`recoverable: false`) is never held: it goes whole, and what is refused goes back to that retry.
  The list says how many changes wait for each. `retryRefusedChange` returns the entries to
  `PENDING`, newest, with `overwrites` set, and shows them on their rows again (one refused with
  `OPERATION_ID_REUSED` under a new key, as the server refuses its old one each time). Such a write goes out
  at the version of each row it states as the server last stated it to the device (`atHeldVersions`),
  and on a conflict one that declares `conflict` goes at the version read, with no comparison, as the
  person chose it. A count also places anew what is beyond the record (`retryCountAsItStands`). The toast and the list
  name the change the same way (`nameOfChange`). A retry that finds the row
  gone stays listed with discard as the only choice (`namesNoRow`).
- **Queue-health telemetry** at each drain: `offline_queue_depth` + `offline_queue_oldest_age_ms`
  gauges, `offline_queue_conflicts_total` (version conflicts met) and
  `offline_queue_permanent_failures_total` counters.

### Replay as queued (`prepareReplay`)

A queued write replays as the canonical mutation it was queued as — the API's contract (sous-chef-api
`docs/api/offline-sync.md` § Replaying through the canonical mutations) makes each one safe to send again:

| Queued write                                                            | Why a re-send is safe                                                                                      |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Create with a client-minted id (`CreatePantryItem`, the batch adds, …)  | the id is the row's PK: a re-send converges and returns the row, or answers `AlreadyApplied` if it is gone |
| Update (`UpdatePantryItem`, `UpdateShoppingListItem`, quantity, toggle) | by key: a re-send converges on its key; a new key at a stale version is `VERSION_CONFLICT` (§ 5)           |
| Delete (`DeletePantryItem`, `RemoveItemFromShoppingList`)               | converges: `converged: true`, the entity `null`                                                            |
| Cumulative change (the pantry deltas)                                   | at-most-once by its key: a re-send converges and returns the row                                           |

What a replay restates is only what the device knows better by then. `prepareReplay`
(`src/apollo/offlineQueue/prepareReplay.ts`) looks the operation up in `REPLAY_PREPARATIONS`
(`preparationRegistry.ts`), which also names the writes `queueLink` takes offline without the caller's
`localFirst` opt-in. Every send, a replay's too, is recorded as it went out (`sent`) and goes again the
same until it is answered: the API refuses other input under a key it may hold. A resend the server
refuses, whole or in some of its rows, left the key unspent, so it is restated once where the device
would state it otherwise by then, such as at the version the row has now.

- **Units** (`withCurrentUnits`, `replayPreparation.ts`): every `UnitRefInput` the input holds, however
  deep (each sits under a field named `unit` or `…Unit`), has its symbol captured when the write is
  queued (`replayInputs['unit:<id>']`, else read from the held units), since an id the vocabulary repair
  retired cannot be re-resolved and a symbol can. A batch line's replay names its units by symbol. A single
  row whose symbol was captured keeps its ids until a refusal names one retired, since an id still names
  a unit renamed since, which its captured symbol no longer does.
- **A shopping line's unit** (`inTheLineUnit`, `features/shoppingList/offline/`): an add with no
  amount leaves the line's unit to the server (its item's unit, else a piece), so until the add is
  answered the line names none, and an update made meanwhile states the line's amounts in pieces,
  marked `inLineUnit`. It queues behind the add (§ 5), and its replay states them in the unit the
  add's answer landed on the line. Online, an update made while the add is on the wire is sent at
  once (§ 5's open gap).
- **A pantry create** (`preparePantryItemCreate`, `features/pantry/offline/`) replays with
  `shouldForceAdd: true`, so a stack for the same item and unit another member added meanwhile absorbs it
  (`outcome: MERGED`) instead of refusing it (§ 7).
- **The day** (`$today`) is always the replay's: it only dates the totals the response reads back.

`offline/` is public to the queue and closed to other features (the `feature-queue` element in
`eslint/boundaries.js`).
Shopping quantity rides the `FlexibleQuantity` scalar (`string | number`, e.g. `"1/3"` or `2`); pantry
quantity is a plain `Float`.

## 6. Persistence

**The queue is the only store a local write needs.** The cache on disk holds what the server said, plus
the reference data offline reads use:

1. **The offline queue** (`queueStore`, `apollo-mutation-queue`, user-scoped by
   `apollo-queue-current-user`). Written synchronously on every enqueue and change: each entry's
   operation name, variables, and its pending write's id and inputs. It is the durable record of what
   the server has not taken (§5). At launch `restorePersistedCache` hands it to `pendingWrites.restore`,
   so every queued write shows on its rows from the first paint. A sign-in does the same
   (`queueManager`), since a session end cleared the pending writes.
2. **Raw cache persistence** (`ApolloCachePersistence` + `onCacheWrite`).
   No local write reaches Apollo's cache, so none reaches the blob. It is re-persisted debounced ~3s and flushed on app **background** via
   `flushCachePersistence()` (§1). A kill inside the debounce loses only server data the next read
   brings back, never a write, so this store may be slow, late or lost without harm, which is what lets
   an asynchronous storage port carry it.

**Nothing is warmed ahead.** The replica's scopes, the recipes a held plan or template names
included, are filled by the feed; what stays online is read when a screen opens it.

Persisted Zustand state holds no server data, only the device's own history and choices that
offline reads lean on: the items search answers carried (`sous-chef-seen-items`, ids only; an
item picker reads their details from Apollo's copy of those answers, after the items the held rows
name), the catalog freshness stamps
(`sous-chef-catalog-fetch-times`), the catalog recipes opened here
(`sous-chef-opened-catalog-recipes`, as opening one needs the API), the receipt draft (`sous-chef-receipt-draft`, so a scan made offline
survives a restart), recipe captures (`sous-chef-recipe-captures`), and what the product counts need: the suggestions opened
(`sous-chef-opened-suggestions`) and the events not sent yet (`sous-chef-unsent-events`). The root store restores only
the keys it still persists, so a key it drops leaves state at the next launch.

**Local replica.** Shopping lists, pantries and homes, with storage locations, meal plans and
templates, the account with its notifications, and the reference data every account shares
(`REFERENCE`: the `offline_limits` root, `unit`, `currency`, `category` and `store_chain`) are held
as rows in one
encrypted SQLite database (`src/replica/`, opened by `src/replica/localReplica.ts` over every scope a
feed adapter declares), and only there: [`data-tiers.md`](data-tiers.md). Each kind's feed lands its pages there (§1a). A write declared with
`defineRowWrite` changes rows through its `rows` part (§2), and the kernel derives `ROW_MUTATORS` from
every feature's `*_ROW_WRITES`. An entity's data module reads rows through `useTableRead`, cached by
the tables' versions: `useRow`, `useRows` and `heldRow` (`src/replica/useRow.ts`) by id, Drizzle for
the rest. They answer the generated row types, whole or not at all, and the module maps them to the
app's types before a hook returns them.

Every query outside the kernel is Drizzle: `rowDb(store)` over the query tables generated beside each
`RowTable` (`shoppingListItemRows` in `listRows.generated.ts`), and a write filters with
`edit.select(rows, where)`. A generated check fails to compile when a query table's select type
drifts from its row type. Screens read while rendering, so `rowDb` is a synchronous Drizzle session over
the database port (`src/replica/rowDb.ts`); Drizzle's own op-sqlite driver is async only. Only the kernel
writes SQL: `src/replica/` (shadows, positions, reach, the by-id `readRow`, the held rows a feed
counts in `heldRows.ts`) and the database port (`sqlString` in `docs/rules/restricted-syntax.md`).

The store opens with the rest of the persisted state, in launch's restore step (`restoreReplica`),
ahead of the pending writes, so its rows and positions are back before any reader or the feed asks.
Where it did not open, those screens say the store is unavailable, and a read fails until it opens. The
open is synchronous, as op-sqlite is: the key is drawn (HKDF-SHA256) from the device key storage already
read, and handed to
SQLCipher raw, since a random key needs none of the PBKDF2 stretching a passphrase gets on every open. A
file another key wrote is made anew, as MMKV discards one. The store holds for the process; a session end
empties it in place (`secure_delete` overwrites what goes), and the pending writes clear and come back
through the client's own. A scope no account owns (`keptAcrossSessions`, only `REFERENCE`) keeps its rows
and position, so only a device's first sign-in reads it. Until it lands there, a row naming a unit reads
the unit as null and shows none: a stack still shows its amount, the server's reading, and an action
worked in its unit (use, recount, edit) waits for it (`withItsUnit`).

## 7. Reconciliation & idempotency

- **By PK.** The cuid is `input.id` on create and on its replay; the server keys the row by it, so
  online success and queued replay converge on one row.
- **By key.** Every local-first write's key is its id, minted once in `begin`, so it travels with
  the write through the queue. A resend under a spent key writes nothing and answers the
  row as it stands with `converged: true`, whatever version it names. So `rebasePending` moves the
  writes behind it, on each row it states a version for (a stock check's each entry), only past this
  write's own step, and `updateRow.commit` files a tick by the answer.
  A conflict rolls the claim back, so a merge resends under the same key. An entry an older build
  queued has no key and settles through § 5's re-read. Every write's document reads `converged`
  (`@graphql-eslint/require-selections`).
- **Shopping catalog-merge.** `addItemsToShoppingList` is `@@unique([shoppingListId, itemId])` — if a
  client-created item resolves to a catalog item already on the list, the server keeps the **canonical
  row's PK** and increments quantity, so the returned `serverId` may differ from the client cuid. The
  minted row was only ever the write's, and `addRows.commit` lists the row the answer names, so a merged
  line never leaves a ghost beside the canonical row. On replay, `reconcileShoppingAddReplay` moves the
  writes queued behind it to the kept row (§ 5). Custom (non-catalog) shopping items always keep the
  cuid.
- **Meal-plan items converge on a natural key.** The server returns the existing row for a matching
  (mealPlanId, date, mealType, recipeId). The answer lands as that row and the minted one goes with
  the write, which has no `commit`; `reconcileCreateMealPlanItemReplay` moves the writes queued behind
  the minted id.
- **Copied meals converge on a computed id.** A plan's copy is one `CreateMealPlan` naming its source
  (`copyMealsFrom`), so no request states a meal's id: the device and the server each compute it from
  the new plan's id and the source meal's (`copiedMealId`). A change to a copied meal, queued behind the
  copy, names the row the server made.
- **Replay parity holds by construction.** `commit` runs for a foreground answer and a replay's alike,
  so `REPLAY_RECONCILERS` is left with what only a replay has: moving the writes queued behind a merged
  row onto the survivor. A queueable mutation takes no `update` of its own, which no replay would run
  (`src/apollo/apollo-queued-writes.d.ts`: given one, `useMutation` returns nothing to destructure).
  A removal's `commit` also covers the other half: it takes the edge out of its connection before it
  evicts, so a response that writes the deleted `{ id }` back cannot make the row readable again.
- **Pantry duplicates — decided locally.** `createPantryItem` never merges: it REFUSES with
  `DuplicatePantryItemError` and writes nothing. The key is `(pantryId, itemId, deletedAt: null)` — location,
  unit, expiry and brand are not part of it, and `shouldForceAdd` joins the held stack instead. A queued create
  replays with `shouldForceAdd: true` (§ 5): a stack another device added meanwhile absorbs the quantity and
  comes back as `outcome: MERGED` under its own id, and `commit` lists that row in place of the minted
  one.
  So the add sites ask the device first, via `findHeldPantryItemDuplicate`
  (`entities/pantryItem/pantryItemData.ts`): every stack the device holds carries its `itemId` and
  `itemName`, so the server's key is reproducible locally with no round trip. Quick-add matches on the catalog id
  and the unit the add would create, and restocks through its own pending write; an add whose unit is
  unknown is left to the server.
  The details form has no catalog id, so it matches on the name (and on the unit when one is picked, since a
  blank unit resolves to the held stack's) and only ever PROMPTS on that match. A match means no create is fired at all — nothing to undo on reconnect.
  The server refusal remains the BACKSTOP for what the device cannot see: a collaborator's add the feed
  has not brought yet. The
  barcode scanner keeps server-only detection — its UPC lookup is `network-only`, so it has no offline path.
  When the backstop fires, the pending write goes and the add sites differ:
  the details form and the barcode scanner prompt restock / add-anyway, while the sheet's **quick-add
  silently restocks the existing row by 1** and corrects its eager "added" toast.

## 8. Connectivity — two failure modes, one signal

`NetInfo → networkSlice.isOnline` detects _device internet_, not "our API is reachable." The
predicates in `networkSlice.ts` combine it with the API's own reachability, `apiReachable`, which is
tri-state: `true`/`false` once proven, `null` untried since the link dropped.

- `shouldTreatAsOffline = !isOnline && apiReachable !== true`: NetInfo says offline and nothing has
  proven the API reachable. A `/health` success while NetInfo says offline proves NetInfo wrong.
- `isApiUnavailable = apiReachable === false || shouldTreatAsOffline`: the server cannot be reached.
  This is the app's one meaning of offline. A feature reads it through `useIsApiUnavailable`, and
  `isOnline` itself stays in transport, because it reads as online through an API outage on working
  Wi-Fi (`no-restricted-syntax` `rawConnectivity`). With no account it is always true, so copy that
  says why reads `useUnavailableReason`: `'offline'` or `'needsAccount'`.

**API down while online (timeout / captive portal / gateway):** the **`apiReachabilityBreaker`** circuit
breaker (`closed | open`) drives `apiReachable`. `networkStatusLink` (above `retryLink`, so one outcome
per operation) feeds it: a real response → success; a network error, a 502, 503 or 504, or a write queued
after one (`queuedReason: 'network-error' | 'gateway-fault'`) → failure. A 500 counts as nothing, as it
says one request broke. A write queued without touching the wire and an
`OfflineRejectedError` count as nothing. The first failure while closed fires one `/health` probe at
once: a success forgives the blip, a failure opens the circuit (3 consecutive failures open it anyway,
for an environment with no `/health`). While open, a `/health` probe loop (20 s, backing off to 120 s,
jittered) closes it on the first success, which drains the queue. `useOnlineQueueSync` resets it when the
device comes online; going offline calls `onDeviceOffline()`, which leaves `apiReachable` `null` and
starts probing.

Who reads what:

- **`offlineReadLink`** (first in chain) answers a query from the cache itself (`readQuery`) while
  `isApiUnavailable`, so blocked queries never reach `retryLink`/`errorLink`. On a cache miss it
  answers an `offline.noCachedData` error when `shouldTreatAsOffline`; with only the breaker open it
  forwards the miss as an organic probe, so a failure there is a real network error.
- **`queueLink`** queues replay-allowlisted mutations when offline or the breaker is open (§5). The two
  differ for the rest: offline they fail fast; with only the breaker open they are forwarded and
  surface their own error.
- **`queueManager.processQueue`** skips replay while `isApiUnavailable` (a replay to a down API would just
  fail and re-trip the breaker); recovery (`requestDrain` on breaker close) re-drains.

## 9. Failure handling & UX

- **Offline indicator.** `OfflineStatusPill` (`components/molecules/OfflineStatusPill.tsx`) sits inline
  in each screen's header and fades in once a cause has held for 30 s, so a
  passing hiccup shows nothing. No toast announces a transition: `OfflineTransitionAnnouncer`
  (`components/atoms/`, mounted once in `App.tsx`) reads it to a screen reader only. Both read
  `useOfflineStatus`, so they cannot disagree. They cover **both** unreachable cases — device offline AND API-down-while-online
  (the reachability breaker) — with distinct i18n'd messages
  (`offlineBanner.*` keys, pluralized). When the queue has PENDING entries the message carries the
  **pending-changes count**, read live via `usePendingMutationCount()` (`useSyncExternalStore` over
  `queueStore.subscribe`). The cause is the store's debounced `offlineBannerCause`, so a message does
  not rewrite itself mid-display.
- **What a screen shows offline.** One of three, and never a fourth that reads as absence. **Held:**
  the read is complete, so the screen is as it was. **Partly held:** a row the device lists opens on
  what the row holds, and a note says the rest needs a connection. **Not available:** `useDataState`
  classifies the miss as `offline` and `DataStateView` says so. A miss is not "no meals planned", "not
  found" or an empty list: those come only from an answer. No gate holds this, so each screen fixed
  for it has its own test.
  A search with no held match says the wider search needs a connection (`useNoMatchCopy`), unless the
  device holds the whole set.
- **Permanent failure.** `registerQueueFailureHandler` (`apollo/offlineQueue/queueFailureHandler.ts`)
  is the one registration, made from `useCoreStartup` (`src/bootstrap/`). `handleQueueFailure` refuses the
  write (`pendingWrites.refuse`: its `refused`, then its rows go back), toasts the user in the app's own
  copy and **removes the entry from the queue**. A write the rows do not hold evicts the entity it created or
  changed instead — its subject, as its descriptor states it or its input's name implies (`queuedSubject.ts`), never a
  parent or source it merely names. Once the drain pass settles it re-reads the active queries, so a
  refused update's row shows the server's value.
- **Reconnect ordering.** The resync that follows a reconnect waits for the queue to drain
  (`queueManager.whenIdle()`, § 1), so a refetch reads what the queue sent. A screen that MOUNTS during
  the drain still runs its own first `cache-and-network` fetch, whose held rows land under the pending
  writes.
- **Network errors** on an opted-in mutation queue silently; they raise no alert.
- **The replay reads the CODE.** `queueErrorPolicy.classifyError` decides withdraw-vs-park from a
  failure's code, so anything thrown on the session path is a `SessionError` carrying one: a bare
  `Error` reads as an unknown permanent failure and withdraws the write. Measured on a device — of
  three writes queued across one revoked session, only the one whose failure carried a code survived.
- **Only a missing unit row is stale.** A `NotFoundError` on the unit resource triggers a vocabulary
  refresh and a retry; `UNIT_INVALID` does not. The API defines it as the unit being invalid for the
  operation (no conversion route, a fact the food does not record, a measure the stack cannot
  express), none of which a refresh clears — and the replay re-sends the same unit, so retrying only
  delays the withdrawal. The interactive path refetches the ranked units so the user can pick another.
- **Nothing is carried forward for an older build.** An older build does not work against the
  current API, so the queue converts nothing an older build stored: an entry is sent as this
  build's document with its variables as stored (§ 5), and the API refusing it withdraws it
  through the reported path.
- **Not yet shipped:** a uniform offline-degraded affordance for online-only features.

## 10. Scope

**What works offline is declared beside each write, never listed here** (the rule:
`docs/data-tiers.md` § What works offline). Every mutation is one of two kinds:

- **A local write**: `defineRowWrite` in its feature's `offline/localWrites.ts` (the account's in
  `sharedWrites.ts`), listed in that feature's `*_ROW_WRITES`. It shows on the device's rows at once
  and the queue replays it (§2, §5).
- **An online write**: `defineOnlineWrite(Document, { needs })` in its feature's
  `offline/onlineWrites.ts` (the kernel's in `sharedOnlineWrites.ts`), listed in `*_ONLINE_WRITES`.
  Sent while the API is unavailable, `queueLink` refuses it at once with what it needs, and never
  queues it.

`everyWriteDeclaresItsOfflineClass.test.ts` fails on a mutation declared neither way, or both. The
API's classes (`@offlineSafe`, `@offlineReview`, `@onlineOnly`) say what a client may queue: a client
may be stricter, never looser. Codegen reads them from the installed `@muzhaqi16/api-schema`'s
`offline-classes.json`, the version it takes the schema from, into `OfflineClassOf` and
`QueueableMutationField` (`mutationDocuments.generated.ts`): `defineRowWrite` refuses the document
of a mutation the API keeps `ONLINE_ONLY`, and the generated file fails typecheck on a mutation the
API does not class. Reads are not declared: a held scope is read from its rows, and an online
read made offline is `useDataState`'s `offline`.

Worth knowing beyond the pattern:

- **Shopping list create** writes the list's row, so a list created offline takes items at once (the
  drain holds them behind its create). Known limit: the list-settings screen for a fresh offline
  list still needs the network for collaborator/share fields.
- **One default** (a pantry, a list, a storage location): a write that makes its row the default takes
  it from the held one in the same change (`takingDefault`, `src/replica/oneDefault.ts`).
- **Suggestions:** the dismissal's row hides the suggestion; a refusal drops it and Undo's own write
  puts back exactly that entry, never a refetch. Undo is sent only after the dismissal settles, so a
  queued pair replays in order.
- **Pantry granular deltas** (`AdjustPantryItemQuantity`, `RestockPantryItem`, `CreatePantryItemUsage`,
  `OpenPantryItemBatch`, `WastePantryItemBatch`, `ConvertExpiredPantryItemToWaste`) are relative, so entity-id
  idempotency can't dedupe them: the server records each write's `Idempotency-Key`
  in the delta's transaction, and a replay answers the row with `converged: true`.
- **A move to the pantry** mints its stack's id as a hint, honoured only where the move creates a
  stack: a pantry already stocking the item is restocked, and the answer names that stack, which the
  writes queued on the minted one move to. The batch move hints every line it moves, so a resend
  whose first answer was lost is answered again.
  A moved line leaves the list, though the answer states it: `removes` names it gone. `keeps` names the
  lines a batch answer failed, which come back.
- **Home create** writes the home and a placeholder owner membership as rows, until the server's
  answer lands (`createHomeRows`).
- **Usual stores:** an owner's writes replay in the order they were made (`orderedBy` names the
  owner's list), and an answer's list of fewer than 20 replaces that owner's held rows (`leftOut`).
- **Meal plans:** an item create that collides on (mealPlanId, date, mealType, recipeId) returns the
  existing row.

Replay is insertion-ordered and dependency-aware, so dependents queued behind a parent-entity create
(items in a new list, meals in a new plan, meals referencing a new recipe, items in a new pantry)
replay only after their parent has landed — the drain reads the parent reference off the input
(`dependencyIdsOf`), so no per-feature special-casing, and an online write naming one queues behind it.

## 11. Server contract (verified)

- **Client-supplied `id`** is accepted on every named client-create input: `CreatePantryItemInput`,
  `BatchAddShoppingListItemInput`, `CreateShoppingListInput`, plus `createHome` /
  `createStorageLocation` / `createMealPlan(Item)` / `createMealTemplate` / `createRecipe` (top-level).
  Format: cuid2 (`DATABASE_ID_REGEX` also accepts legacy cuid v1 and 24-char hex); omitted → Prisma `@default(cuid(2))`. Note `createShoppingList`
  (like `createHome` & co.) answers a duplicate replay with its row and `converged: true`, and adds
  only the lines its first send missed that carry their own id or key.
- **Every canonical mutation is safe to re-send** (§ 5): creates by id, updates by version, deletes
  converge, deltas by their key. A create that lands on a held row reports `outcome: MERGED`
  and returns the surviving row; later writes naming the minted id are refused.
- **The feed says what changed** (§1a, `docs/api/offline-sync.md` § Catching up from the change feed):
  a pull answers a scope's changes since a cursor, a deleted row in `removed`, hard-deleted ones too,
  and in `applied` the rows this device's own writes reached. The log keeps at least 30 days; a cursor
  older than what it holds answers `RESYNC_REQUIRED`. Pokes are best-effort and delivered at most once.
- **A read outside the feed says none of that**: no cursor, nothing of what was deleted, and no signal
  of which of this device's writes it includes. So the client orders its rows by `version` (§12) and
  resyncs by refetching what is on screen (§1).

## 12. Edge cases handled

- **Lost-response duplicate** — prevented by the PK (same id → find-by-id → update).
- **Ghost temp rows / temp→real remap** — eliminated (no temp ids exist).
- **Add-then-edit/delete offline** — the real id exists immediately; later ops reference it; the queue
  sequences per-entity by that id.
- **Catalog-merge id divergence** (shopping) — the minted row is only the write's, which goes when the
  write is answered; `addRows.commit` lists the row the answer names, and
  `reconcileShoppingAddReplay` moves the writes queued behind it (§4, §7).
- **`totalCount` / stats drift** — the replica counts from its rows, so a refused write's counts leave
  with it, and an answer that states a count settles it with nothing adjusted on top.
- **Rejected-create phantom** — a non-success payload resolves under `errorPolicy: 'all'` without
  throwing; `settleMutation` reads it as `failed` and the write goes, so a server-refused create never
  lingers (§2, §4).
- **First-page refetch of a multi-page list** — an entry an insert or reorder pushed past the refreshed
  page stays held until a page that covers it is refreshed (`mergeAuthoritativeFirstPage`,
  `src/apollo/cacheFieldPolicies.ts`), so `fetchMore` resumes without skipping it.
- **App-kill at any moment** — the queue holds every write it was handed (§6), and the rows apply it
  again over the server's copy, so a restart can show no stale local value.
- **A read already in flight when a local-first write is sent** — it would answer with the state from
  before the write. Its copy of a held row lands as the server's, under the pending writes, which apply
  again over it, so the change stays (§2). A document Apollo caches selects no held row's columns, so
  its answer has nothing of the write to undo.
- **A page of a list** (`context: { page: true }`, sent only by
  `src/hooks/utils/fetchPage.ts`) is never answered from the device, which holds the list already shown
  and none of the page's rows: `offlineReadLink` treats it as a miss. Offline, `usePagination` does not
  send it. The list stays as it is, `PaginationFooter` says why, and the page loads once the server
  can answer, which it does not count as a failure.
- **An answer older than the row the device holds** — answers can arrive out of order, so a read that
  left before another member's change (or before the person's own confirmed change) can land after it.
  `answerOrderingLink` keeps the device's copy of any row whose answer carries a lower `version` than the
  server last gave the device, and lets the rest of the answer land. Every network read selects
  `version`, so every row it judges carries one. A held row's copies are ordered by the replica, which
  keeps a newer copy over an older answer (`src/replica/__tests__/rowWrites.test.ts`); the link judges
  what Apollo stores (`normalizedRowMerge.library.test.ts`).

## 13. Key files

| Area                                               | File                                                                                                                                                                                                             |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client id generator                                | `src/utils/generateEntityId.ts`                                                                                                                                                                                  |
| Queue intercept                                    | `src/apollo/offlineQueue/queueLink.ts`; a write's subject and parents: `queuedSubject.ts`                                                                                                                        |
| Queue store (MMKV)                                 | `src/apollo/offlineQueue/queueStore.ts`                                                                                                                                                                          |
| Replay                                             | `src/apollo/offlineQueue/queueManager.ts`                                                                                                                                                                        |
| Replay preparation + registry                      | `src/apollo/offlineQueue/prepareReplay.ts`, `replayPreparation.ts`, `preparationRegistry.ts`                                                                                                                     |
| Feature replay preparers                           | `src/features/pantry/offline/replayPreparers.ts`                                                                                                                                                                 |
| Replay payload classification + retry error policy | `src/apollo/offlineQueue/queueErrorPolicy.ts`                                                                                                                                                                    |
| Pending-changes count (banner)                     | `src/hooks/offline/usePendingMutationCount.ts`                                                                                                                                                                   |
| Queue triggers                                     | `src/hooks/app/useOnlineQueueSync.ts`, `src/hooks/app/useAppStateLifecycle.ts`                                                                                                                                   |
| Permanent failure (refuse + toast)                 | `src/apollo/offlineQueue/queueFailureHandler.ts`                                                                                                                                                                 |
| Pending writes                                     | `src/apollo/pendingWrites/pendingWrites.ts`, `unshownWrites.ts`, `defineRowWrite.ts`, `localWriteRegistry.ts`; `src/replica/rowWrites.ts`; each feature's `offline/localWrites.ts`                               |
| Cache persistence (debounce + `flushPending`)      | `src/apollo/offline/ApolloCachePersistence.ts`, `src/apollo/client.ts` (`flushCachePersistence`)                                                                                                                 |
| Background flush trigger                           | `src/hooks/app/useAppStateLifecycle.ts`                                                                                                                                                                          |
| Shared shopping writers                            | `src/entities/shoppingList/items.ts` (`createLocalShoppingListItem`), `src/features/shoppingList/offline/createShoppingListRow.ts`                                                                               |
| Replay reconcilers                                 | `src/apollo/offlineQueue/replayRegistry.ts` (`REPLAY_RECONCILERS`), `queueReplayReconcilers.ts`, each feature's `offline/replayReconcilers.ts`                                                                   |
| Change feed engine and scope adapters              | `src/apollo/feed/feedEngine.ts`, `feedRegistry.ts`, `rowFeed.ts`; `src/features/shoppingList/offline/listRowFeed.ts`, `src/features/pantry/offline/pantryRowFeed.ts`, `src/features/home/offline/homeRowFeed.ts` |
| Resync after foreground / reconnect                | `src/apollo/refetchEvents.ts`                                                                                                                                                                                    |
| Local row writers (`cachedRecord`)                 | `src/replica/cachedRecord.ts`, each table's `<TABLE>_DEFAULTS`; `completeLocalStacks` (`src/entities/pantryItem/localStackRow.ts`), `src/entities/item/heldItem.ts`                                              |
| Field-edit write                                   | `src/replica/entityFieldsMutator.ts`, `defineRowWrite.ts`, `useLocalWrite.ts`                                                                                                                                    |
| Write-outcome settling and classification          | `src/apollo/utils/settleMutation.ts` (`settleMutation`, `settledStatus`)                                                                                                                                         |
| Row write answers state their rows whole           | `__tests__/apollo/optimisticEntityCompleteness.test.ts`                                                                                                                                                          |
| Offline indicator                                  | `src/components/molecules/OfflineStatusPill.tsx` (in each screen header), `src/components/atoms/OfflineTransitionAnnouncer.tsx` (mounted in `App.tsx`), both reading `src/hooks/ui/useOfflineStatus.ts`          |
| Query short-circuit when offline                   | `src/apollo/links/offlineReadLink.ts`                                                                                                                                                                            |
| API-reachability circuit breaker                   | `src/apollo/links/apiReachabilityBreaker.ts`, `networkStatusLink.ts`                                                                                                                                             |
| Unified `isApiUnavailable` predicate               | `src/store/slices/networkSlice.ts`                                                                                                                                                                               |
| Primary add hooks                                  | `src/features/shoppingList/hooks/mutations/useAddShoppingItem.ts`, `src/features/pantry/hooks/usePantryIntake.ts`                                                                                                |
