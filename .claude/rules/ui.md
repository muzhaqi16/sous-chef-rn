---
paths:
  - 'src/components/**'
  - 'src/features/*/components/**'
  - 'src/features/*/screens/**'
  - 'src/features/*/ui/**'
  - 'src/screens/**'
  - 'src/theme/**'
  - 'src/styles/**'
  - 'src/constants/**'
  - 'src/assets/**'
  - 'src/utils/validation/**'
---

# UI: screens, sheets, rows, styles, forms

Review rules; lint holds the rest and names it in its finding. Mechanism and
traps: `docs/ui-layer.md`. Skills: `react-native-unistyles-v3`,
`react-navigation`.

## One mechanism per concern (§ One mechanism per concern)

- Each concern is solved once, and the lint finding names the mechanism when you reach past it: a growing list `FlashList`, an image `CachedImage`, a modal `useStandardBottomSheet`/`alertService`, a bar's menu an action's `menu`, a date or quantity the `src/utils` formatters, money `useMoney`, device storage a Zustand slice, loading `Loading`, a toast `toastService`, navigation `useAppNavigation`, text `<Text role>` + `tone`, inputs `ThemedTextInput`, icons `<Icon tone>`, colour and spacing `theme.*`, elevation `theme.shadows`, text on a fill its `on*` token, local search `useLocalSearch`. `choice`
- A sheet is `Sheet`; a centred dialog is `Dialog`; a full-screen form is `FormScreen`. `choice`
- A control that switches what a screen shows is `ModeTabs`, with the view's actions in `trailing`; a choice inside a form is a `SegmentedControl`. `choice`
- Radius and z-index are `theme.*` tokens; a duration or spring is in `foundations/motion.ts` and a curve in `theme/motion.ts`, read as `theme.motion` in a stylesheet and `motion` elsewhere. `choice`
- A form is react-hook-form + a yup schema beside it. `choice`
- A kit component sits in the tier for what it renders (atoms, molecules, organisms, templates: `src/components/atoms/README.md`). `choice`
- Reusing a kit component keeps its ownership rules (the page-gutter author, for one): pass config to the owner, never wrap it. `choice`
- An icon `Ionicons` lacks is an app glyph (SVG in `glyphs/`, listed in `NOTICE.md`); no second icon font. `choice`

## Screens and headers (§ Screen scaffold and sheet shell; § Navigation)

- `Screen` never applies the top inset: the navigator does; a bare `<SafeAreaView>` (no `edges`) insets all four sides. `fact` (react-native-safe-area-context 5.9.1; no probe)
- A screen scrolls as one page: never a `ScrollView` inside a `Screen`; use `scroll="scroll"` or `"form"` and hand `refresh` to the template. `choice`
- The loading branch stays inside the header wrapper. `choice`
- A screen presented as a modal takes `close`; a step inside a modal flow pushes as a card. A pushed screen shows back; one presented from the bottom shows close in the same slot. `choice`
- A state shown in place of a screen's content takes every back with `usePreventRemove`. `choice`
- The bar keeps the platform's title; no custom title view. `choice`
- Past three actions the rest go behind "more"; callers lead with the most used. `choice`
- A tab header is its title and at most two actions for that tab; app-wide controls live on Today. `choice`
- A title that names a switchable thing switches it (`header.switchable`); no separate action opens the same picker. `choice`
- One way in per action: a menu or sheet never repeats an action a visible control offers. `choice`
- A control in a header's action row carries the header action box (padding `xs`, 44 dp target). `choice`
- `scroll` and `none` pad by the bottom inset plus `pageBottom`; a `list` child reads `useScreenListInset()`. `choice`
- Every scrolling page keeps a focused field above the keyboard; an action that must stay reachable while typing goes in `footer`. `choice`
- `leadIn={false}` only where the first child brings its own lead-in. `choice`
- A tab root's chrome sits above its list, never inside `ListHeaderComponent` and never as an overlay. `choice`
- A tab gives its `+` its add actions with `useTabBarAddMenu(actions)`. `choice`
- Disabled, never hidden: an action that cannot run carries a `disabledReason`. `choice`
- A screen shows each count once. `choice`
- A miss offline is never an answer: data the device does not hold is `useDataState`'s `offline`, never "none", "not found" or empty days; a search with no held match says so through `useNoMatchCopy`. `choice`
- A tip shown unasked waits for a clear screen; a guide the user started passes `startedByUser`. `choice`
- A recipe is cooked only from the Meal Plan, by completing its meal (`PlannedMealCook`); the recipe screen shows its cooking history and offers no cook (`docs/meal-planning.md` § Completing a meal). `choice`

## Spacing (§ Spacing)

- No component root carries an outer margin; the parent's `gap` spaces blocks (`pageTop` under the header, `sectionGap` between sections, `stackGap` within a form, sheet or section); a negative touch-target pull and `layout.rowGap` are the exceptions. `choice`
- Rows outside a list sit in a `RowGroup`; controls fixed above a list are `ListWithControls`. `choice`
- Space is measured to what is drawn: a target is pulled by its slack (`pulled`, `start`/`end` beside another target). `choice`
- A zero-size child still takes a flex `gap`: render `null`, not an empty view. `fact` (react-native 0.88.2; no probe)
- A row thumbnail carries no margin; a skeleton row uses the row primitives, its container adds no gap and owns the gutter only as a standalone sibling list. `choice`

## Rows (§ The list row; § Row actions)

- A list row is a `RowCard` + `rowSurface` + `rowContent`: the `theme.layout.row*` steps, `rowType` for its text, its photo or nothing (no placeholder or stand-in icon). `choice`
- A row's status is its `StatusLine` alone, with no border, tint or badge repeating it. `choice`
- The whole row opens its detail; no row shows a chevron. `choice`
- A control in a row sits beside the row's press (`RowFrame`), never inside it; `rightElement` holds nothing that presses. `choice`
- A row's secondary actions with no control of their own go to the surface as `accessibilityActions`. `choice`
- A swipeable row takes `leftActions`/`rightActions` of `SwipeAction` descriptors (`key` is also the accessibility action name), built by `SwipeableItem/commonActions.ts`; a swipe row is handed its press (`SwipeRowPress`), and `GestureRowContext` makes `IconButton` press through RNGH. `choice`
- A FlashList row a tap removes leaves through `useRowPresence` over `useRowReflow`: the write runs at the tap, never after the slide; the cell is a `PresenceRow` under `RowPresenceContext` and reads its row through the entity's preserved read (`usePreservedPantryItem`), and the list takes the hook's `rows` and `onScrollBeginDrag`. `choice`

## Search, chips, badges (§ Search, sort and modes)

- A search field holds only the query and its clear control, and every screen draws `SearchBar`; at most one control sits beside it (`accessory`), and it sorts or filters the list. `choice`
- Search runs on the keyboard's Search key; no submit button. `choice`
- A chip is `Chip`, a row of them `ChipScrollRow`; a count sits in a badge; no per-item colour or drawing. `choice`
- A selectable chip is the kit `Chip`, never a `Button` whose variant flips on its own press: the press-spring commit drops the label colour on Android. `fact` (react-native-reanimated 4.8.1, upstream #10622; no probe, device)
- A count badge is the only sign a control is active; a filtered list hides what describes the whole pantry (the stock-check banner). `choice`
- Store mode is its own screen; the main shopping list carries no aisle UI. `choice`

## Unistyles, type and colour (§ Unistyles; § Typography roles; § Elevation & on-fill colour)

- `StyleSheet.create(theme => …)` styles RN primitives; runtime flags go through `styles.useVariants(…)`; a per-element value is a dynamic function style; merge a caller style as `style={[styles.x, callerStyle]}`; an element that can't take a `role` spreads `...theme.type.<role>`; switches use `BaseSwitch`. `choice`
- Every key a `StyleSheet.create(theme => …)` declares is read. `choice`
- `withUnistyles(Component)` themes a third-party component's props; a wrapper 2+ files use lives in `src/components/atoms/themedComponents.tsx`, a single-use one beside its user. `choice`
- Never wrap a `Pressable`, RN's or RNGH's, with `withUnistyles`: it replaces a function `style` with `{}`. `fact` (react-native-unistyles 3.9.1; no probe)
- `useUnistyles()` only for runtime metadata (`rt.*`): a `theme.*` read re-renders on every theme change; the exceptions are listed in § Unistyles. `fact` (react-native-unistyles 3.9.1; no probe)
- A `ScopedTheme` pins a fixed theme; never use it to follow the current one. `fact` (react-native-unistyles 3.9.1; no probe)
- `role` on `Text` is the typography role and shadows RN's ARIA `role`: the accessibility role is `accessibilityRole`. `fact` (react-native 0.88.2; no probe)
- `size`, `weight` and `lineHeight` on `Text` are kit-only escape hatches; a stylesheet sets type properties itself only for a responsive map, a badge or a Skia call. `choice`
- A brand-coloured foreground reads `primaryText`, never `primary`; a tint reads `primaryLight`, never `primary + 'NN'`. `choice`
- A caller never overrides a shared `commonStyles` fill under that fill's `on*` foreground, and an `on*` foreground sits only on the fill it is named for, never on a ground a sibling style file paints from a palette ramp; a variant-branched component renders an `On<Fill>ActivityIndicator` for each fill. `choice`
- The shadow ramp is per theme: `src/theme/foundations/shadows.ts` is the only place a `boxShadow` geometry is written, except a shadow whose colour is the point. `choice`

## Motion (`docs/reanimated.md`)

- The motion scale stops at 300 ms; a loop's longer period stays a literal. `choice`
- Never branch an animation on reduce motion: Reanimated applies it; `useMotionEnabled()` is the one read, for what a zero duration can't stop. `fact` (react-native-reanimated 4.8.1; no probe)
- State moving one node is a Reanimated CSS transition and a self-running loop a CSS animation, both gated by `useMotionEnabled()` (CSS ignores reduce motion); shared values are for gestures, scroll, live values and orchestrated motion. `choice`
- A view that shows or hides in the flow is `Reveal`, its spacing inside it and never in its parent's `gap`; a row that leaves a list goes through `useRowPresence` over `useRowReflow`. An in-flow `exiting` leaves layout at once and is drawn over what moves into its place (`docs/reanimated.md`). `choice`
- `LayoutAnimation.configureNext` animates nothing on Android: React Native attaches its driver only under `enableLayoutAnimationsOnAndroid`, default `false`. `fact` (react-native 0.88.2; no probe, device)

## Gestures (§ Pressable & gestures)

- The default `Pressable` comes from `#components/atoms/themedComponents`; inside a `Swipeable`, a `GestureDetector` chain or `RectButton`-style coordination, use RNGH's; RNGH's `ScrollView` only with RNGH gestures inside it, or for a horizontal scroller in a sheet. `choice`
- A horizontal scroller inside a gorhom sheet is RNGH's `ScrollView` (`ChipScrollRow`): RN's does not scroll there. `fact` (@gorhom/bottom-sheet 5.2.14, react-native-gesture-handler 3.5.1; no probe, device)
- An RN `Pressable` inside a gorhom sheet on Android may drop its first tap: reproduce the drop before switching to RNGH's `Pressable`, with the themed row on an inner `View`. `fact` (@gorhom/bottom-sheet 5.2.14; no probe, not reproduced 2026-12-01)
- `SwipeAwareScrollComponent`'s `nestedScrollEnabled={false}` stays until a real-finger A/B measures it. `choice` (probe `scrollViewNestedScroll.library.test.tsx`)
- Never pass `minDistance` beside `activeOffsetX`, and keep `dragOffsetFromRight` non-positive: `validatePanConfig` throws in `__DEV__`. `fact` (react-native-gesture-handler 3.5.1; no probe)

## Sheets and dialogs (§ Bottom sheets)

- Drive a sheet with `visible` + `onDismiss`; never inline `BottomSheet`, which conflicts with the global backdrop. `choice`
- A sheet's shell is `Sheet` (`view | form | list`), its bar in gorhom's handle slot. `choice`
- A sheet's bar is `SheetHeader`, passed as `header` or through `SheetHeaderSlot`, never inside a scroller or among a `Sheet`'s children. `choice`
- A list sheet puts `pageGutter` on its header and its list's content container, never on a wrapper. `choice`
- `Sheet` hands gorhom's scroll views their content style as one entry: `StyleSheet.compose` drops the inset. `fact` (@gorhom/bottom-sheet 5.2.14; probe `gorhomContentContainerStyle.library.test.ts`)
- A sheet opens fresh: its state lives in a content component keyed by `useOpening(visible)` (a payload rides `useOpening(visible, payload)`), so no `prevVisible` reset; what a sheet deliberately keeps lives in its parent. `choice`
- What a sheet shows changing while open is read in its content component, a screen's context passed in as a prop: gorhom's portal re-commits the whole sheet when its owner hands it new children, and content sees only the providers above `BottomSheetModalProvider`. `fact` (@gorhom/portal 1.0.14; probe `gorhomPortal.library.test.tsx`)
- One open sheet per screen, from `useActiveSheet`; a flow-owned sheet keeps the flow's state. `choice`
- Typed input is never dropped without asking: a form in a sheet reports `useSheetUnsavedInput(formState.isDirty)`. `choice`
- A text input is only ever `ThemedTextInput`, which resolves to gorhom's `BottomSheetTextInput` inside a sheet (`useInBottomSheet`); gorhom's throws outside one. `fact` (@gorhom/bottom-sheet 5.2.14; no probe)
- A form sheet names no stops: without `snapPoints` it sizes to its content and gorhom's `interactive` lift raises it above the keyboard; its scroll view is plain, never keyboard-aware; a sheet set to `extend` has one stop. `fact` (@gorhom/bottom-sheet 5.2.14; no probe)
- Never hardcode `bottomOffset` or pass it `undefined` (it defaults to `theme.spacing.md`): it is the gap kept between the keyboard and the caret, the input's bottom edge until a selection arrives. `fact` (react-native-keyboard-controller 1.22.5; no probe)
- A `Dialog` stays mounted and is driven by `visible`, so on iOS its content stays live through the fade-out and `onDismiss` fires; content goes in `DialogBody`, actions in `DialogFooter`. `fact` (react-native 0.88.2 `Modal`; no probe)
- A dialog's content mounts on open, so a form inside starts fresh with no `reset`. `fact` (react-native 0.88.2 `Modal`; no probe)
- A dialog button whose action presents native UI sets `afterClose`: iOS would present it from the dialog's modal, which stops responding. `fact` (iOS; no probe)

## Lists (§ Lists (FlashList v2); `docs/flashlist-layout-index-race.md`)

- Never feed FlashList `data` from `useDeferredValue` or inside `startTransition`: production fatal `not enough layouts`. `fact` (@shopify/flash-list 2.3.3, whose `getLayout` still throws past its last layout; no probe, not reproduced on an emulator 2026-12-13)
- A skeleton over a mounting FlashList releases on `hasContentLayout`, never on loading flags or `onLoad`; its cover exists from the list's first commit, and a settled empty list releases on `rowCount: 0`. `choice`

## Forms (§ Forms & validation; § Autocomplete & dropdowns; § Dynamic forms)

- Validation is a yup schema in a `*FormConfig.ts` beside the form, via `yupResolver`, `Controller` and `handleSubmit(onValid, reportValidationErrors)`; messages resolve lazily (`key => () => t(key)`). `choice`
- The submit hook takes the values it saves, never holds the fields, and does not validate. `choice`
- A field the user can fix is reported on the field, a server refusal of one row on that row's field, and a message that belongs to no field is a `root.*` error; alerts are for submission failures. `choice`
- A cross-field rule needs an explicit `trigger()`, or `rules={{ deps }}` where a `Controller` owns the write; a field a rule reads lives in the form; a paged form maps field → page (`FIELD_PAGE`) and navigates before reporting. `fact` (react-hook-form 7.86.0; no probe)
- Save is disabled only while saving, never for invalid input. `choice`
- A cap a field is held to goes in the resolver's `context`, never a schema built per render; `trigger` after the cap moves. `choice`
- A form over data it reads seeds `defaultValues` and `values` from the cached copy, with `keepDirtyValues`. `choice`
- A pick written with `setValue` counts as dirty only with `shouldDirty: true`; a prefill never does. `fact` (react-hook-form 7.86.0; no probe)
- Wrap vertically stacked form content in `DropdownStack`; never hand-roll zIndex chains (the failure is device-only). `choice`
- Autocomplete hooks use `useAutocompleteSearch`: `localFirst: true` only for a complete reference set; offline a network picker answers from `fallbackItems` by itself; `InlineAutocomplete` caps at 6, else a modal picker; a stacked picker sets `stackBehavior="push"`. `choice`
- `DynamicFormFields` renders a `component` name through the registry `FieldRendererProvider` supplies; callbacks travel in `props`; an entry rendering its own message sets `ownsErrorDisplay`. `choice`
- Where the client lets the user give more than the API accepts, cap the input at its control; where a platform control can't be capped, say so and never send a part silently. `choice`
- Setting a password uses `newPasswordRule`; signing in uses `passwordRule`, each mirroring the server (`auth.test.ts`). `choice`

## Quantities and money (§ Quantities; § Money)

- An editable quantity is seeded by `formatQuantityForInput`: a cooking fraction only where it equals the value to three places and the quantity keypad types one, else the number rounded to three, in the device's decimal separator (`notation: 'decimal'` for a `decimal-pad` field); `quantityInput` is re-formatted, never shown verbatim. `choice`
- A deduction that reads as the whole stock is the whole stock (`snapDeductionToCap`). `choice`
- Render code formats money through `useMoney` or `useFormatCurrency`. `choice`

## API facts the UI shows (`@muzhaqi16/api-schema` 5.0.0-b7d020b)

- A shopping list is linked to a home only at creation (`UpdateShoppingListInput` takes no `homeId`); a home-linked list takes no collaborators. `fact` (no probe)
- An owner deletes a list and never leaves it: there is no transfer mutation. `fact` (no probe)
- A usage row is a correction when `adjustmentKind` is set, never by its `purpose` (a found-stock correction is `RESTOCK`). `fact` (no probe)
