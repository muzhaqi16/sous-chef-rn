# Data tiers

Where the app keeps data. **Apollo is the transport, and the cache for
online-only data. It is not the offline database.**

## The two tiers

| Tier        | Holds                                                                                   | Filled by                                                                | Changed by                                       |
| ----------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------ |
| **Replica** | Every entity a person can change offline                                                | The API's change feed (`syncChanges`, `syncSnapshots`), and nothing else | Row mutators, sent through the one offline queue |
| **Cache**   | Online, query-shaped data: catalog search, discovery, AI answers, receipt parsing, auth | Apollo queries                                                           | Online mutations                                 |

The replica is an encrypted SQLite database (op-sqlite with SQLCipher); its
engine is `src/replica/`. Apollo Client is the GraphQL transport for both tiers.

Apollo's normalized cache is a response cache. Used as an offline database,
every write and every new field would spread across the documents that read it,
the connection writers, the fillers, the pending layers and the gates that hold
them in step. A row has one copy, and a write changes that row.

## The rules

- **One copy per held instance.** A row the device holds has one copy, the
  replica's. A cache-tier document selects a replica type's key and what the
  server computes beside it, never a column of a held row
  (`cacheTierSelectsNoRowFields`). A type held only where the person reaches it,
  such as a recipe or a store, is read online elsewhere: its reader resolves the
  held row first by id, and the online answer fills the rest
  (`.claude/rules/data-layer.md`).
- **The feed decides membership.** An entity joins the replica when a feed kind
  covers it, as nothing else fills or corrects its local copy. Every scope a
  person changes offline has a kind, and none is online-only.
- **No local write touches Apollo's cache.** A row write is sent `no-cache`, and
  its answer lands on the rows through its mutator.
- **A scope joins the replica whole.** Its feed adapter, shards, type policies,
  local-write bindings, entity writers and selector halves land in one change,
  and its Apollo path goes in the same change. Nothing is left dormant behind a
  flag.
- **A write that crosses scopes joins with all of them.** Move-to-pantry and
  receipt check-in change lists and the pantry in one action.
- **No server data in Zustand.** A persisted store holds the device's own
  history and choices, never a copy of what the server answers. An offline item
  picker lists the items held rows name, then the items search answers carried:
  the catalog store keeps only their ids, and the details are read from Apollo's
  copy of those answers or not offered.

The online documents keep their own gates: `find-stale-cache-fields`, which
skips replica types, the by-id read rule (`.claude/rules/data-layer.md`) and the
readers fragments (`src/graphql/readers/`).

## What the replica holds

| Scope                                                                          | Feed kind                    |
| ------------------------------------------------------------------------------ | ---------------------------- |
| Shopping lists                                                                 | `SHOPPING_LIST`              |
| Pantries                                                                       | `PANTRY`                     |
| Homes, with their storage locations                                            | `HOME`                       |
| Meal plans and templates                                                       | `MEAL_PLAN`, `MEAL_TEMPLATE` |
| The account: profile, preferences, dietary profile, brand lists, notifications | `USER`                       |
| Recipes a person saved or wrote, and their reviews                             | `USER`, `RECIPE`             |
| Stores, usual stores, suggestions                                              | `USER`, `HOME`               |
| Units, currencies, categories, chains, offline limits                          | `REFERENCE`                  |

## What works offline

Everything that can work offline does. Each piece of data and each write is in
one of three classes:

| Class            | What belongs                                                                                                             | Offline                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| **Held**         | What the person or their household owns, small enough to hold, and correct to change without the server checking         | Read from rows; a write shows at once and is sent later         |
| **Online write** | A write only the server can decide (the reasons below)                                                                   | Not sent: says it needs a connection and keeps what was entered |
| **Online read**  | A read over data too large or too shared to hold: recipe search, discovery, the catalog, invites addressed to the person | The last answer held, or says it needs a connection             |

A write is online only for one of these reasons, and names it in its
declaration (`defineOnlineWrite`, beside the feature's row writes in
`offline/onlineWrites.ts`):

- **Identity:** signing in, signing up, verifying an email, resetting or
  changing a password, the device's credentials and push registration. The
  server alone checks a password, keeps an email unique and issues tokens.
- **Session:** renewing the session. The transport sends it itself and waits
  for a connection, so it is never refused.
- **Membership:** who reaches a home or a list (invites, join codes, share
  codes, roles, removing a member, leaving, transferring, deleting a home).
- **Account removal:** deleting the account.
- **Upload:** adding or replacing a photo or image, which lives in the server's
  storage. Clearing a household's own photo of an item is held: its entries show
  the catalog's photo again at once.
- **Shared catalog:** creating or editing what every account reads (catalog
  items, their images, located stores).
- **Server work:** what the server computes from data the device does not hold
  (reading a receipt, capturing a recipe, opening a catalog recipe).
- **Report:** a report about a person or an item, judged on the server.
- **Consent:** answering a consent request (receipt photos). The server orders
  a person's answers across their devices and refuses a yes over an answer the
  device did not show, so the person is asked again at once; queued, that
  refusal would never clear.

So a pantry edit is held, sending an invite is an online write (membership),
signing in is an online write (identity) and recipe search is an online read. A
session survives being offline: a refresh that fails on the network never signs
the person out, and signing out offline ends the session on the device at once
and tells the server when it next answers (`docs/session-and-transport.md`).

## Rows only the phone holds

Without an account no server holds a copy, so the open `RowStore` states
`ownsRows`, from the device profile kept in device storage. With it on:

- **Reads:** every kind is held whole, and its scopes are the rows of its first
  table. A kind with no rows is empty, never "not held".
- **Writes:** what an answer would settle, the write works out. A write's
  `capture` takes `ownsRows` with its inputs, and only then does the phone
  decide what a server otherwise would: a stack's packages, which stack or list
  line an added food joins (`sameFood`, by name), what a cook draws, a piece for an amount of
  no unit, and the next default when one is deleted. What follows from what the
  person typed (an amount in another unit, a purchase, a default that moves)
  shows at once with or without an account.
- **An update that changes a table** carries its rows over: each value stays, a
  new column or a new field inside a JSON column takes the table's default, and
  `src/replica/columnMoves.ts` names the columns that were renamed, and any
  dropped because nothing ever filled it.
  `releasedTables.test.ts` holds this against the tables of every release
  (`src/replica/releasedTables/<version>.json`), since a phone can update from
  any of them: a column gone that no move names, a column of another kind, or a new
  nested field the defaults don't fill fails it.
- **A file that cannot be opened** is left as it is, and nothing opens in its
  place. The screens say so and offer to try again; clearing it asks first.
- **A session's end**, such as a sign-in that failed, leaves the rows and the
  person's selections.
- **A sign-in** keeps them owned while they go to the account
  (`docs/local-first-architecture.md` § Signing in from the phone): the feed,
  the socket and the home selection wait until the account holds them, or the
  person leaves them out. Then the rows are emptied, `ownsRows` turns off, and
  the feed reads the account's copy in their place.

The feed, its positions and the shadows of pending writes play no part.

## How the replica stores what it holds

- **Nested entities.** A value object the row owns, such as purchase info or an
  amount, is a JSON column, replaced whole. A reference to another replica
  entity is an id column: a list line holds `listId`, a pantry item its
  `pantryId` and `storageLocationId`. A unit, category or store chain is named
  by its key alone (`{ __typename, id }`), and its entity's data module resolves
  the rest from the `REFERENCE` rows. A reference to an online-only entity, such
  as a catalog item or a user, is a snapshot of the fields the row reads,
  refreshed by the feed.
- **Schema changes.** Each generated table carries a hash of what its rows hold,
  what a JSON column nests included, and the store records it. On open, a table
  whose hash moved starts empty: a copied row would hand its reader the old
  shape of a column whose name and SQL type held, and a column it lacked would
  read as null. Rows only the phone holds are carried over instead. Held data
  survives an app update that leaves a table's shape alone. The kinds with a
  new or changed table read in full once the server is reachable; until then
  their other tables still read as held, and that one as not held
  (`kept_table`, `holdsKind`).
- **The engine's API is narrow**: tables, transactions, watches and mutators,
  over a synchronous `RowDatabase` port, so a sync engine could replace it.
