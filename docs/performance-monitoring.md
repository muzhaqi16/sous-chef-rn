# Performance Monitoring Implementation

> **Partly stale — verify against `src/hooks/performance/` before using any
> example here.** Written as a phase log and not kept in step with the code.
> Known drift, as of 2026-08-25:
>
> | Named here                                    | Reality                                                                                                                                                                                                                                  |
> | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
> | `useRenderTime`                               | Renamed to `useCommitTracking` (`src/hooks/performance/useCommitTracking.ts`). It reports the gap BETWEEN commits, not render cost.                                                                                                      |
> | `useMemoryMonitor`                            | Deleted. Only the `MemoryMonitor` service survives.                                                                                                                                                                                      |
> | `useFilterTransition`                         | Deleted.                                                                                                                                                                                                                                 |
> | `useDeferredSearch` "uses `useDeferredValue`" | It does NOT, deliberately. It debounces (150 ms). A deferred render is interruptible, which is exactly what produces `index out of bounds, not enough layouts` when the result feeds a FlashList — see `flashlist-layout-index-race.md`. |
>
> The metric list below is also incomplete — `docs/telemetry-setup.md`
> § Metric Reference is the contract, and
> `__tests__/telemetry/metricContracts.test.ts` keeps it complete. For how to
> take a measurement at all, see [§ Measurement protocol](#measurement-protocol).

## Overview

This document describes the performance monitoring infrastructure added to the Sous Chef React Native application. This system allows developers to track component render times, memory usage, and screen transition performance.

## Features

### 1. Component Render Tracking

- **Hook**: `useRenderTime(componentName, options?)`
- **Availability**: All builds. Reporting is gated by `enabled` and
  `sampleRate`, not by `__DEV__` — the production `slowRenderThreshold` of 16ms
  only means something if the hook runs there. Console output stays dev-only.
  Guarded by `useRenderTime.test.ts` ("reports in production builds").
- **Metrics Tracked**:
  - Render count
  - Average render time
  - Maximum render time
  - Last render time
- **Features**:
  - Configurable sampling rate (default: 100% dev, 20% release)
  - Slow render detection (threshold: 16ms for 60fps)
  - Automatic telemetry reporting

### 2. Memory Monitoring

- **Service**: `MemoryMonitor` (singleton)
- **Hook**: `useMemoryMonitor(componentName, options?)`
- **Metrics Tracked**:
  - Memory used (bytes)
  - Memory limit (if available)
  - Usage percentage
  - Memory delta on mount/unmount
- **Features**:
  - Periodic sampling (default: 10s intervals)
  - Warning thresholds (80% warning, 95% critical)
  - Memory leak detection (>10MB growth)
  - Uses `react-native-device-info` (`getUsedMemory()`, `getTotalMemory()`) with null return on failure

### 3. Screen Transition Tracking

- **Hook**: `useScreenTransition(screenName, options?)`
- **Metrics Tracked**:
  - Mount time
  - Interactive time
  - Transition count
- **Features**:
  - React Navigation integration
  - Slow transition warnings (>500ms)
  - Automatic telemetry reporting

### 4. FPS Monitoring

- **Hook**: `useFPSMonitor(options?)`
- **Availability**: Development builds only (`__DEV__`)
- **Features**:
  - Frame rate tracking via `requestAnimationFrame`
  - Low FPS detection (configurable threshold, default: 30)
  - Stats: current, min, max, avg FPS, low FPS count
  - Periodic logging (default: 5s intervals)
  - `useSimpleFPS()` convenience export for simple FPS readout

### 5. Screen Telemetry

- **Hook**: `useScreenTelemetry(screenName, getProperties, isReady?)`
- **Features**:
  - One-time screen view tracking via `Telemetry.trackScreen()`
  - Ref guard prevents re-firing on data changes
  - Optional `isReady` gate to defer until interactive
  - Properties function called lazily via `setTimeout` so refs can be read

### 6. Filter Transition

- **Hook**: `useFilterTransition(options)`
- **Features**:
  - Non-blocking filter state transitions via React 18's `useTransition`
  - `isPending` flag for loading indicators
  - Auto-applies filter when items or filterFn change
  - Extended variant `useFilterTransitionWithDeps` for additional dependency tracking

### 7. Deferred Search

- **Hook**: `useDeferredSearch(options)`
- **Features**:
  - Responsive search-as-you-type via a 150 ms DEBOUNCE — deliberately not
    `useDeferredValue`, whose interruptible render breaks FlashList
  - `isStale` flag when query changed but results haven't caught up
  - Configurable minimum query length
  - Extended variant `useDeferredSearchWithSort` for combined search + sort

### 8. Deferred Render

- **Hook**: `useDeferredRender(delay?)`
- **Features**:
  - Returns `false` initially, transitions to `true` when React's concurrent scheduler is idle
  - Uses `useDeferredValue` with initial value — replaces `requestIdleCallback` (iOS reliability issues)
  - Ideal for gating heavy renders behind skeleton placeholders

### 9. After Interaction

- **Hook**: `useAfterInteraction(callback, options?)`
- **Features**:
  - Runs callback via `requestIdleCallback()` after navigation animations settle
  - Ensures heavy work doesn't interfere with navigation transitions
  - `enabled` gate option

### 10. Performance Dashboard

- **Location**: Profile → Performance Dashboard (from profile settings list)
- **Availability**: Development builds only (`__DEV__`)
- **Views**:
  - Slowest Components table
  - Slowest Screen Transitions table
  - Recent Memory Snapshots list
  - Clear data functionality

## Architecture

### Data Flow

```
Component/Screen
    ↓
Performance Hook (useRenderTime, useScreenTransition, useMemoryMonitor, etc.)
    ↓
Telemetry Service (metrics reporting)
    ↓
Performance Store (isolated Zustand store — separate from main app store)
    ↓
Performance Dashboard (UI)
```

### File Structure

```
src/
├── services/
│   └── performance/
│       ├── types.ts              # Type definitions
│       ├── MemoryMonitor.ts      # Memory monitoring service
│       └── NativePerformanceService.ts # Central observer (startup, measures, HTTP)
├── hooks/
│   └── performance/
│       ├── useRenderTime.ts      # Component render tracking
│       ├── useMemoryMonitor.ts   # Memory usage tracking
│       ├── useScreenTransition.ts # Screen navigation tracking
│       ├── useFPSMonitor.ts      # Frame rate monitoring (DEV only)
│       ├── useScreenTelemetry.ts # One-time screen view tracking
│       ├── useFilterTransition.ts # Non-blocking filter transitions
│       ├── useDeferredSearch.ts  # Responsive search (debounced, NOT deferred)
│       ├── useDeferredRender.ts  # Deferred render until idle
│       └── useAfterInteraction.ts # Run callback via requestIdleCallback
├── store/
│   ├── performanceStore.ts       # Isolated performance Zustand store
│   └── slices/
│       └── performanceSlice.ts   # Performance state management
└── screens/
    └── profile/
        └── PerformanceDashboard.tsx # Dashboard UI
```

## Implementation Details

### Types (`src/store/slices/performanceSlice.ts`)

```typescript
interface RenderMetrics {
  componentName: string;
  renderCount: number;
  lastRenderTime: number;
  avgRenderTime: number;
  maxRenderTime: number;
  totalRenderTime: number;
  lastRenderTimestamp: number;
}

interface ScreenMetrics {
  screenName: string;
  transitionCount: number;
  lastMountTime: number;
  lastInteractiveTime: number;
  avgMountTime: number;
  avgInteractiveTime: number;
  maxMountTime: number;
  maxInteractiveTime: number;
  totalMountTime: number;
  totalInteractiveTime: number;
  lastTransitionTimestamp: number;
}

interface MemorySnapshot {
  timestamp: number;
  usedBytes: number;
  limitBytes?: number;
  usagePercent: number;
  context?: string;
}

interface PerformanceConfig {
  enabled: boolean;
  trackRenders: boolean;
  trackMemory: boolean;
  trackScreens: boolean;
  sampleRate: number;
  slowRenderThreshold: number;
  memoryWarningThreshold: number;
  maxMemorySnapshots: number;
}
```

### Configuration Defaults

```typescript
const DEFAULT_PERFORMANCE_CONFIG = {
  enabled: true, // Enabled in all environments — telemetry pipeline handles routing
  trackRenders: true, // Track component renders (sampled in production)
  trackMemory: false, // Disabled — RN memory APIs are unreliable
  trackScreens: true, // Track screen transitions in all environments
  sampleRate: __DEV__ ? 1.0 : 0.2, // 100% in dev, 20% in release
  slowRenderThreshold: __DEV__ ? 500 : 16, // Android emulator adds 5-10x overhead; 16ms = 60fps for production
  memoryWarningThreshold: 80, // Warn at 80% memory usage
  maxMemorySnapshots: 100, // Keep last 100 snapshots
};
```

### 11. Native Performance Service

- **Service**: `NativePerformanceService` (singleton)
- **Library**: `react-native-performance` v6
- **Metrics Reported**:
  - `app_native_launch_ms` — Native platform initialization time
  - `app_js_bundle_load_ms` — Hermes bytecode load/parse time
  - `app_content_appeared_ms` — Time from process start to first content visible
  - `http_request_duration_ms` — HTTP request duration by host (auto-captured)
- **Features**:
  - Three `PerformanceObserver` instances (native marks, measures, resources)
  - Buffered observation captures marks emitted before JS runs
  - Central routing: `useScreenTransition` creates marks/measures, observer routes to telemetry
  - GraphQL endpoint filtered from HTTP metrics to avoid double-counting
  - Resource logging enabled via `setResourceLoggingEnabled(true)`

## Usage Examples

### 1. Track Screen Performance

```typescript
import { useScreenTransition } from '#hooks/performance';

export const MyScreen: React.FC = () => {
  // Automatically tracks mount and interactive time
  useScreenTransition('MyScreen');

  return <View>...</View>;
};
```

### 2. Track Component Renders

```typescript
import { useRenderTime } from '#hooks/performance';

export const MyComponent: React.FC = () => {
  // Track render performance with custom options
  useRenderTime('MyComponent', {
    enabled: __DEV__,
    sampleRate: 1.0,
    slowThreshold: 16,
  });

  return <View>...</View>;
};
```

### 3. Monitor Component Memory

```typescript
import { useMemoryMonitor } from '#hooks/performance';

export const ImageHeavyComponent: React.FC = () => {
  // Track memory usage on mount/unmount
  useMemoryMonitor('ImageHeavyComponent', {
    enabled: __DEV__,
    trackMount: true,
    trackUnmount: true,
  });

  return <View>...</View>;
};
```

### 4. Access Performance Data

```typescript
import { usePerformanceMetrics } from '#store/performanceStore';

const MyComponent = () => {
  const { componentMetrics, screenMetrics, memorySnapshots } =
    usePerformanceMetrics();

  // Use the data...
};
```

Outside React, `#store/performanceAccessors` records a render, a screen
transition or a memory snapshot.

## Integration Points

### Current Integrations

**Screens using `useScreenTransition`:**

- **Pantry:** PantryMain, PantryItemDetail
- **Shopping List:** ShoppingListMain, ItemDetail
- **Recipe:** RecipeMain, RecipeSearch, RecipeDetail
- **Home:** HomeManagement, HomeDetailScreen, StorageLocationsScreen
- **Onboarding:** OnboardingSetupScreen, HouseholdStepScreen, DietaryStepScreen, ReceiptStepScreen, OnboardingCompleteScreen
- **Profile:** ProfileScreen
- **Notifications:** NotificationListScreen

**Other integrations:**

1. **App.tsx** — NativePerformanceService initialized after Telemetry (startup marks, HTTP timing, measure routing)
2. **App.tsx** — MemoryMonitor started on app initialization (10s sampling)
3. **ProfileScreen** (src/screens/profile/ProfileScreen.tsx:143) — navigates to `PerformanceDashboard` from the profile settings list
4. **RootNavigator** (src/navigation/RootNavigator.tsx) — PerformanceDashboard route registered

### Telemetry Metrics

All performance data is reported to the Telemetry system:

**Counters:**

- `component_render_count` - Commits per component (re-render churn)
- `slow_screen_transitions_total` - Count of slow transitions
- `app_memory_warnings_total` - Memory warning events
- `app_memory_critical_total` - Critical memory events
- `feed_snapshot_total` - A change feed scope read in full, by `kind`
- `feed_resync_total` - A held position the server no longer serves, by `kind`
- `feed_evicted_total` - A scope removed on the server's say-so, by `kind`

**Histograms:**

- `app_native_launch_ms` - Native platform launch time
- `app_js_bundle_load_ms` - JS bundle load time
- `app_content_appeared_ms` - Time to first content visible
- `http_request_duration_ms` - HTTP request duration by host
- `offline_queue_drain_ms` - One drain that had writes to send
- `feed_pull_ms` - One change feed pull, sent to applied
- `component_commit_gap_ms` - Distribution of wall time between a component's
  consecutive commits. NOT render cost (includes idle time): React's
  `<Profiler onRender>` would give true `actualDuration`, but
  `ReactFabric-prod.js` strips `onRender`, so it cannot report from a release
  build. Use `component_render_count` for re-render churn.
- `screen_mount_duration_ms` - Screen mount time distribution
- `screen_interactive_duration_ms` - Time to interactive distribution
- `screen_transition_duration_ms` - Total transition time distribution

**Gauges:**

- `app_memory_used_bytes` - Current memory usage
- `app_memory_limit_bytes` - Memory limit
- `app_memory_usage_percent` - Memory usage percentage

## Performance Considerations

### Minimal Overhead

1. **Sampling**: Only 20% of commits tracked in release builds, and per-cell
   FlashList instrumentation only 5% of sessions — the latter because the
   wrapper costs ~30-60 ms of a ~320 ms first-layout window, so it is a
   measurement-accuracy guard, not a volume knob. Do not raise it.
2. **Selective Tracking**: Render and screen tracking enabled in all environments; memory tracking disabled
3. **Efficient Storage**: Limited retention (50 components, 30 screens, 100 snapshots)
4. **No Re-renders**: Uses `useRef` to avoid triggering component re-renders

### Memory Management

1. **Automatic Trimming**: Old metrics automatically removed
2. **No Persistence**: Performance data not saved to storage
3. **Production Safe**: Tracking enabled with low sample rates; dashboard is DEV-only

## Best Practices

### When to Use Performance Hooks

✅ **Good Use Cases:**

- Main navigation screens (always)
- Complex list components with many items
- Components with expensive calculations
- Image-heavy components
- Components with known performance issues

❌ **Avoid:**

- Simple presentational components
- Components that render very frequently (animations)

Do not avoid release builds: these metrics are available in all builds and
routed to OTLP because release is where the numbers are valid. Debug is for
attribution only.

### Performance Thresholds

- **Render Time**: Target <16ms (60fps)
- **Screen Transition**: Target <500ms
- **Memory Growth**: Warning if >10MB not released on unmount

## Troubleshooting

### Common Issues

**1. No data in Performance Dashboard**

- Ensure you're in development mode (`__DEV__` is true)
- Navigate through the app to generate metrics
- Check that performance tracking is enabled in settings

**2. Performance overhead**

- Reduce sample rate in configuration
- Disable tracking for non-critical components
- Consider release mode, where commit sampling is 20%

**3. Memory measurements inaccurate**

- React Native has limited memory APIs
- Fallback estimates used on some platforms
- Focus on relative changes, not absolute values

## Future Enhancements

### Potential Improvements

1. **Performance Budgets**: Set thresholds and alerts
2. **Automated Reports**: Export performance data
3. **Component-Level Memory**: More granular memory tracking
4. **Network Performance**: Track GraphQL query times
5. **User Settings**: Enable/disable tracking per feature
6. **Historical Data**: Persist metrics across sessions
7. **Flame Graphs**: Visual render tree analysis

## Testing

### Manual Testing Checklist

- [ ] Navigate to Profile → Performance Dashboard
- [ ] Navigate to PantryMain - verify metrics appear
- [ ] Navigate to ShoppingListMain - verify metrics appear
- [ ] Navigate to RecipeSearch - verify metrics appear
- [ ] Check memory snapshots update every 10s
- [ ] Verify slow component warnings in console
- [ ] Test "Clear Performance Data" button
- [ ] Verify dashboard shows empty state when no data

## Measurement protocol

CLAUDE.md § Working agreements holds the rule as one line; this is the reading
behind it. Measurement decides what to change; it is not the
confirmation step. A check that names no build, no device and no sample size
turns an emulator reading into a conclusion about hardware. Audit write-ups are
scratch and untracked (`.gitignore`), so every number a rule rests on lives here.

**A mechanism is not a cause.** Confirming in library source HOW something works
says nothing about its SHARE of the time. Measure the share first.

**Read a metric's definition before reasoning from its name.** The contract table
is `docs/telemetry-setup.md` § Metric Reference, kept complete by
`__tests__/telemetry/metricContracts.test.ts`. `app_js_entry_to_store_ready_ms`
spans JS entry → rehydrate, a module-evaluation window; the hydration inside it is
~5 ms, so a name reading as "hydration" sends a whole optimisation pass after
those 5 ms.

**Numbers come from a release build; attribution may come from debug — never mix
them in one comparison.** A debug build overstates mount and append cost. In a
debug bundle the FIRST heavy `require` after a timing mark absorbs ~200 ms that
belongs to no module: move an unrelated import in front of it and the cost
follows the position, not the module. `localRelease` is the measuring build
(`docs/development.md` § Android variants).

**Emulator numbers understate hardware; re-measure on a device before acting.**
`flashlist_initial_load_ms` for the same screen: 40 ms on the Pixel_9a emulator,
301–934 ms on an SM-S908U1. Emulator frame stats cannot be used at all: its
software GPU alone takes 16–20 ms per frame.

**An iOS simulator runs faster than an iPhone too.** It does not emulate a CPU; it runs arm64 natively
on the Mac's cores, so an iOS-sim number beside an Android-device number compares
two host machines, not two platforms. Compare iOS to iOS, build over build. iOS
has no OS-side fully-drawn marker (no API accepts an app-declared signal), so the
two-method agreement that backs `app_fully_drawn_ms` on Android does not carry
over; `scripts/ios-frame-sample.mjs` is the only cross-check.

**A startup metric is bounded, and the drop is counted.** `app_fully_drawn_ms`
latches once, and `HomeTabs` is lazy — only the Today tab mounts at cold start,
and it marks the launch drawn when its overview shows (`useMarkFullyDrawn`), so
an instrumented list can only latch after a navigation. Past `STARTUP_WINDOW_MS` (10 s,
`src/services/performance/startupProfiling.ts`, shared with the profiler's own
fallback) nothing is emitted and `startup_window_exceeded_total` increments, so an
EXCLUDED launch stays distinguishable from an unmeasured one. The bound is not
defended by argument: a non-trivial rate on that counter is the evidence for
changing it.

**A terminating condition reads the UN-SMOOTHED signal.** A latch reading a
presentation hold (a skeleton's minimum time on screen) puts the hold under
`app_fully_drawn_ms` as a floor, so any improvement below the hold is
structurally unmeasurable — the same defect as reading a
threshold-gated `slow_*_total`. Measurement takes `initialSkeletons`, presentation
keeps `showSkeletons`. Every `app_fully_drawn_ms` figure recorded before
2026-08-26 is invalid: it predates both this fix and the profiler-suppression fix.

**State the instrument's resolution.** A difference smaller than one sample is not
a result: the phone's ~450 ms screenshot sampling cannot resolve a 100 ms change
(an iOS simulator's simctl loop samples at ~176 ms, which
`scripts/ios-frame-sample.mjs` reports for each run),
and a series that returns the same value for two different builds is not
measuring them.

**Run a control before believing an attribution.** Vary something you do NOT
believe in. If the cost follows it, the attribution was positional.

**Never read a performance value from a `slow_*_total` counter's labels.** They
are threshold-gated and structurally cannot show the fast half of the
distribution. Read the `_bucket`/`_sum`/`_count` histogram series.

**Judge an intermittent mode against a distribution, not a handful of samples.**
Per-session counters plus lingering series make cross-session aggregation
(`sum(...) by (screen)`) untrustworthy — read per session.

**Match the instrument to the symptom.** HITCHING (occasional long frames) is a
re-render problem: read React commit counts or
`flashlist_data_reference_changes`. A FRAME-RATE CEILING (every frame uniformly
over budget) is not: read `adb shell dumpsys gfxinfo <pkg> framestats` on a
DEVICE and decompose per phase. On the pantry the UI thread — where per-row view
count and Yoga layout live — is 1.5 ms of a 17 ms frame, so "reduce views per
row" measures out false while React-render reasoning points the same wrong way.
Per-phase table: `docs/flashlist-performance-analysis.md`.

**Check the panel's refresh rate before calling a frame slow.**
`adb shell dumpsys display | grep mActiveModeId` gives the active mode; read its
`vsyncRate`. The SM-S908U1 runs at 96 Hz, so its budget is 10.4 ms, not 16.7 ms.

**On a phone, reach the local API through `adb reverse tcp:4000 tcp:4000`**, or
the app runs cache-only and the numbers measure that. Discard the first run after
each install. Release metrics carry `device_type` (emulator or device), never
`device_model`.

**Before calling a ratio anomalous, check that the per-run ranges don't overlap
and that both sides ran on the same data.** Record the installed version of the
package under test beside the number: a parallel session can upgrade it
mid-experiment.

## Hermes startup profile

`localRelease` captures a Hermes CPU profile of startup with React Native's own
`HermesSamplingProfiler` (`StartupMarkModule`). `armStartupProfiling.ts` arms it
at JS entry, and it stops when the launch is marked fully drawn, so the profile
spans `app_fully_drawn_ms`'s window; a profiled run emits no histogram.

1. Set the flag on the gradle command:
   `HERMES_PROFILE_STARTUP=true ./gradlew assembleLocalRelease`. `metro.config.js`
   regenerates `env.generated.ts` from gradle's environment, so
   `npm run genenv` alone ships the old value.
2. Delete `android/app/build/generated/assets/react/<variant>`: gradle does not
   treat `env.generated.ts` as a bundle input and can ship the previous bundle
   (the tell is `LOG:Done writing bundle output`).
3. Check that a trace appears in the app's external files directory. A build
   that succeeds proves nothing about the flag.

The profiler stops with `dumpSampledTraceToFile()`, then `disable()`; disabling
first discards the samples. It samples about every 10 ms, so compare medians
across runs, never one profile.

## Recorded measurements

### View managers at startup (2026-08-25)

`viewManagerProbe.ts` counted 48 view managers, each asked for its constants
once at startup: the cost is the count. `react-native-svg` (15.15.4) is 29 of
them, 33.4 ms on the SM-S908U1 and 12.1 ms on the emulator, loaded through its
barrel. Deep imports of its primitives are fatal ("Tried to register two views
with the same name RNSVGDefs"): `react-native-svg-transformer` turns each `.svg`
asset into a barrel import, so a deep import only adds a second copy. The lever
is the `.svg` assets; untested.

### Readers on the hot-path writes (2026-09-30)

What the rule "a mutation returns `<Type>Readers`" costs on the two writes a
person repeats fastest, against the documents they replaced (the tree at
`abe49cf6a`). Each run interleaves the pre-change document, the current one and
the current one again as an A/A control, in shuffled order, on the same row.

**Server and payload** — host to the local dev API, 60 samples per arm:

| Write                                      | Response   | p50      | p90      | Control p50 |
| ------------------------------------------ | ---------- | -------- | -------- | ----------- |
| `ToggleShoppingListItemPurchased`, before  | 1.3–1.5 KB | 98.2 ms  | 108.9 ms |             |
| `ToggleShoppingListItemPurchased`, readers | 3.5–3.6 KB | 105.9 ms | 117.2 ms | 105.8 ms    |
| `UpdatePantryItemQuantity`, before         | 0.4 KB     | 87.6 ms  | 105.6 ms |             |
| `UpdatePantryItemQuantity`, readers        | 5.0 KB     | 105.6 ms | 124.1 ms | 104.2 ms    |

Of the quantity write's +18 ms, the pantry's `stats(today:)` is ~7 ms and the
storage location ~3 ms — totals the write moves. The stack's catalog `item`
(nutrition facts, photos and variants, categories) is 3.3 KB of the 5.0 KB and
~3–7 ms, and a quantity change moves none of it.

**Client** — `cache.write` of the recorded responses into a fresh `makeCache()`,
alternating two states so every write changes values; debug build, Hermes, iPhone
18 Pro and iPhone 17 simulators, 300 samples per arm:

| Write                                            | Before p50     | Readers p50    | Control p50    |
| ------------------------------------------------ | -------------- | -------------- | -------------- |
| Toggle (18 Pro / 17)                             | 0.76 / 0.76 ms | 1.80 / 1.76 ms | 1.76 / 1.79 ms |
| Quantity (18 Pro / 17)                           | 0.36 / 0.35 ms | 2.41 / 2.29 ms | 2.34 / 2.27 ms |
| Quantity, catalog `item` cut to its key (18 Pro) |                | 0.87 ms        | 0.87 ms        |

A debug build overstates this (dev-mode Apollo checks every result) and nothing
in a release build resolves a few milliseconds of JS: a debug upper bound is the
reading. None of it is in a tap's path — local-first writes update the screen
before they send — so the cost is one background task per write, under a frame.
**Decision:** the readers stay on these writes. If production
`graphql_request_duration_ms` or payload volume ever says otherwise, the lever is
the catalog `item` subtree, not the totals.

### Apollo result-cache fill (2026-11-20)

`src/apollo/config.ts` capped Apollo's three result caches at 3000 / 2000 /
2000 entries, below Apollo 4.2's defaults of 50000 / 10000 / 5000 (its comments
called them increases). `client.getMemoryInternals()`, read on the iPhone 17
simulator (debug build) after visiting every tab on the e2e account: 1,243
normalized objects, among them 105 pantry stacks, 82 recipes and 13 list lines.

| Cache                                   | Cap  | After two tabs | After every tab |
| --------------------------------------- | ---- | -------------- | --------------- |
| `inMemoryCache.executeSelectionSet`     | 3000 | 2221           | 3000            |
| `inMemoryCache.executeSubSelectedArray` | 2000 | 185            | 323             |
| `inMemoryCache.maybeBroadcastWatch`     | 2000 | 56             | 91              |

The reading counts entries, not time, so the simulator does not skew it. A
full selection-set cache evicts results that live watchers then recompute
from scratch on the next write. **Decision:** the three result caches run on
Apollo's defaults. The document caches (`print`, `canonicalStringify`,
`documentTransform.cache` and the rest) held 6 to 44 entries and keep their
reduced sizes.

### Time to Today, before the first-screen sync (2026-12-10)

`today_ready_ms` (`docs/telemetry-setup.md`) with the 3 s start-up timer still in
and the feed reading one kind at a time. A Release build of `7d5f2ec2a` plus the
uncommitted first-screen-sync groups 2–3, with `MEASURE_LIST_TIMINGS=true`, on
the iPhone 18 Pro simulator (iOS 27.0) against the local API, signed in as the
local dev test account (7 lists, 1 pantry, 4 plans, 95 recipe scopes). Times run
from the clock's start (`startTodayClock`) and are the `[measure]` lines in the
simulator's log (`log stream --level info`); request counts are its
`graphql_requests_total` lines, checked against the native network capture. **A simulator figure:** compare it only with the same
simulator, build over build.

| Run                | `today_ready_ms` | Requests before ready | Feed's first request |
| ------------------ | ---------------- | --------------------- | -------------------- |
| Sign-in 1          | 4,719            | 46                    | +3,033 ms            |
| Sign-in 2          | 4,697            | 46                    | +3,037 ms            |
| Sign-in 3          | 4,593            | 46                    | +3,041 ms            |
| **Sign-in median** | **4,697**        |                       |                      |
| Launch 1           | 561              | 2                     | +3,488 ms            |
| Launch 2           | 513              | 2                     | +3,447 ms            |
| Launch 3           | 506              | 2                     | +3,441 ms            |
| **Launch median**  | **513**          |                       |                      |

Every sign-in follows a sign-out, which leaves the device holding no rows. Of
a sign-in's 4.7 s, 3.0 s is the timer: the feed's first request leaves 3 s after
the sign-in answer. The remaining 1.7 s is one kind after another: REFERENCE's
20 snapshot pages (~30 ms each) land at +3.7 s before anything Today shows,
then lists (+4.1 s), the pantry (+4.5 s), homes (+4.6 s) and plans (+4.7 s),
which is when Today is ready. The pass ends at 72 requests. A launch draws
Today from the rows it holds in ~0.5 s and asks the server nothing for it. The
first sign-in on a fresh install stopped at the remember-me prompt, so it was
not timed. Its pass read the same 20 REFERENCE pages.

### Time to Today, after the first-screen sync (2026-12-10)

The same instrument, simulator, API and account as the run above, on a Release
build of `43be4abcc` plus the uncommitted rest of the change (groups 6–9): the
feed starts with the session and reads four kinds at once, the reference data
outlives a sign-out, and the server sizes the snapshot page. A sign-in "without
reference data" follows a sign-out and a removal of the replica's file, as the
baseline's sign-outs left it; one "with reference data" follows a plain sign-out,
which now keeps it.

| Run                              | `today_ready_ms` | Requests before ready | Feed's first request |
| -------------------------------- | ---------------- | --------------------- | -------------------- |
| Sign-in without reference data 1 | 833              | 25                    | +31 ms               |
| Sign-in without reference data 2 | 721              | 25                    | +30 ms               |
| Sign-in without reference data 3 | 719              | 25                    | +30 ms               |
| **Median** (baseline 4,697)      | **721**          |                       |                      |
| Sign-in with reference data 1    | 625              | 23                    | +24 ms               |
| Sign-in with reference data 2    | 671              | 26                    | +24 ms               |
| Sign-in with reference data 3    | 672              | 24                    | +23 ms               |
| **Median**                       | **671**          |                       |                      |
| Launch 1                         | 390              | 4                     | +310 ms              |
| Launch 2                         | 490              | 4                     | +407 ms              |
| Launch 3                         | 502              | 4                     | +422 ms              |
| **Launch median** (baseline 513) | **490**          |                       |                      |

A sign-in without reference data sends, before Today is ready: the account's
5 snapshot pages, 4 of REFERENCE's 20, the pantry's 3, the lists' 3, the
homes' 2, a page each of plans and templates, one `FeedScopes`, `FeedPokes`,
and the `Login`, flags, meal times and suggestions it always sent. With
reference data held it sends no REFERENCE request at all. A launch now also
asks `FeedScopes` and `FeedPokes` before Today is ready, as the feed no longer
waits 3 s; Today still draws from the rows it holds.

**Start-up, against the baseline's spread.** A launch's figures are no later:
`fully_drawn` 602–664 ms (baseline 609–680), `startup_duration` 514–581
(526–597), content appeared 1,886–2,144 (2,141–2,249), and its meal-times and
suggestions queries finish at +564–645 ms (+665–693). A sign-in's start-up
queries finish later: flags +91–173 ms (+63–73), meal times +86–170 (+60–68),
suggestions +338–571 (+180–201), and the account re-read device registration
starts +305–1,001 (+130–151). They now share the API with the feed's first
four kinds, which start at +23–31 ms; before, they had it alone for 3 s. Each
that Today shows still lands before Today is ready, and the account re-read is
not on its path.

**The replica's open varies with the host, not the launch.** It took 146, 69 and
86 ms on the first launch after each sign-in above, against 5–6 ms after them
and 6.5 ms in the baseline. Timing each step of the open (a Release build,
2026-12-10) put all of it in op-sqlite's native `open`, which runs
`sqlite3_open_v2` and SQLCipher's `sqlite3_key_v2`. Five plain relaunches
with no sign-in took 2.8, 3.4, 72, 12 and 89 ms there, while the Mac's load
average stood at 16–24. The app's own steps stayed under 5 ms: the key,
the first page, the schema check, the tombstone sweep and the positions. No
collection ran. A simulator on a busy host shows this, and a device is
needed to size it. `today_ready_ms{trigger=launch}` does not include it: its
clock starts when navigation picks the main app, after the open.

### Time to Today, with the API's larger pages (2026-12-10)

The same instrument, simulator, account and runs as above, on a Release build of
`ee87c4dbd` plus a reach read that sends no `first`, against the local API at
`d30b6f3ff`. There a snapshot page with no `first` fills the server's weight
budget (at most 1,000 rows), and a `syncScopes` page holds 500.

| Run                                          | `today_ready_ms` | Requests before ready | Feed's first request |
| -------------------------------------------- | ---------------- | --------------------- | -------------------- |
| Sign-in without reference data 1             | 1,349            | 17                    | +37 ms               |
| Sign-in without reference data 2             | 721              | 17                    | +29 ms               |
| Sign-in without reference data 3             | 740              | 16                    | +32 ms               |
| **Median** (before 721; baseline 4,697)      | **740**          |                       |                      |
| Sign-in with reference data 1                | 521              | 17                    | +25 ms               |
| Sign-in with reference data 2                | 588              | 18                    | +27 ms               |
| Sign-in with reference data 3                | 509              | 17                    | +24 ms               |
| **Median** (before 671)                      | **521**          |                       |                      |
| Launch 1                                     | 569              | 4                     | +487 ms              |
| Launch 2                                     | 504              | 4                     | +421 ms              |
| Launch 3                                     | 494              | 4                     | +411 ms              |
| **Launch median** (before 490; baseline 513) | **504**          |                       |                      |

Each kind on the first screen now reads in at most 2 pages: the account,
REFERENCE, the pantry and the lists in 2, and homes, plans and templates in 1
(before: 5, 20, 6, 3, 2, 1 and 1). The recipes read after them take 5 pages (8
before). A sign-in pass sends 26 feed requests without reference data and 23
with it (56 and 35 before), and its last answer arrives at +1.57–1.64 s and
+1.24–1.27 s (+2.02–2.16 s and +1.54–1.58 s before). Each `syncScopes` read was
already one page for this account: a session's first read names the first
screen's kinds and a second names the recipes', and neither reaches 100.

Today waits for the lists' last page. With reference data held, it lands at
+484 ms behind 2 list pages, against +637 ms behind 3 before. A sign-in without
reference data follows a relaunch: the new process's first requests take about
1.6 times as long as a warm app's (`FeedScopes` 147 ms against 92). The lists'
first page carries that delay, at 360–380 ms, so the median stays within the
earlier runs' spread. In the first sign-in, every request took about three times
as long as in the two after it, including those this change does not touch
(`MealTimes` 418 ms against 148–153). That slowness was the API's or the host's
first requests, not the page size. The launches opened the replica in 7–11 ms,
with a load average under 4.

## References

- [React Performance Profiling](https://react.dev/reference/react/Profiler)
- [React Native Performance](https://reactnative.dev/docs/performance)
- [Performance API](https://developer.mozilla.org/en-US/docs/Web/API/Performance)

## Changelog

### Doc update (2026-02-22)

Updated documentation to reflect current codebase state:

- Fixed store access pattern (`usePerformanceStore` from isolated store)
- Added missing hook descriptions (useFPSMonitor, useScreenTelemetry, useFilterTransition, useDeferredSearch, useDeferredRender, useAfterInteraction)
- Updated file structure to match actual files (removed nonexistent index.ts barrel files)
- Fixed config defaults (enabled in all envs, trackMemory disabled, slowRenderThreshold varies by env)
- Fixed MemoryMonitor description (uses react-native-device-info, not platform-specific fallbacks)
- Updated integration points to list all 19 screens using useScreenTransition
- Fixed Performance Dashboard navigation path (ProfileScreen, not AppSettingsScreen)

### Session 8 (2025-10-29)

**Added:**

- Performance types and interfaces (types.ts)
- useRenderTime hook for component tracking
- useMemoryMonitor hook for memory tracking
- useScreenTransition hook for screen navigation
- MemoryMonitor singleton service
- performanceSlice for state management
- PerformanceDashboard screen
- Navigation routes for PerformanceDashboard

**Status:** ✅ Complete

## Telemetry Transport

All metrics collected by the performance hooks (render times, screen transitions, memory snapshots) are sent to the configured OTLP backend via `HttpTransport`. For setup instructions, endpoint configuration, and switching between Grafana Cloud and self-hosted backends, see [Telemetry Setup](./telemetry-setup.md).
