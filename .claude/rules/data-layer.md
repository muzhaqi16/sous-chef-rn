---
paths:
  - 'src/**/offline/**'
  - 'src/**/graphql/**'
  - '**/*.graphql'
  - 'src/**/cache/**'
  - 'src/entities/**'
  - 'src/replica/**'
  - 'src/apollo/**'
  - 'src/hooks/data/**'
  - 'src/hooks/apollo/**'
  - 'src/features/*/hooks/**'
---

# Data layer: Apollo, the replica, local-first writes

Review rules; lint holds the rest and names it in its finding. Skill:
`apollo-client`. Facts are as seen on `@apollo/client` 4.3.11.

## Tiers and reads (`docs/data-tiers.md`)

- Apollo is the transport and the cache for online-only data, never the offline database: what a person changes offline is the replica's rows, and no local write touches Apollo's cache (`rowWritesRouting.test.ts`).
- The feed decides membership: an entity joins the replica only when a feed kind covers it.
- A scope moves whole: its feed adapter, shards, type policies, bindings and writers go in one change; nothing stays dormant behind a flag.
- One copy per held instance: a document Apollo caches selects a replica type's key and what the server computes, never a column of a held row.
- A reader of an online answer resolves the held row first by id; a `Recipe`, `RecipeIngredient` or `RecipeReview` field read off a cached answer goes through `rowFirst`, `rowFirstNow` or `useRowFirstRecipes` (`src/entities/recipe/heldRecipes.ts`).
- The data layer reads a held row whole or not at all (`useRow`, `useRows`, `heldRow`, or Drizzle through `rowDb`), inside the entity's data module, which hands the UI the app's type.
- A hook is a view model: it reads through an entity's data module or its feature's `offline/` and returns the app's values; a kit hook beside a component runs no transport.
- What renders gets data from a data hook as plain values and callbacks; a write is a core hook's; `useFragment` and masking types stay in hooks, and no module hands a component the client by another route.
- An entity folder in `src/entities/` is named for one schema object type, or the app's name for the type its row table holds (`account` → `User`); never a grab-bag.
- A function that calls `useQuery` and returns a value reads the result's `error` (into `useDataState`, its own state or `useApolloErrorLogger`), so a failed read never looks empty.

## Fragments and documents (`docs/apollo-client-patterns.md` § Fragment composition & data masking)

- A fragment is for what Apollo caches and lives with the hook that owns the online read, named `<Consumer>_<entity>`; a query spreads the fragments of the hooks it feeds; a component owns no fragment.
- A core document spreads only core fragments, directly or transitively.
- A fragment read by id (`useFragment`, `useFragmentList`) is selected whole by some query, and every fragment is spread in an operation or read through its generated `…FragmentDoc`.
- Every selection of an id-less nested value (`PantryItem.image`) carries the same fields, or the cache states a `merge` for it: Apollo replaces an id-less value on write.
- A shared `*Fragments.graphql` has a consumer-list header, 2+ operations and 1+ hook.
- A cell over Apollo-cached data is strict (`null` on `!complete`), a panel resilient with guarded scalar reads; offline, a detail the device does not hold falls back to a complete smaller fragment read by entity, never a partial read.
- `Unmasked<>` only where Apollo's signature carries it (data a cache writer round-trips through `readFragment`/`writeFragment`); never a prop, state or render-facing return; never `@unmask`.

## Writes (`docs/local-first-architecture.md` § 2; `docs/apollo-client-patterns.md` § Choosing a pattern)

- A local-first write is one `defineRowWrite` in its feature's `offline/localWrites.ts` (the account's in `sharedWrites.ts`), listed in its `*_ROW_WRITES`, sent through `useLocalWrite(binding, settle)` (`sendLocalWrite` outside a hook).
- `commit` lands what the answer does NOT state: read the mutation's selection before writing it; no gate catches a miss.
- Every mutation declares what it does offline: a local write, or `defineOnlineWrite(Document, { needs })` in `offline/onlineWrites.ts`; a write may be stricter than the API's class, never looser.
- A row write's answer states each row it lands whole (every column of its table) or names it by key; a partly held type is whole at its `reach.roots`. The feed pulls nothing for the device's own write, so a row the answer leaves out stays stale until the next resync: a write that moves stock spreads `...restatedStack_batches`.
- A mutation returns what the queries read: it spreads `...<Type>Readers` (`npm run codegen:readers`) on each entity it returns, plus its hook's fragment; a removal returns only the key; connections stay with their edge writers (`find-stale-cache-fields`).
- A response that states a count settles it: no handler adjusts on top; the replica's scopes count from their rows.
- A refusal keeps the change (`QueueStatus.REFUSED`); a write declaring `conflict` settles a `VERSION_CONFLICT` from the row (`conflictOutcome`); `recoverable: false` only for a flow with its own retry.
- A local-first create builds its row as its table's type: what it knows, else what Apollo holds whole of an online entity it names (`cachedRecord`), over what other rows hold of its catalog item (`src/entities/item/heldItem.ts`), else `<TABLE>_DEFAULTS`.
- A create that mints a client id sends as a pending write, which claims the id; a detail read of it gates on `useIsCreateUnconfirmed`; no subscription is keyed by a home or pantry id.
- No `update` callback by default and `refetchQueries` last: pick the pattern from § Choosing a pattern.
- `errorPolicy: 'all'` is this app's default, so a failed mutation resolves (`{ data: undefined, error }`, or the server's data beside `error`): handle failure on the result, not only in a `catch`.
- `localFirst` goes on the `useMutation` options, as `useLocalWrite` sets it; a per-call context replaces the hook's, so extra keys use the callback form.
- A field whose rules live in a merge policy is written with `cache.writeFragment`, never `cache.modify`, which skips the merge. (probe `cacheModifyFieldAddition.library.test.ts`)
- An untyped `DocumentNode` gets its shape from a local cast on the document; never widen a shared interface's `TypedDocumentNode` parameters (invariant); a list of document/variable pairs keeps each pair in its own closure.
- Anything thrown on a path a queued write traverses carries a `code` (`SessionError`) and an app-authored message: an uncoded error withdraws the write.
- A custom `ApolloLink` emits before it completes; a short-circuiting query link emits what the cache holds, never `{}` or `{ data: null }`.

## Reads and loading (`docs/apollo-client-patterns.md` § Fetch policies)

- Gate a screen on `loading && !data`, never `loading`: under `cache-and-network` (the watch default) or `network-only` it is true on every mount; a defaults-filling hook returns a flag (`hasLoadedSettings`). (probe `loadingOnMount.library.test.ts`)
- A query that must not run yet takes `skipToken`, never `skip:` with placeholder variables; it keeps the last run's data, so a hook whose subject can change while skipped serves `data` only while it asks for one. `result.variables` may still name the last subject where the new one's answer is at hand and equal. (probe `skipTokenKeepsLastData.library.test.tsx`)
- `returnPartialData: false`: an incomplete read hands over no data, so every writer writes the full shape its reader selects; `!data` is also a failed read of what the cache holds no complete copy of, a `skipToken` query before its first run, or a `network-only` read in flight. (probes `loadingOnMount`, `partialAfterFailedRead`)
- `data` beside an `error` may be the held copy: `createHeldFieldLink` answers a failed read with it, since `errorPolicy: 'all'` alone takes the shown data away. A read that needs a fresh answer decides on the `error` first. (probe `failedRefreshDropsData.library.test.ts`)
- A read in flight never undoes a local-first write: its copy lands under the pending writes, which apply again over it, so no hook refetches for this (`rowWrites.test.ts`).
- A field `merge` identifies a row by its reference (`readEdgeNodeId`): a row selecting its parent is not stored yet when the parent's merge runs. (probe `normalizedRowMerge.library.test.ts`)
- A row's `version` is the one an answer gave, else the one the cache holds, else 1 for a row the device creates (`NEW_ROW_VERSION`), as the API creates every versioned row at `@default(1)`; never another: a write sends it as the lock, and an older answer never replaces a newer row (`answerOrderingLink`). A reference to a row the cache doesn't hold carries 0, which no write sends, as an input states only its own row's version (`useAddRecipeToMealPlan.test.ts` "…the recipe as held", `pantryData.test.ts` "…at the stack’s version").
- A field with a `today` argument keeps the date out of its cache key, and its reader confirms each day once (`useDayConfirmedRead`).
- Pass the viewer's `today` to `Pantry.suggestions` and `stockToConfirm`, `PantryItem.stockConfidence` and `PantryItemFilters`; none keys on it (`suggestions` and `stockToConfirm` key on `first`, `stockConfidence` is `keyArgs: false`).
- Suspense hooks are not adopted (§ Apollo Client 4.x Notes).

## Resync and subscriptions (`docs/apollo-client-patterns.md` § Resync)

- Resync is `RefetchEventManager` (`src/apollo/refetchEvents.ts`), each trigger waiting for the queue to drain; never add a refetch listener; a lazy query re-issued to refresh sets `nextFetchPolicy: 'network-only'`. (probe `lazyReexecuteFetchPolicy.library.test.tsx`)
- A subscription is `useRecoveringSubscription`, which pairs `useSubscription` with its transport recovery; a WebSocket close is judged by its code (`src/apollo/links/wsCloseCodes.ts`), never its reason.

## API contracts (the installed `@muzhaqi16/api-schema`; its SDL doc comments are the source)

- Kept in step with the API by hand: `CLIENT_NAME` is the `MIN_CLIENT_VERSIONS` key, `clientVersion()` comes from the native build, WebSocket close 4411, the identity mirrored into `connectionParams`.
- `TopLevelErrorCode` is the API's whole `ERROR_CODES` registry, and each value has an emitter.
- One condition, one code: a refusal both channels report carries the same string in `ErrorCode` and `TopLevelErrorCode` (`NOT_FOUND`, `FORBIDDEN`, `VERSION_CONFLICT`). The one split is a home non-member, `HOME_ACCESS_DENIED` on a union member and `HOME_NOT_A_MEMBER` top-level; `UNAUTHENTICATED` keeps Apollo's name.
- `addItemsToShoppingList` answers `MERGED` onto a removed or purchased line and the client adopts that id, so a moved-off line returns under its old id.
- A `UNIT_INVALID` refusal's `message` is unlocalizable English: its alert is the app's copy around `denial` and `validUnits` (`unitRefusalBody` in `settleMutation.ts`).
- `DuplicatePantryItemError` is a member of `createPantryItem`'s result union, not a top-level error: branch on `__typename` and select its fields.
- No write mints a unit or names one by a word: `UnitRefInput` is `{ id }` or a canonical `{ symbol }`, and a name, an alias or another language's word is refused on its field. Resolve typed text first with `useResolveUnit` (held units by their words in the app's copy, then `unitBySymbol`, which matches canonical symbols only) and refuse a word no unit has on its field (`errors.unknownUnit`); a shopping line keeps it as its `unitLabel`, on a piece (`lineUnitFields`).
- The API states a unit in canonical English only (`name`, `symbol`): every label is the app's copy, `units.<symbol>` in each locale (`unitLabel`). An amount or reading names its unit by `unitId`, read against the held units (`measureIn`).
- A pre-join preview reads `shareLinkPreview`; `homeLink()` keeps only `HOME_JOIN`.
- The store-route default walk is read from `storeRoute` with no store and cached as the offline fallback, never from the SDL's enum order or a list.
