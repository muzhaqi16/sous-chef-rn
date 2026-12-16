---
paths:
  - 'src/domain/**'
  - 'src/**/domain/**'
  - 'src/utils/**'
  - 'src/types/**'
  - 'src/features/*/utils/**'
  - 'src/features/*/types.ts'
---

# Domain rules and the API contracts they encode

Purity and imports are lint's (`sous-chef/domain-imports`). These are facts
about the API (`@muzhaqi16/api-schema` 5.0.0-b7d020b; its SDL doc comments are the
source), written once as pure functions.

- Expiry is date-only: write with `toDateKey`, read with `fromDateKey` (`src/domain/dateKey.ts`), never `new Date(key)`; an item is expired only from the day after (`src/domain/expiry.ts`). `fact` (no probe)
- A pantry create states its amount once in `stockAmount`: `measured` (500 g) or `packages` (2 packs of 500 g), which the server sizes; `packageSize` is one package's content, in a unit other than the stack's; `item` is exactly one of `id`, `inline` or `variationId`; stock amounts go through `src/domain/stockAmount.ts`. `fact` (no probe)
- Shopping-list ownership is `ownerships` via `isShoppingListOwner`, never the collaborator `role`. `fact` (no probe)
- A vacuous suggestion payload is refused; whether an empty array counts as a change depends on the field; photos stay out of it (`media.photoUploads` attaches uploads as PENDING with the suggestion); see `buildSuggestibleItemChanges`. `fact` (no probe)
- Route catalog writes on `Item.canEdit`/`canSuggest`, never `visibility`; `canEdit: false` doesn't imply suggest. `fact` (no probe)
- A tick records the purchase price at the list's `targetStoreId`, never the line's `preferredStoreId`, which stays the "buy it at X" hint. `fact` (no probe)
- An estimate is never a paid price: an untouched price field ticks unpriced; "to go" is the line's estimate, else `suggestedPrice`; a receipt `DISCOUNT` with `appliesTo: null` is never subtracted. `fact` (no probe)
