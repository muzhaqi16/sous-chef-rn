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
about the API (the installed `@muzhaqi16/api-schema`; its SDL doc comments are
the source), written once as pure functions.

- Expiry is date-only: write with `toDateKey`, read with `fromDateKey` (`src/domain/dateKey.ts`), never `new Date(key)`; an item is expired only from the day after (`src/domain/expiry.ts`).
- A pantry create states its amount once in `stockAmount`: `measured` (500 g) or `packages` (2 packs of 500 g), which the server sizes; `packageSize` is one package's content, in a unit other than the stack's; `item` is exactly one of `id`, `inline` or `variationId`; stock amounts go through `src/domain/stockAmount.ts`.
- Shopping-list ownership is `ownerships` via `isShoppingListOwner`, never the collaborator `role`.
- A vacuous suggestion payload is refused; whether an empty array counts as a change depends on the field; photos stay out of it (`media.photoUploads` attaches uploads as PENDING with the suggestion); see `buildSuggestibleItemChanges`.
- Route catalog writes on `Item.canEdit`/`canSuggest`, never `visibility`; `canEdit: false` doesn't imply suggest.
- A tick states the store it was bought at, which `purchaseStoreOf` picks: the one picked for the item, else the trip's, else the list's `targetStoreId`, else, with prices on, the usual store used last. The price is recorded there, never at the line's `preferredStoreId`, which stays the "buy it at X" hint. The API reads it only as the line becomes purchased; `correctPurchasedItemsStore` changes it until the line is in the pantry.
- An estimate is never a paid price: an untouched price field ticks unpriced; "to go" is the line's estimate, else `suggestedPrice`; a receipt `DISCOUNT` with `appliesTo: null` is never subtracted.
