# Data tiers — decision record

Decision record, 2026-11-30. It governs where the app keeps data, and in what order the data still in the wrong place moves.

## The decision

**Apollo is the transport, and the cache for online-only data. It is not the offline database.**

Data lives in one of two tiers:

| Tier        | Holds                                                                                   | Filled by                                                               | Changed by                                       |
| ----------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------ |
| **Replica** | Every entity a person can change offline                                                | The API's change feed (`syncChanges`, `syncSnapshot`), and nothing else | Row mutators, sent through the one offline queue |
| **Cache**   | Online, query-shaped data: catalog search, discovery, AI answers, receipt parsing, auth | Apollo queries                                                          | Online mutations                                 |

The replica is an encrypted SQLite database (op-sqlite with SQLCipher); its engine is `src/replica/`. Apollo Client stays the GraphQL transport for both tiers.

## The rules

- **One tier per entity.** An entity lives in the replica or in the cache, never in both. A cache-tier document does not select a replica entity; it reads one through the owning feature's hooks.
- **The feed decides membership.** An entity joins the replica when a feed kind covers it. Without a feed kind, there is nothing to fill or correct its local copy, so it stays in the cache, and its writes are online-only until the API adds one.
- **A scope moves whole, and its Apollo path goes with it.** When a scope moves, its feed adapter, shards, type policies, local-write bindings, entity writers and selector halves are deleted in the same change. Nothing is left dormant behind a flag.
- **A write that crosses scopes moves with all of them.** Move-to-pantry and receipt check-in change lists and the pantry in one action, so those scopes move together.

## Why

Apollo's normalized cache is a response cache. Used as the offline database, every write and every new field spreads across:

- the documents that read it;
- the per-variant connection writers;
- the fillers;
- the pending layers;
- the gates that hold them in step.

On 2026-11-30 that was 84 local-write bindings and 10,094 lines in the offline kernel (`src/apollo/{pendingWrites,offlineQueue,links,feed}`). It had taken 193 commits since September.

The spike that moved shopping lists into SQLite rows measured the difference:

- the five list writes went from 961 hand-written lines to 338;
- one list cell re-rendered per tick instead of about 72;
- held lists were ready at launch in about half the time: 203.5 ms against 409.5 ms (median) on the iOS simulator, and 699 ms against 1,460 ms on a Galaxy S22 Ultra.

Moving one scope alone deletes none of the kernel, and leaves a permanent hybrid. The cost only goes when the last offline scope leaves Apollo.

**Considered and not chosen:**

- **The status quo:** the cheapest today and the most expensive per change from here on.
- **Apollo with SQLite persistence:** it moves the persisted blob and keeps the write machinery, which is the cost.
- **An off-the-shelf sync engine:**

  - PowerSync fits the client, but needs its own service, Postgres replication and sync rules beside the API's feed.
  - TanStack DB is closest to this design, but was a release candidate at the time.
  - Zero has no offline writes, Replicache is in maintenance, WatermelonDB had not released since April 2025, and RxDB's React Native SQLite storage is paid.

  The engine's API is kept narrow (tables, transactions, watches, mutators), so one of these can replace it later.

## How the replica stores what it holds

- **Nested entities.** A value object the row owns, such as purchase info or an amount, is a JSON column, replaced whole. A reference to another replica entity is an id column: a list line holds `listId`, a pantry item its `pantryId` and `storageLocationId`. A reference to an online-only entity, such as a catalog item or a user, is a snapshot of the fields the row reads, refreshed by the feed.
- **Schema changes.** Each table is brought to its definition on open, compared with SQLite's own schema: a new column is added in place, and a removed or retyped one rebuilds the table, keeping the columns that kept their type. Held data survives an app update; a changed scope reads in full once the server is reachable.
- **The web host.** The `RowDatabase` port is synchronous, and stays so: the web host will run sqlite-wasm in memory on the main thread, persisted asynchronously to OPFS (`docs/web-host-decision.md` § The follow-up).

## The order

1. **The foundation** (`local-replica-foundation`):
   - the engine moves out of `src/apollo/`;
   - its correctness gaps close;
   - held data survives app updates;
   - launch telemetry ships on today's path, as the cutover's control.
2. **The three feed scopes together** (`move-feed-scopes-to-local-replica`): shopping lists, pantries and homes, with storage locations. Their Apollo paths are deleted.
3. **The scopes without a feed kind:** meal plans, recipes (favourites, custom recipes), custom catalog entries (stores, usual stores, suggestions), profile and preferences, notifications. Each joins the replica filled by a full read on reconnect (below), one change per scope.

| Scope                                | Feed kind | Answer (API, 2026-12-01)                       |
| ------------------------------------ | --------- | ---------------------------------------------- |
| Meal plans and templates             | None      | Withdrawn 2026-11-03                           |
| Recipes (favourites, custom recipes) | None      | Withdrawn 2026-11-03                           |
| Profile and preferences              | None      | Withdrawn 2026-11-03                           |
| Stores, usual stores, suggestions    | None      | Out of the `HOME` kind under the same decision |
| Notifications                        | None      | None planned                                   |

On 2026-11-03 the feed was stopped at `SHOPPING_LIST`, `PANTRY` and `HOME`. A new kind needs a measurement first: that refetching an area on reconnect is too slow, or leaves people acting on stale shared data.

**Decided with the user (2026-12-01): a full read on reconnect.** These scopes join the replica like the feed scopes: their rows are local, their writes are local-first through the one queue. With no feed, the replica is filled by a full read of the scope when the app reconnects (`RefetchEventManager`'s resync), replacing the scope's rows in one transaction under any pending writes. A change another device makes shows at the next reconnect. Online-only writes were turned down as against offline-first, and reopening the API's decision waits for a measurement that a full read is too slow or too stale.

## What goes when the last scope leaves Apollo

- **The engine pieces:**
  - the pending layers and the Apollo side of the local-effect interface;
  - the per-variant connection writers;
  - the optimistic fillers (`generate-optimistic-fillers`).
- **The gates:**
  - `optimisticEntityCompleteness`;
  - `find-stale-cache-fields`;
  - `listedFragmentsCoverCells`.
- **Persistence:** the shards and their position bookkeeping in `ApolloCachePersistence`.
- **The readers fragments** (`src/graphql/readers/`), where only replica entities used them.

## Removal milestones

| Transitional code                                                | Added by                | Removed in                         |
| ---------------------------------------------------------------- | ----------------------- | ---------------------------------- |
| The import from Apollo's persisted cache                         | The three-scope cutover | The release after the cutover      |
| Apollo's persisted copy of the moved scopes, kept for a rollback | The three-scope cutover | The release after the cutover      |
| The `listRowStore` (later `localReplica`) build flag             | The spike               | The end of the three-scope cutover |
