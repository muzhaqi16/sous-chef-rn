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
about the API (`@muzhaqi16/api-schema` 4.10.9; its SDL doc comments are the
source), written once as pure functions.

- Expiry is date-only: write with `toDateKey`, read with `fromDateKey` (`src/domain/dateKey.ts`), never `new Date(key)`; an item is expired only from the day after (`src/domain/expiry.ts`). `fact`
- A pantry `quantity` is the container count and `netWeight` is per container, all-or-nothing on create; send exactly one of `itemId`/`item`; stock amounts go through `src/domain/stockAmount.ts`. `fact`
- Shopping-list ownership is `ownerships` via `isShoppingListOwner`, never the collaborator `role`. `fact`
- A vacuous suggestion payload is refused; whether an empty array counts as a change depends on the field; `media.images` stays excluded (set-replace); see `buildSuggestibleItemChanges`. `fact`
- Route catalog writes on `Item.canEdit`/`canSuggest`, never `visibility`; `canEdit: false` doesn't imply suggest. `fact`
- A tick records the purchase price at the list's `targetStoreId`, never the line's `preferredStoreId`, which stays the "buy it at X" hint. `fact`
- An estimate is never a paid price: an untouched price field ticks unpriced; "to go" is the line's estimate, else `suggestedPrice`; a receipt `DISCOUNT` with `appliesTo: null` is never subtracted. `fact`
