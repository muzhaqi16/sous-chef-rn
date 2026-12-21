# FlashList performance — current state

How the two FlashList-heavy screens (pantry, shopping list) are fed, what a page
append costs, what makes a list render more than it must, how to read the dev
instrumentation, and what is still open. Each figure names the run it comes from.

## How the lists are fed

|                         | Pantry (`PantryContent`)                                                                                  | Shopping list (`SortableList`)                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Source                  | The replica's rows, every stack of the pantry (`useRowPantry`)                                            | The replica's rows, every line of a tab (`useRowListLines`)                                   |
| Growth on scroll        | None: `sortedItems` goes to FlashList whole                                                               | None: a tab is whole                                                                          |
| Row objects             | Each read maps every stack again (`readPantryItemsIn`), so any change to one gives every row a new object | An unchanged line keeps its object, and `wrapItems` keeps its wrapped row, one cache per tab  |
| Data → FlashList        | Through `useRowPresence`, never `useDeferredValue` — see `flashlist-layout-index-race.md`                 | Same                                                                                          |
| `drawDistance`          | **0.5× viewport** (`DRAW_DISTANCE`) — the only bound on mounted cells                                     | 2× viewport                                                                                   |
| `maxItemsInRecyclePool` | 15                                                                                                        | 15 (`FLASHLIST_DEFAULTS.fullScreen`)                                                          |
| `CellRendererComponent` | `useFlashListPerformance().CellRendererComponent` (tracks mounted cells, see below)                       | Same                                                                                          |
| Row component           | `PantryItemCard`: swipeable, reads its own row by id                                                      | `SwipeableListItem`: swipeable + checkbox + image, reads its own row by id — heavier to mount |

**What renders a cell again.** `ViewHolder` is memoised on its props and renders its
content again only for a new `item`, `extraData` or `renderItem` (or another target), so
one new identity among the last two renders every mounted cell. A new `data` array,
`ListFooterComponent` or `onEndReached` renders FlashList's container alone: each cell is
compared, and one whose `item` is the same object keeps its content. So `renderItem` lives
at module scope, `extraData` is a primitive or stable, and an unchanged row keeps its
object. (@shopify/flash-list 2.3.3, `ViewHolder.js`)

The pantry's rows therefore all render their wrapper again when one stack changes, while
the shopping list renders the changed line alone.

An online list, such as purchase history, still pages through Apollo: its connection
merges with `mergeConnectionByNodeId` ([`apollo-client-patterns.md`](apollo-client-patterns.md)).

## What an append costs (measured)

These runs are from a paged shopping list fed by Apollo, so they hold for an online list
that pages; the pantry and the shopping list no longer append.

| Run (2026-08-20)                                               | Result                                                                                                                                                                                                |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 95 items, page size 20, rows cached per array (before the fix) | Every `fetchMore` rebuilt all row objects → every mounted cell re-rendered. Peak frame gap **1006 ms**; all 4 appends produced long frames.                                                           |
| 43 items, page size 25, rows cached per node, cold cache       | Page-2 `after:` fetch 271 ms on the wire; **0 long frames (>32 ms)** across the 20 s report that contains it; new rows visible within ~7 frames.                                                      |
| 95 → 43 items by deleting 52 rows in 110 s                     | 132 data-reference changes, 27 long frames, 777 ms peak. That is the per-write cost: optimistic write + response + subscription event + **a full page refetch of the list query per delete** (below). |

## What re-reads a list behind a write

**A subscription result that names a row by id alone is never cached.** Written to
Apollo's cache, it makes a bare `{ id }` entity: a watched list's node then lacks every
other field its query selects, and Apollo fetches the whole page to repair it, once per
delete (measured 2026-08-20 on the Android dev build; with the envelope uncached, three
deletes on each list made no list query). The app's one subscription, `FeedPokes`, is
`fetchPolicy: 'no-cache'`, and the feed pulls the rows it names (`useChangeFeed.ts`).

**A screen that reads another tab's online query as a secondary consumer stands its
watcher down while blurred.** `HomeTabs`' `inactiveBehavior: 'none'` keeps a hidden tab's
tree mounted, watchers included, so each write in the tab in front would run them.

## Reading the instrumentation

- **`useCommitTracking`** (formerly `useRenderTime`) (`render discarded: exceeded
1000ms cap`) measures wall time **between commits**. It includes network
  round-trips and idle time; it is not render cost. The "discarded" lines are noise.
- **Blank cells are counted from mounted cells** (since 2026-08-20).
  `useFlashListPerformance` returns a `CellRendererComponent`; FlashList wraps every
  cell in it and passes `index`, so the hook knows exactly which indices have a
  committed cell. A row is blank when its index is inside
  `computeVisibleIndices()` and no cell is mounted for it. The check runs after
  every commit that mounts, moves or unmounts a cell and on every viewability
  change. Logs print `mounted=N/M`; `flashlist_blank_cells_total` counts blank
  _episodes_ (a transition into blank), not evaluations.
  **Since 2026-08-26 the per-cell renderer and blank check are per-SESSION
  sampled** (`flashListInstrumentationSampleRate`: dev 1.0, release 0.05) —
  the cell wrapper is a Reanimated `Animated.View` + layout effect around
  every cell, measured at ~30–60 ms of the SM-S908U1's ~320 ms first-layout
  window on a release build. An unsampled
  session's `CellRendererComponent` is `PlainAnimatedCellRenderer` — the
  `Animated.View` without the layout effect, kept because the row reflow
  animates it — and emits no blank/coverage series; `flashlist_initial_load_ms`, session
  duration and the `hasContentLayout` latch are never sampled out.
- **The initial-mount blank window is a separate mechanism from scroll
  blanks, and it is fixed at the presentation layer** — FlashList v2 holds
  every cell at `opacity: 0` until its progressive first layout commits, so
  skeletons must release on the hook's `hasContentLayout` latch
  (`onCommitLayoutEffect`), never on data-loading flags. Mechanism, on-device
  numbers (300–342 ms header-only frame, eliminated), and the starvation trap
  for covers gated on measured state (`docs/ui-layer.md` § Lists).
  **Reports from before that change are not comparable.** The old detector compared
  the visible range against `onViewableItemsChanged`, and FlashList's viewability is
  geometric and gated by a 250 ms `minimumViewTime` (`ViewabilityHelper.js:43`), so
  "blank" meant "entered the viewport in the last 250 ms" — a scroll-velocity meter.
  That is why every older session report shows 80–96% "transient" blanks, and why
  the `DRAW_DISTANCE` tuning note ("1.5× → 12.2% sustained blanks") should be
  re-measured before anyone acts on it.
- **Always trustworthy:** `Long Frames (>32ms gap)`, `Peak Frame Gap`,
  `Data Ref Changes` (and whether they correlate with blanks), and the `consoleLink`
  query/mutation timings. Reports print every 10 s while a list is active; the
  window that contains an append should add at most one long frame, and its size is
  the append's cost.
- **`flashlist_initial_load_ms` is device-sensitive; the figures in the sections
  above are from an emulator.** Same screen (`PantryContent`), same release
  variant: **40 ms** on the Pixel_9a emulator, **301-934 ms** on an SM-S908U1.
  Re-measure on hardware before drawing a conclusion from any emulator figure.
  Emulator FRAME stats are worse than useless: its software GPU alone takes
  16-20 ms per frame, which swamps anything the app does.

## Two different symptoms, two different instruments

Scroll complaints split into two problems that need different tools. Getting
this wrong costs a wasted refactor.

**Hitching** — occasional long frames. Caused by something re-rendering the whole
list. Instrument: the React profiler (commit count / duration), or
`flashlist_data_reference_changes`, which already exists and is the cheapest
early warning for this whole class.

**A frame-rate ceiling** — every frame uniformly over budget, no hitches.
Instrument: `adb shell dumpsys gfxinfo <pkg> framestats` on a real device, then
decompose per phase. React commit counts do NOT track this and will mislead you.

Measured on an SM-S908U1 (96 Hz panel → **10.4 ms budget**), localRelease, 92
pantry items, thermal 0, warmed, 119 frames:

| phase                                  | median     | p90  |
| -------------------------------------- | ---------- | ---- |
| input + animation + layout (UI thread) | **1.5 ms** | 5.2  |
| ↳ `PerformTraversals`                  | 0.1 ms     | 0.4  |
| sync UI→Render                         | 3.5 ms     | 5.4  |
| RenderThread issue draw                | 4.9 ms     | 7.8  |
| swap→completed (GPU present)           | **6.7 ms** | 8.1  |
| TOTAL                                  | 17.2 ms    | 21.5 |

**UI-thread work is 1.5 ms of a 17 ms frame.** Per-row view count and Yoga layout
live there, so cutting views per row cannot move this number — a hypothesis that
looked obvious and measured out false. The frame is spent on the GPU.

The card shadow (`theme.shadows.card`, two layers, 20 px blur) is the largest
single GPU cost, dose-response confirmed: two-layer **17.2 ms** → single-layer
8 px **15.5 ms** → none **14.7 ms**, with the delta landing almost entirely in
`swap→completed`. **Deliberately not changed**: `shadows.card` feeds 8 call sites
(every card surface), and even removing it entirely leaves 14.7 ms — still 41%
over budget. The lever cannot reach 96 Hz, so it does not justify an app-wide
visual change.

Net: the pantry's hitching is fixed; its frame-rate ceiling (~58 fps on a 96 Hz
panel) is GPU-bound and unsolved.

## What saving the cache costs

The save compares top-level keys by identity before any `JSON.stringify`, so a
detail-screen visit serialises once: about 178 KB, median ~5 ms, p90 under 8 ms
(SM-S908U1, measured 2026-09-12).

## Instrumentation coverage — a scoped decision, not a backlog

`useFlashListPerformance` is on the five list surfaces that matter plus the two
full screens that were previously invisible to every metric:
`PantryContent`, `SortableList`, `ItemList`, `MyRecipes`, `SavedRecipes`,
`FilteredPantryItems`, `PurchaseHistoryScreen`.

The eight bottom-sheet lists (`BottomSheetAutocompleteInput`, `FolderPicker`,
`TagPicker`, `AddMealSheet`, `TemplateBrowserSheet`, `IngredientMatchingSheet`,
`ShoppingListPickerSheet`, `IngredientSelectorSheet`) are deliberately NOT
instrumented. They show a handful of rows for a few seconds, so
`flashlist_initial_load_ms` there is noise — while `CellRendererComponent` wraps
every cell in an `Animated.View` + layout effect, which is real mount cost in
the sampled sessions. Instrumenting them would cost more than it tells you.

## Filtered modes

The filtered pantry modes narrow on the server (`ModeConfig.serverFilters`,
non-nullable so a new mode cannot ship without it). A client-only filter sees only
the pages loaded. Their filters match `PantryStats` and `PantryItem.isLowStock`, and
the `isLowStock` filter is not the `isLowStockAlertEnabled` opt-in.
