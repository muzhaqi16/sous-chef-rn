# Data tiers — decision record

Decision record, 2026-11-30. It governs where the app keeps data, and in what order the data still in the wrong place moves.

## The decision

**Apollo is the transport, and the cache for online-only data. It is not the offline database.**

Data lives in one of two tiers:

| Tier        | Holds                                                                                   | Filled by                                                                | Changed by                                       |
| ----------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------ |
| **Replica** | Every entity a person can change offline                                                | The API's change feed (`syncChanges`, `syncSnapshots`), and nothing else | Row mutators, sent through the one offline queue |
| **Cache**   | Online, query-shaped data: catalog search, discovery, AI answers, receipt parsing, auth | Apollo queries                                                           | Online mutations                                 |

The replica is an encrypted SQLite database (op-sqlite with SQLCipher); its engine is `src/replica/`. Apollo Client stays the GraphQL transport for both tiers.

## The rules

- **One copy per held instance.** A row the device holds has one copy, the replica's. A cache-tier document selects a replica type's key and what the server computes beside it, never a column of a held row (`cacheTierSelectsNoRowFields`). A type held only where the person reaches it, such as a recipe or a store, is read online elsewhere: its reader resolves the held row first by id, and the online answer fills the rest (`.claude/rules/data-layer.md`).
- **The feed decides membership.** An entity joins the replica when a feed kind covers it, as nothing else fills or corrects its local copy.
- **No local write touches Apollo's cache.** A row write is sent `no-cache`, and its answer lands on the rows through its mutator.
- **A scope moves whole, and its Apollo path goes with it.** When a scope moves, its feed adapter, shards, type policies, local-write bindings, entity writers and selector halves are deleted in the same change. Nothing is left dormant behind a flag.
- **A write that crosses scopes moves with all of them.** Move-to-pantry and receipt check-in change lists and the pantry in one action, so those scopes move together.
- **No server data in Zustand.** A persisted store holds the device's own history and choices, never a copy of what the server answers. An offline item picker lists the items held rows name, then the items search answers carried: the catalog store keeps only their ids, and the details are read from Apollo's copy of those answers or not offered.

## What works offline

Everything that can work offline does. One test sorts each piece of data and each write into one of three classes:

| Class            | What belongs                                                                                                             | Offline                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| **Held**         | What the person or their household owns, small enough to hold, and correct to change without the server checking         | Read from rows; a write shows at once and is sent later         |
| **Online write** | A write only the server can decide (the reasons below)                                                                   | Not sent: says it needs a connection and keeps what was entered |
| **Online read**  | A read over data too large or too shared to hold: recipe search, discovery, the catalog, invites addressed to the person | The last answer held, or says it needs a connection             |

A write is online only for one of these reasons, and names it in its declaration (`defineOnlineWrite`, beside the feature's row writes in `offline/onlineWrites.ts`):

- **Identity:** signing in, signing up, verifying an email, resetting or changing a password, the device's credentials and push registration. The server alone checks a password, keeps an email unique and issues tokens.
- **Session:** renewing the session. The transport sends it itself and waits for a connection, so it is never refused.
- **Membership:** who reaches a home or a list (invites, join codes, share codes, roles, removing a member, leaving, transferring, deleting a home).
- **Account removal:** deleting the account.
- **Upload:** adding or replacing a photo or image, which lives in the server's storage. Clearing a household's own photo of an item is held: its entries show the catalog's photo again at once.
- **Shared catalog:** creating or editing what every account reads (catalog items, their images, located stores).
- **Server work:** what the server computes from data the device does not hold (reading a receipt, capturing a recipe, opening a catalog recipe).
- **Report:** a report about a person or an item, judged on the server.
- **Consent:** answering a consent request (receipt photos). The server orders a person's answers across their devices and refuses a yes over an answer the device did not show, so the person is asked again at once; queued, that refusal would never clear.

So a pantry edit is held, sending an invite is an online write (membership), signing in is an online write (identity) and recipe search is an online read. A session survives being offline: a refresh that fails on the network never signs the person out, and signing out offline ends the session on the device at once and tells the server when it next answers (`docs/session-and-transport.md`). Using the app with no account (a guest mode) is not built; it is planned as its own change.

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

- **Nested entities.** A value object the row owns, such as purchase info or an amount, is a JSON column, replaced whole. A reference to another replica entity is an id column: a list line holds `listId`, a pantry item its `pantryId` and `storageLocationId`. A unit, category or store chain is named by its key alone (`{ __typename, id }`), and its entity's data module resolves the rest from the `REFERENCE` rows. A reference to an online-only entity, such as a catalog item or a user, is a snapshot of the fields the row reads, refreshed by the feed.
- **Schema changes.** Each generated table carries a hash of what its rows hold, what a JSON column nests included, and the store records it. On open, a table whose hash moved starts empty: a copied row would hand its reader the old shape of a column whose name and SQL type held, and a column it lacked would read as null. Held data survives an app update that leaves a table's shape alone; a changed table reads in full once the server is reachable.
- **The web host.** The `RowDatabase` port is synchronous, and stays so: the web host will run sqlite-wasm in memory on the main thread, persisted asynchronously to OPFS (`docs/web-host-decision.md` § The follow-up).

## The order

1. **The foundation** (`local-replica-foundation`):
   - the engine moves out of `src/apollo/`;
   - its correctness gaps close;
   - held data survives app updates;
   - launch telemetry ships on today's path, as the cutover's control.
2. **The three feed scopes together** (`move-feed-scopes-to-local-replica`): shopping lists, pantries and homes, with storage locations. Their Apollo paths are deleted. **Moved (2026-12-04):** the three are rows only, and their writes are each one `defineRowWrite`.
3. **The scopes the API is adding feed kinds for:** meal plans, recipes (favourites, custom recipes), custom catalog entries (stores, usual stores, suggestions), profile and preferences, notifications. Each joins the replica when its kind ships. **Moved (2026-12-04)** (`move-plans-and-account-to-local-replica`): meal plans and templates, and the account (profile, preferences, dietary profile, brand lists, notifications). **Moved (2026-12-05)** (`move-recipes-and-stores-to-local-replica`): the recipes a person wrote or saved, and the stores they or their homes own; Apollo is transport only.

| Scope                                                 | Feed kind                    | Client (2026-12-05) |
| ----------------------------------------------------- | ---------------------------- | ------------------- |
| Meal plans and templates                              | `MEAL_PLAN`, `MEAL_TEMPLATE` | Rows                |
| Recipes (favourites, custom recipes)                  | `USER`                       | Rows                |
| Profile and preferences                               | `USER`                       | Rows                |
| Stores, usual stores, suggestions                     | `USER`, `HOME`               | Rows                |
| Notifications                                         | `USER`                       | Rows                |
| Units, currencies, categories, chains, offline limits | `REFERENCE`                  | Rows (2026-12-09)   |

**Decided by the user (2026-12-01): a feed kind for each, and none goes online-only.** The 2026-11-03 decision that stopped the feed at `SHOPPING_LIST`, `PANTRY` and `HOME` is withdrawn. The aim is one pattern on every client, so the web host joins on the same contract. The API designs each kind as a plan before any code: its root and who reaches it, its entity types, conflict policy, snapshot and `ReachChanged`, with the history the server keeps left out. Earlier the same day, with no kind coming, a full read on reconnect had been chosen to fill these scopes; it is not built.

## What left with the last scope

- **The engine pieces:** the Apollo side of the local-effect interface (its pending layers, the precedence link and the field writers over Apollo's cache), and the optimistic fillers. A write held before the replica opens is held unshown (`UnshownWrites`), and a create's defaults come from the row generator (`<TABLE>_DEFAULTS`).
- **The gates over them:** `localWriteCoverage` and `inflightReadVsLocalWrite` are gone; `optimisticEntityCompleteness` holds a row write's answer to its table's columns.

`find-stale-cache-fields`, which skips replica types, the by-id read rule (`.claude/rules/data-layer.md`) and the readers fragments (`src/graphql/readers/`) stay for the online documents.
