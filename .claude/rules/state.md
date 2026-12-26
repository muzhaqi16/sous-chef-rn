---
paths:
  - 'src/store/**'
  - 'src/features/*/store/**'
  - 'src/**/context/**'
---

# State: stores and contexts

Review rules; `sous-chef/store-access` and the `persist` bans hold the rest.
Why: `docs/architecture.md` § State: three systems, one rule;
`docs/data-tiers.md`.

- A feature store calls `registerSessionScopedStore(name, reset)` and persists through `persistStore` (`#store/persistedStores`) under a `SessionScopedPersistedKey` or a `KeptPersistedKey` (`sessionEndLeavesNoData.test.ts`).
- A write that can be a persisted store's first use, or builds on what it holds, awaits `storeLoaded` (`#store/persistedStores`): the store's module loads at that use, and its saved copy lands after it.
- No server data in Zustand: a persisted store holds the device's own history and choices, never a copy of an answer.
- An offline item picker lists held rows' items, then the items search answers carried; the catalog store keeps only their ids.
- A shared actions bag is `createActionsContext`; a value read while rendering is `createValueContext`.
- Derive cross-cutting UI state once, from the authoritative source at the parent, never from per-screen opt-in hooks.
