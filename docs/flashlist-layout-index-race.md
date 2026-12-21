# FlashList: "index out of bounds, not enough layouts" on rapid deletes

**The delete crash below does not occur in this app**, because no FlashList `data` comes
from `useDeferredValue` or a transition ("Validation" has the device check). No library
patch is carried: `getLayout` in `@shopify/flash-list` still throws past its last layout
(2.3.3), and a list whose data updates render synchronously does not reach that throw
through `onLayout`.

**Nothing enforces this automatically, and a hook can hide it**: one that defers
internally while its result reaches `data` several layers up. `useDeferredSearch` and
`useItemAutocomplete` debounce or pass through for this reason. When auditing, follow the
`data` prop back to its origin rather than grepping for `useDeferredValue` near the list.
`useDeferredRender` is fine: it defers a boolean that gates a skeleton, never the array.

Upstream tracks this call site as [#2291](https://github.com/Shopify/flash-list/issues/2291).
Three more open issues throw the same message another way (§ If the stack appears again).

**Was seen on:** Pantry (`PantryContent`), Android, swipe-delete. Reached production as a
fatal before the fix.

## Symptom (historical)

```
Error: index out of bounds, not enough layouts
    at getLayout            (LayoutManager.js)
    at getLayout            (RecyclerViewManager.js)
    at anonymous            (RecyclerView.js)         <- validateItemSize
    at anonymous            (ViewHolder.js)           <- onLayout
    at executeDispatch / batchedUpdates$1 / dispatchEvent
```

Reproduced by deleting several rows in quick succession, especially near the end of the
list. It reached `ErrorUtils.reportFatalError` with `isFatal: true`, so
`setupGlobalErrorHandler` (`src/app/globalErrorHandler.ts`) recorded it as
`app_unhandled_exceptions_total{fatal="true"}` and release builds crashed. An error
boundary could not catch it: the throw happens inside an event handler, not during
render.

### If the stack appears again

Check first whether a FlashList `data` prop is behind a transition: `useDeferredValue` or
`startTransition` on the data path, or a list moved under a navigator with
`inactiveBehavior: 'pause'` ("Mechanism"). It is not the only cause. The frames below
`getLayout` tell the others apart:

- **`ViewHolderCollection`, while rendering**:
  [#2440](https://github.com/Shopify/flash-list/issues/2440), the render stack still holds
  an index the layout table has lost; or
  [#2527](https://github.com/Shopify/flash-list/issues/2527), a render React threw away
  (Suspense, a transition) left the manager on data that never committed.
- **`StickyHeaders`, from a scroll**:
  [#2509](https://github.com/Shopify/flash-list/issues/2509). No list in the app sets
  `stickyHeaderIndices`.

## Mechanism

Three facts combine:

1. **FlashList shrinks its layout table while rendering.** `useRecyclerViewManager` runs
   `recyclerViewManager.processDataUpdate()` inside a `useMemo` keyed on `data` — a
   side effect in the render phase. It calls `modifyChildrenLayout([], data.length)`
   → `LayoutManager.modifyLayout()`, which does
   `this.layouts.length = totalItemCount`. From that moment, the table has no row for
   the old last index. (`modifyLayout` even filters stale indices out of its _own_
   input — upstream knows stale cells exist; it just did not guard the next site.)

2. **Cells learn their new index only at commit.** `ViewHolderCollection` renders each
   `ViewHolder` with `index` from the render stack, and `ViewHolder`'s `onLayout`
   calls `onSizeChanged(index, …)` with the index it was committed with.
   `onSizeChanged` is `RecyclerView`'s `validateItemSize`, which calls the
   **throwing** accessor `recyclerViewManager.getLayout(index)` rather than the
   library's own guarded `tryGetLayout(index)`, which the same component measures
   its cells with.

3. **Only a transition render can be interrupted between (1) and (2).** A normal React
   render and its commit run as one synchronous task; no native event can be
   dispatched in between, so for ordinary state updates the window has zero width.
   The installed renderer time-slices **only transition lanes**:
   `performWorkOnRoot` (`ReactFabric-dev.js`) sends any lane in `lanes & 127` (sync,
   input-continuous, default, gesture) to `renderRootSync`; only `useDeferredValue` / `startTransition` / Offscreen work goes
   through `renderRootConcurrent` and yields to the scheduler.

With `data` behind `useDeferredValue`, a delete renders as a transition: React runs
`RecyclerView` (table truncated), yields, and a native `onLayout` — queued by the
_previous_ delete repositioning the cells below it — is dispatched to a cell still
holding the old last index. That is the `dispatchEvent → batchedUpdates →
executeDispatch` tail in the stack, and why the repro is _rapid_ deletes.

The lists are fed by the replica's rows, and `useTableRead` reads those through
`useSyncExternalStore`, as Apollo's `useQuery` does for an online list. React always
renders such an update synchronously (even inside `startTransition`), so with no deferral
on the data path the window in which this lookup can run has zero width.

### Why it looked like a rare library bug

Most FlashList users pass `data` straight from state, which renders synchronously, so
they never open the window. It needs `data` behind a transition **and** an `onLayout`
in flight **and** a shrink, so reading the delete path alone shows no cause.

## The fix — FlashList `data` never goes through `useDeferredValue`

- `src/features/pantry/components/PantryContent.tsx` — `sortedItems` goes to FlashList
  whole, through `useRowPresence`.
- `src/components/organisms/ItemList.tsx` — `items` passed directly.
- `src/features/shoppingList/screens/useShoppingListScreen.ts` — the transform output is
  returned as-is.

Each site carries a comment with the mechanism so the deferral is not re-added for
throughput.

**Rule:** do not hand a FlashList `data` prop a value produced by `useDeferredValue`
or updated inside `startTransition`, and do not move these lists under a navigator
with `inactiveBehavior: 'pause'` — a resumed `Activity` subtree re-renders at the
Offscreen lane, which is also interruptible. They sit under `HomeTabs`
(`inactiveBehavior: 'none'`) today.

The row reflow (rows sliding up to fill a deleted row's gap, `useRowReflow`,
`docs/ui-layer.md` § Row actions) rests on the same rule: the removal commits
synchronously, one ordinary commit after the one that attaches the transition.

## Validation (2026-08-20, Android dev build, DevTools attached)

The deferral had been added for throughput, so its removal was measured with the
existing dev instrumentation. Read those numbers with `flashlist-performance-analysis.md`
§ "Reading the instrumentation" in mind: that day's blank-cell percentages came from the viewability-based
detector (since rewritten to count mounted cells) and are not cited here; frame
gaps and timings are.

- **Crash (pantry, 59 items):** 7 rapid swipe-deletes, 0 throws. The pre-change run on
  the same build threw on 4 of 4.
- **Pantry deletes:** long frames unchanged at 2, peak frame gap 63 ms across a 190 s
  session; per-delete commit intervals 87–476 ms, the same order as before. (The
  `useCommitTracking` (formerly `useRenderTime`) "exceeded 1000ms cap" lines are wall time between commits and include
  the `DeletePantryItem` + `GetPantry` round-trips.)
- **Pantry local-window appends** (24 → 48 → 59, now rendered synchronously) never
  registered a long frame.
- **Shopping list, cold cache after sign-out (43 items, 25 per page):** the page-2
  `after:` append produced 0 long frames (>32 ms) in the 20 s report containing it.
  That run also carries the per-node row cache described in
  `flashlist-performance-analysis.md`; before it, an append re-rendered every mounted
  cell and cost a 1006 ms frame gap — that was the cost the deferral had been hiding,
  and it was fixed rather than re-hidden.

## Related symptom, same root shape

FlashList can also hand `renderItem` an `undefined` item while it recycles cells through
a data change, such as a purchase toggle or a delete. It surfaces during render, not in a
native event handler, so the shopping list's `renderItem` (`SortableList.tsx`) drops it
and the row never sees one.
