---
paths:
  - 'src/store/**'
  - 'src/features/*/store/**'
  - 'src/**/context/**'
---

# State: stores and contexts

Review rules; `sous-chef/store-access` and the `persist` bans hold the rest.
Why: `docs/architecture.md` § State: three systems, one rule;
`docs/data-tiers-decision.md`.

- A feature store calls `registerSessionScopedStore(name, reset)` and persists through `persistStore` (`#store/persistedStores`) under a `SessionScopedPersistedKey` or a `KeptPersistedKey` (`sessionEndLeavesNoData.test.ts`). `choice`
- No server data in Zustand: a persisted store holds the device's own history and choices, never a copy of an answer. `choice`
- An offline item picker lists held rows' items, then the items search answers carried; the catalog store keeps only their ids. `choice`
- A shared actions bag is `createActionsContext`; a value read while rendering is `createValueContext`. `choice`
- Derive cross-cutting UI state once, from the authoritative source at the parent, never from per-screen opt-in hooks. `choice`
