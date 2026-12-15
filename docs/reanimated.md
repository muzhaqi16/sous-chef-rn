# Reanimated

What applies to Reanimated in this app beyond the rules in `.claude/rules/ui.md` § Motion.

## CSS for state and loops, shared values for the rest

Reanimated 4's docs put it plainly: "Reach for CSS transitions whenever an animation is
driven by _state_", and CSS animations for "self-contained, declarative motion: loading
spinners, pulsing badges, looping attention-grabbers". Shared values are for
"gesture-driven or scroll-driven interactions, screen transitions, or several animations
orchestrated together".

- **A state change that moves one node is a CSS transition** (`ExpandChevron`,
  `ProgressBar`, `HomeCard`'s highlight, `Reveal`). It is attached from the node's first
  commit, so the first value shows at once: a transition attached in the commit
  that changes the value animates nothing.
- **A loop that runs by itself is a CSS animation** (`SkeletonBase`'s shimmer, the barcode
  scan line, `GestureDemo`), with `css.keyframes` and the period as a literal.
- **Both are gated by `useMotionEnabled()`.** CSS motion ignores reduce motion, so a
  transition is left off and a loop is not mounted or stands still.
- **Shared values stay where CSS cannot do the job:**
  - gestures and scroll;
  - Skia and other live values;
  - a slide that must follow the selection but not a relayout (`ModeTabs`,
    `SegmentedControl`);
  - motion orchestrated across nodes, springs or a completion callback (the add menu,
    `AlertProvider`, `Chip`, `CompletionHero`).
- **A resting position is derived, never set once.** An indicator's spot is read
  live in `useAnimatedStyle` or a `useDerivedValue` over the layout state
  (`SegmentedControl`). A one-shot `sv.set()` after `onLayout` can be dropped
  while the UI runtime warms up on a cold boot, and nothing repeats it. Keep the
  view mounted, hidden by opacity until measured, and check on a true cold start.
- Curves come from `motion.cssEasing`, which mirrors `motion.easing` (Reanimated's
  `Easing.ease` is CSS `ease-in`).
- A worklet callback passed to a Reanimated hook, an animation's callback or an RNGH
  gesture hook carries no `'worklet'` directive: the Worklets plugin adds it. A helper
  called from a worklet still needs one.

## Layout animations run on the new engine

Reanimated's new layout-animation engine is the default, and the app runs on it. The app
has 36 `entering`/`exiting`/`layout` props in 16 files, none of them an `exiting` on a view
that stays in the flow (below). The ones that break visibly when the
engine regresses are listed under [Device checks](#device-checks).

### `exiting` runs when an ancestor unmounts

Removing a subtree starts the `exiting` of every descendant that has one, and
keeps the removed ancestors mounted as ghosts until those finish (Reanimated
4.8, `LayoutAnimationsProxy`), so the content that replaces them lays out under
them. A conditional swap whose outgoing side has rows with `exiting` wraps them
in `<LayoutAnimationConfig skipExiting>`. The wrapped child must reach the
native tree: a style-less `View` is flattened away and its mark never read, so
give it `collapsable={false}`.

### An `exiting` in the flow is drawn over what takes its place

A view leaving with `exiting` leaves layout at once and is drawn as a ghost, and
`entering`, `exiting` and `layout` all start on the same commit with no order. So
the views after it move into its space while it fades, and are drawn over it: a
form's next field over a fading error, a home card over a closing form, a new
suggestion row fading in under one still sliding out. Two mechanisms replace it:

- **A view that shows or hides in the flow is `Reveal`.** Its height is a CSS
  transition, so what follows moves with it; it clips only while it moves, and
  closed it renders nothing. Its spacing goes inside its content, and it sits
  where its parent sets no gap, grouped with the sibling it opens from: a gap
  outside it cannot slide, so it pops in as the Reveal mounts and out as it
  unmounts.
- **A row that leaves a list is `useRowPresence` over `useRowReflow`**, the order
  Android's `DefaultItemAnimator` uses: the data changes at the tap and the tapped
  row slides out in its place (`PresenceRow`). Rows hold still while any row
  slides, so a finger tapping down the list meets the rows it saw; then one drop
  takes every row that left while the rest glide into place, and the rows that
  arrived fade in after them, so the rows below a leaver and its replacement
  never move. A scroll drops every sliding row at once. The add sheet runs on it
  (`SuggestionList`), and so do the pantry delete and the shopping list's delete
  and tick. A change no tap waits on lands at once.

### React Native's `LayoutAnimation` does nothing on Android

FlashList documents removal as `prepareForLayoutAnimationRender()` then
`LayoutAnimation.configureNext`, and its guide calls `LayoutAnimation`
experimental on Android. React Native 0.88 attaches the driver to an Android
surface only under the `enableLayoutAnimationsOnAndroid` feature flag, which
defaults to `false` (`FabricUIManagerBinding.cpp`), so `configureNext` animates
nothing there: a pantry delete built on it jumped in one frame on an emulator.
Turning the flag on means overriding an internal React Native flag, and on
Reanimated 4.6+ both libraries then animate the same layout.

### Fallback flag

If the engine regresses something, switch back to the legacy engine in `package.json` and
rebuild natively. The flags are read at pod install and Gradle configuration time. The
legacy engine can't run shared element transitions, which are on by default, so the
fallback turns them off too:

```json
"reanimated": {
  "staticFeatureFlags": {
    "USE_LEGACY_LAYOUT_ANIMATIONS_PROXY": true,
    "ENABLE_SHARED_ELEMENT_TRANSITIONS": false
  }
}
```

Report the regression upstream: the legacy engine is a stopgap. The flag is also the maintainers' workaround for
[#10734](https://github.com/software-mansion/react-native-reanimated/issues/10734), an
Android SIGSEGV in `MountingCoordinator::pullTransaction` that is still open.

## Upgrading Reanimated

- **Bump Reanimated and Worklets in one command.** Each Reanimated minor pins one Worklets
  minor (`react-native-worklets@0.14.x` for 4.8), and each pins a range of React Native
  minors that `pod install` and Gradle enforce (`compatibility.json` in the package). Both
  are native: run `pod install`, then rebuild iOS and Android.
- **Run the Babel gate:** `npm run check:compiler-bailouts`. It compiles through the Worklets
  Babel plugin, which has to stay last.
- **Re-check reduce motion on a device:** with the OS setting on, a `withTiming`, `withSpring`, `withRepeat` and an entering builder finish at once (no probe: under Jest, worklets' mock never reduces an animation).
- **Check the deep imports into Reanimated.** `react-native-gesture-handler` imports
  `react-native-reanimated/src/createAnimatedComponent/NativeEventsManager`, and
  `@shopify/react-native-skia` imports `react-native-reanimated/lib/typescript/commonTypes`.
- **Jest is no signal.** `__tests__/setup/mocks/react-native-reanimated.js` replaces the
  library wholesale, so a green suite says nothing about the engine.
- **Run the [device checks](#device-checks)**, on a release build for anything that looks
  janky. Don't run them while a native build is going: under that load the shopping list's
  pager can stall mid-transition, which looks like a regression and isn't.

## Device checks

Ordered by risk. Exit animations come first, because they hand off to other machinery.

**Exit crossfades over mounting content.** These hand off to the FlashList first-layout
gate. Watch for a skeleton that never leaves, a flash of empty list, or a crash when you
switch tabs mid-fade.

- `src/features/shoppingList/components/ShoppingListTabs/ShoppingTab.tsx` and
  `PurchasedTab.tsx`: the skeleton overlay's `exiting={FadeOut}`
- `src/features/pantry/components/PantryListSkeletonOverlay.tsx`
- `src/components/performance/DeferredScreen.tsx`: the placeholder crossfade on the Pantry,
  Meal plan, Recipes and Shopping list tabs

**Layout transitions driven by state or the keyboard:**

- `src/features/auth/components/AuthFormTemplate.tsx`: `LinearTransition` timed to the
  keyboard. Open and dismiss the keyboard, and drag-dismiss it, on login and register.
- `src/features/home/screens/HomeManagement.tsx`: the staggered home rows on first paint
- `src/features/profile/screens/DietaryProfileScreen.tsx`: staggered `FadeIn` sections
  with `LinearTransition`
- `src/components/organisms/AnimatedItemSelector/`: `SelectorContent.tsx` and
  `ActionButtons.tsx`

**Row reflow (CSS transitions).** Delete a row on the pantry and the shopping list, and
tick a shopping-list row: it slides out in place, then the rows below slide up
(`useRowPresence`). In the add-items sheet, quick-add a
suggestion in the overview and under "More": the row slides out in place, the rows below
glide up after it, and the row that takes the freed fifth slot fades in last, never under
a moving row (`useRowPresence`). Tap three rows quickly, and scroll mid-slide.

**Inside bottom sheets**, where the engine runs inside gorhom's portal:

- `src/components/molecules/Chip.tsx`: reached through `MultiSelectChipSheet`,
  `CuisineSelector` and onboarding's `StaplesPicker`. Toggle chips quickly.
- The Add a meal sheet's dim must hold after the sheet settles and release on close.

**Shared element transition:** open a pantry item with recipe suggestions, tap a recipe
card, and watch its image fly into the hero; go back and watch it return. Try it with the
item screen scrolled, and with a back swipe cancelled halfway.

**Show/hide (`Reveal`):** open and close each, and watch what follows move with it, never
drawn over the closing content and with no jump at either end: the `BaseInput` error (submit an invalid form, then fix
it), `CollapsibleChipPicker` (Consume's Purpose), `UnitPicker`'s "More" units, the share
code row (Share List, public sharing on and off), the Homes create/join form and Store
mode's store field.

**Small enter/exit toggles:** `StorageLocationAdvancedSection`, `EmptyState`, `HomeStats`

## The keyboard handler's `[]` stays

`AuthFormTemplate.tsx` passes `[]` as the deps of `useGenericKeyboardHandler`. Keep it:
keyboard-controller uses it as the deps of its own `useLayoutEffect`, so removing it
re-registers the keyboard handler on every render.

## Shared element transitions

A `CachedImage` given a `sharedTransitionTag` flies to the image with the same tag on the
next screen: a recipe card on `PantryItemDetail` into the `RecipeDetail` hero, and back.

- **Every leaf screen sits in a `SharedTransitionBoundary`** that is active while the
  screen is focused (`ScreenBoundary`). The screen layouts in
  `src/navigation/layouts/TopInsetLayout.tsx` add it, so a screen gets it from its
  navigator. A screen that is itself a navigator takes `navigatorScreenLayout`, which adds
  none: a boundary around a navigator pairs its screens' tags with the wrong screen.
- **Both ends use the same native component and the same style.** `CachedImage` renders
  the animated `TurboImage` and sets its one `SharedTransition` (`motion.timing.SLOW`, the
  standard curve) whenever it has a tag, and a transition runs the style of the view it
  starts from, so both directions match. The builder stays out of `motion`: worklets
  capture that object whole, and a builder can't be copied to the UI runtime.
- **The target mounts with the screen.** A tagged view that mounts later, after its data
  loads, doesn't move. `RecipeDetail` draws its hero from the opening hint's image before
  the recipe arrives, the same URL the card shows.
- **A tag is used once per screen.** Build it from the item's key, as
  `recipe-image-${providerRecipeId}` does.
- Reduce Motion skips the transition, and both views show in their own places.
