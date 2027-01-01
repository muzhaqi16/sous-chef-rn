---
paths:
  - 'src/components/**'
  - 'src/features/*/components/**'
  - 'src/features/*/screens/**'
  - 'src/features/*/ui/**'
  - 'src/features/*/utils/*FormConfig.ts'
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

- Each concern is solved once, and the lint finding names the mechanism when you reach past it: a growing list `FlashList`, an image `CachedImage`, a modal `useStandardBottomSheet`/`alertService`, a bar's menu an action's `menu`, a date or quantity the `src/utils` formatters, money `useMoney`, device storage a Zustand slice, loading `Loading`, a pull or a retry `usePullToRefresh`, a toast `toastService`, navigation `useAppNavigation`, text `<Text role>` + `tone`, inputs `ThemedTextInput`, icons `<Icon tone>`, colour and spacing `theme.*`, elevation `theme.shadows`, text on a fill its `on*` token, local search `useLocalSearch`.
- A sheet is `Sheet`; a centred dialog is `Dialog`; a full-screen form is `FormScreen`.
- A control that switches what a screen shows is `ModeTabs`, with the view's actions in `trailing`; a choice inside a form is a `SegmentedControl`.
- Radius and z-index are `theme.*` tokens; a duration or spring is in `foundations/motion.ts` and a curve in `theme/motion.ts`, read as `theme.motion` in a stylesheet and `motion` elsewhere.
- Ask of each piece of a screen: would a second screen doing the same job have to give the same answer? If so it is the core's: a decision in the feature's `domain/`, its words in `utils/`, a read or a save of several steps in `hooks/` (`docs/architecture.md` § Feature modules). The screen keeps what it draws, icons, gestures, which sheet is open and where it goes next.
- A form is react-hook-form + a yup schema in its feature's `utils/`.
- A kit component sits in the tier for what it renders (atoms, molecules, organisms, templates: `src/components/atoms/README.md`).
- Reusing a kit component keeps its ownership rules (the page-gutter author, for one): pass config to the owner, never wrap it.
- An icon `Ionicons` lacks is an app glyph (SVG in `glyphs/`, listed in `NOTICE.md`); no second icon font.

## Screens and headers (§ Screen scaffold and sheet shell; § Navigation)

- `Screen` never applies the top inset: the navigator does; a bare `<SafeAreaView>` (no `edges`) insets all four sides. (react-native-safe-area-context 5.9.1)
- The template owns a page's width (`commonStyles.pageColumn`, or `usePageColumn()` for an overlay's margins), so no screen or sheet caps its own, except what a `list` screen fixes beside its list, which takes `pageColumn` itself: there the body spans the window, so the margins scroll. `Screen`'s `width="window"` lifts the cap, for content that fills a tablet. Only the page, the tab bar and an overlay ask for the window's size; what sits inside uses flex, a maximum width or the width it is laid out at ([Support different display sizes](https://developer.android.com/develop/ui/compose/layouts/adaptive/support-different-display-sizes)).
- A screen scrolls as one page: never a `ScrollView` inside a `Screen`; use `scroll="scroll"` or `"form"` and hand `refresh` to the template.
- The loading branch stays inside the header wrapper.
- A screen presented as a modal takes `close`; a step inside a modal flow pushes as a card, since a `Sheet` opened from a screen presented over another shows behind it on iOS. A pushed screen shows back; one presented from the bottom shows close in the same slot.
- A state shown in place of a screen's content takes every back with `usePreventRemove`.
- The bar keeps the platform's title; no custom title view.
- Past three actions the rest go behind "more"; callers lead with the most used.
- A tab header is its title and at most two actions for that tab; app-wide controls live on Today.
- A title that names a switchable thing switches it (`header.switchable`); no separate action opens the same picker.
- One way in per action: a menu or sheet never repeats an action a visible control offers.
- A control in a header's action row carries the header action box: `theme.sizes.touchTarget.min`, 48 dp on Android and 44 pt on iOS (`gutterTargetGeometry`).
- A button in a bar is `BarPressable`, which `BarActions` draws: iOS takes a tap in the platform's bar that no native control answers for one on the status bar, and scrolls the page to its top. Its style holds no colour, as Unistyles doesn't restyle RNGH's button; one with a fill is `AppPressable`. (iOS 27; seen on a simulator)
- `scroll` and `none` pad by the bottom inset plus `pageBottom`; a `list` child reads `useScreenListInset()`.
- Every scrolling page keeps a focused field above the keyboard; an action that must stay reachable while typing goes in `footer`.
- `leadIn={false}` only where the first child brings its own lead-in.
- A tab root's chrome sits above its list, never inside `ListHeaderComponent` and never as an overlay; Plan's calendar scrolls with the meals in a window under 480 dp tall (`useShortWindow`).
- A tab gives its `+` its add actions with `useTabBarAddMenu(actions)`.
- Disabled, never hidden: an action that cannot run carries a `disabledReason`.
- An action says what it did when the screen can't show it (a list completed, archived or deleted leaves the screen): a toast, with Undo where the write can be undone ([Snackbar actions](https://developer.android.com/training/snackbar/action)). A toast goes away, so what was archived can also be viewed and restored from a place of its own.
- A press and hold is a shortcut: what it starts has a visible control too.
- A screen shows each count once.
- A miss offline is never an answer: data the device does not hold is `useDataState`'s `offline`, never "none", "not found" or empty days; a search with no held match says so through `useNoMatchCopy`.
- A tip shown unasked waits for a clear screen; a guide the user started passes `startedByUser`.
- A recipe is cooked only by completing its planned meal, on Plan or Today, through `usePlannedMealCook` and `PlannedMealCook`; the recipe screen shows its cooking history and offers no cook (`docs/meal-planning.md` § Completing a meal).

## Spacing (§ Spacing)

- No component root carries an outer margin; the parent's `gap` spaces blocks (`pageTop` under the header, `sectionGap` between sections, `stackGap` within a form, sheet or section); a negative touch-target pull and `layout.rowGap` are the exceptions.
- Rows outside a list sit in a `RowGroup`; controls fixed above a list are `ListWithControls`.
- Space is measured to what is drawn: a target is pulled by its slack (`pulled`, `start`/`end` beside another target).
- A zero-size child still takes a flex `gap`: render `null`, not an empty view. (react-native 0.88.2)
- A row thumbnail carries no margin; a skeleton row uses the row primitives, its container adds no gap and owns the gutter only as a standalone sibling list.

## Rows (§ The list row; § Row actions)

- A list row is a `RowCard` + `rowSurface` + `rowContent`: the `theme.layout.row*` steps, `rowType` for its text, its photo or nothing (no placeholder or stand-in icon).
- A row's status is its `StatusLine` alone, with no border, tint or badge repeating it.
- The whole row opens its detail; no row shows a chevron.
- A control in a row sits beside the row's press (`RowFrame`), never inside it; `rightElement` holds nothing that presses.
- What a person does to a thing they keep (edit, delete, remove) is under its row's right pull (a swipe left), Edit before Delete, on every list alike, with no button on the card; the left pull holds what the thing is used for (use, pin, move to an aisle). A control shown on a row is its main act alone (a tick, a star, an add, a switch). A row of a form being filled in, and a prompt that comes and goes, keep a visible close.
- A page of such rows is a `SwipeRowList` below its `ListWithControls`, and each row an `ItemCard`; a screen builds neither its own list nor its own card.
- A row's secondary actions with no control of their own go to the surface as `accessibilityActions`.
- A swipeable row takes `leftActions`/`rightActions` of `SwipeAction` descriptors (`key` is also the accessibility action name), built by `SwipeableItem/commonActions.ts`; a swipe row is handed its press (`SwipeRowPress`), and `GestureRowContext` makes `IconButton` press through RNGH.
- A FlashList row a tap removes leaves through `useRowPresence` over `useRowReflow`: the write runs at the tap, never after the slide; the cell is a `PresenceRow` under `RowPresenceContext` and reads its row through the entity's preserved read (`usePreservedPantryItem`), and the list takes the hook's `rows` and `onScrollBeginDrag`.

## Search, chips, badges (§ Search, sort and modes)

- A search field holds only the query and its clear control, and every screen draws `SearchBar`; at most one control sits beside it (`accessory`), and it sorts or filters the list.
- Search runs on the keyboard's Search key; no submit button.
- A chip is `Chip`, a row of them `ChipScrollRow`; a count sits in a badge; no per-item colour or drawing.
- A selectable chip is the kit `Chip`, never a `Button` whose variant flips on its own press.
- A food the household avoids is one mark beside its size: `HouseholdAlertBadge` on a row or tile, which is itself the press, and `HouseholdAlerts` in its sheet or on its page. What it concerns and whom is said only in the pop-up, `HouseholdAlertsSheet`. Nothing opens by itself or calls a food safe.
- A count badge is the only sign a control is active; a filtered list hides what describes the whole pantry (the stock-check banner).
- Store mode is its own screen; the main shopping list carries no aisle UI.

## Unistyles, type and colour (§ Unistyles; § Typography roles; § Elevation & on-fill colour)

- `StyleSheet.create(theme => …)` styles RN primitives; runtime flags go through `styles.useVariants(…)`; a per-element value is a dynamic function style; merge a caller style as `style={[styles.x, callerStyle]}`; an element that can't take a `role` spreads `...theme.type.<role>`; switches use `BaseSwitch`.
- Every key a `StyleSheet.create(theme => …)` declares is read.
- `withUnistyles(Component)` themes a third-party component's props; a wrapper 2+ files use lives in `src/components/atoms/themedComponents.tsx`, a single-use one beside its user.
- Never wrap a `Pressable`, RN's or RNGH's, with `withUnistyles`: it replaces a function `style` with `{}`. (react-native-unistyles 3.9.2)
- `useUnistyles()` only for runtime metadata (`rt.*`): a `theme.*` read re-renders on every theme change; the exceptions are listed in § Unistyles. (react-native-unistyles 3.9.2)
- A native view coloured through React, such as a navigation header, reads `useCurrentTheme`, never `useUnistyles()`, which reports a theme change after the page has changed. (react-native-unistyles 3.9.2)
- A kit component that renders RN's `Text` or `View` gives it its stylesheet style directly, never through `withUnistyles`. (react-native-unistyles 3.9.2)
- A `ScopedTheme` pins a fixed theme; never use it to follow the current one. (react-native-unistyles 3.9.2)
- `role` on `Text` is the typography role and shadows RN's ARIA `role`: the accessibility role is `accessibilityRole`. (react-native 0.88.2)
- `size`, `weight` and `lineHeight` on `Text` are kit-only escape hatches; a stylesheet sets type properties itself only for a responsive map, a badge or a Skia call.
- A brand-coloured foreground reads `primaryText`, never `primary`; a tint reads `primaryLight`, never `primary + 'NN'`.
- A caller never overrides a shared `commonStyles` fill under that fill's `on*` foreground, and an `on*` foreground sits only on the fill it is named for, never on a ground a sibling style file paints from a palette ramp; a variant-branched component renders an `On<Fill>ActivityIndicator` for each fill.
- The shadow ramp is per theme: `src/theme/foundations/shadows.ts` is the only place a `boxShadow` geometry is written, except a shadow whose colour is the point.

## Motion (`docs/reanimated.md`)

- The motion scale stops at 300 ms; a loop's longer period stays a literal.
- Never branch an animation on reduce motion: Reanimated applies it; `useMotionEnabled()` is the one read, for what a zero duration can't stop. (react-native-reanimated 4.9.0)
- State moving one node is a Reanimated CSS transition and a self-running loop a CSS animation, both gated by `useMotionEnabled()` (CSS ignores reduce motion); shared values are for gestures, scroll, live values and orchestrated motion.
- A view that shows or hides in the flow is `Reveal`, its spacing inside it and never in its parent's `gap`; a row that leaves a list goes through `useRowPresence` over `useRowReflow`. An in-flow `exiting` leaves layout at once and is drawn over what moves into its place (`docs/reanimated.md`).
- `LayoutAnimation.configureNext` animates nothing on Android: React Native attaches its driver only under `enableLayoutAnimationsOnAndroid`, default `false`. (react-native 0.88.2; seen on a device)

## Gestures (§ Pressable & gestures)

- The default `Pressable` comes from `#components/atoms/themedComponents`; inside a `Swipeable`, a `GestureDetector` chain or `RectButton`-style coordination, use `GesturePressable`, RNGH's with TalkBack's press; RNGH's `ScrollView` only with RNGH gestures inside it, or for a horizontal scroller in a sheet.
- A horizontal scroller inside a gorhom sheet is RNGH's `ScrollView` (`ChipScrollRow`): RN's does not scroll there. (@gorhom/bottom-sheet 5.2.14, react-native-gesture-handler 3.5.1; seen on a device)
- A sheet's own drag is up or down only (`SHEET_DRAG` in `useStandardBottomSheet`): gorhom's starts on a move in any direction, and on Android it takes a sideways drag from the slider under the finger. (@gorhom/bottom-sheet 5.2.14; read in its code)
- An RN `Pressable` inside a gorhom sheet on Android may drop its first tap: reproduce the drop before switching to `GesturePressable`, with the themed row on an inner `View`. (@gorhom/bottom-sheet 5.2.14; not reproduced 2026-12-01)
- `SwipeAwareScrollComponent`'s `nestedScrollEnabled={false}` stays until a real-finger A/B measures it. (probe `scrollViewNestedScroll.library.test.tsx`)
- Never pass `minDistance` beside `activeOffsetX`, and keep `dragOffsetFromRight` non-positive: `validatePanConfig` throws in `__DEV__`. (react-native-gesture-handler 3.5.1)

## Sheets and dialogs (§ Bottom sheets)

- Drive a sheet with `visible` + `onDismiss`; never inline `BottomSheet`, which conflicts with the global backdrop.
- A sheet's shell is `Sheet` (`view | form | list`), its bar in gorhom's handle slot.
- A sheet's bar is `SheetHeader`, passed as `header` or through `SheetHeaderSlot`, never inside a scroller or among a `Sheet`'s children.
- A list sheet puts `pageGutter` on its header and its list's content container, never on a wrapper.
- `Sheet` hands gorhom's scroll views their content style as one entry: `StyleSheet.compose` drops the inset. (@gorhom/bottom-sheet 5.2.14; probe `gorhomContentContainerStyle.library.test.ts`)
- A sheet opens fresh: its state lives in a content component keyed by `useOpening(visible)` (a payload rides `useOpening(visible, payload)`), so no `prevVisible` reset; what a sheet deliberately keeps lives in its parent.
- What a sheet shows changing while open is read in its content component, a screen's context passed in as a prop: gorhom's portal re-commits the whole sheet when its owner hands it new children, and content sees only the providers above `BottomSheetModalProvider`. (@gorhom/portal 1.0.14; probe `gorhomPortal.library.test.tsx`)
- One open sheet per screen, from `useActiveSheet`; a flow-owned sheet keeps the flow's state.
- Typed input is never dropped without asking: a form in a sheet reports `useSheetUnsavedInput(formState.isDirty)`; a full-screen form takes `unsavedChanges` from `useFormScreenExit`, and a landed save leaves through its `leave`, never a `goBack`.
- A text input is only ever `ThemedTextInput`, which resolves to `SheetTextInput` inside a sheet (`useInBottomSheet`), the input gorhom's keyboard handling waits for; on iOS it also gives gorhom the keyboard's height over the window, which an iPad's window makes smaller (`useSheetKeyboard`). (@gorhom/bottom-sheet 5.2.14)
- A form sheet names no stops: without `snapPoints` it sizes to its content and gorhom's `interactive` lift raises it above the keyboard; its scroll view is plain, never keyboard-aware; a sheet set to `extend` has one stop. (@gorhom/bottom-sheet 5.2.14)
- Never hardcode `bottomOffset` or pass it `undefined` (it defaults to `focusedFieldClearance`, room for the field's error line, or the usual gap alone in a window under 480 dp tall): it is the gap kept between the keyboard and the caret, the input's bottom edge until a selection arrives. (react-native-keyboard-controller 1.25.1)
- A full-window modal is `AppModal`: on an iPhone React Native's `Modal` is upright only unless told otherwise, and turns a sideways app upright as it opens. (react-native 0.88.2; seen on a simulator)
- A `Dialog` stays mounted and is driven by `visible`, so on iOS its content stays live through the fade-out and `onDismiss` fires; content goes in `DialogBody`, actions in `DialogFooter`. (react-native 0.88.2 `Modal`)
- A dialog's content mounts on open, so a form inside starts fresh with no `reset`. (react-native 0.88.2 `Modal`)
- A dialog button whose action presents native UI sets `afterClose`: iOS would present it from the dialog's modal, which stops responding. (iOS)

## Lists (§ Lists (FlashList v2); `docs/flashlist-layout-index-race.md`)

- Never feed FlashList `data` from `useDeferredValue` or inside `startTransition`: production fatal `not enough layouts`. (@shopify/flash-list 2.3.3, whose `getLayout` still throws past its last layout; not reproduced on an emulator 2026-12-13)
- A skeleton over a mounting FlashList releases on `hasContentLayout`, never on loading flags or `onLoad`; its cover exists from the list's first commit, and a settled empty list releases on `rowCount: 0`.

## Forms (§ Forms & validation; § Autocomplete & dropdowns; § Dynamic forms)

- Validation is a yup schema in a `*FormConfig.ts` in the feature's `utils/`, with the form's values, its defaults and what it saves, via `yupResolver`, `Controller` and `handleSubmit(onValid, reportValidationErrors)`; messages resolve lazily (`key => () => t(key)`).
- The submit hook takes the values it saves, never holds the fields, and does not validate.
- A field the user can fix is reported on the field, a server refusal of one row on that row's field, and a message that belongs to no field is a `root.*` error; alerts are for submission failures.
- Every form shows its messages at the same moment: none before Save, then each field is checked again as it changes. State no `mode`; a value written by hand passes `shouldValidate: isSubmitted`; a refusal shown as the form opens goes through `useRefusedField`. (react-hook-form 7.86.0)
- A cross-field rule needs an explicit `trigger()`, run only once `isSubmitted`, or `rules={{ deps }}` where a `Controller` owns the write; a field a rule reads lives in the form; a paged form maps field → page (`FIELD_PAGE`) and navigates before reporting. (react-hook-form 7.86.0)
- A field that is typed in takes its box from one place: `BoxedTextInput`, or `useFieldBox` on the view it shares with a button, a symbol or chips. It is grey, orange while typed in, and red for as long as its error shows, so no field draws an edge or a fill of its own; a control that is only tapped (`FormSelect`, `DatePickerField`) never turns orange.
- A typed number is never rounded, cut or dropped: the schema refuses on the field what the API would not take (`wholeNumberRule`, `optionalAmountRule`, `optionalMoneyRule`), and the submit reads it with that rule's parser. In an optional field a placeholder number is what a blank saves; where a blank saves none, there is none.
- Save is disabled only while saving, never for invalid input.
- A cap a field is held to goes in the resolver's `context`, never a schema built per render; `trigger` after the cap moves.
- A form over data it reads seeds `defaultValues` and `values` from the cached copy, with `keepDirtyValues`.
- A pick written with `setValue` counts as dirty only with `shouldDirty: true`; a prefill never does. (react-hook-form 7.86.0)
- Wrap vertically stacked form content in `DropdownStack`; never hand-roll zIndex chains (the failure is device-only).
- Autocomplete hooks use `useAutocompleteSearch`: `localFirst: true` only for a complete reference set; offline a network picker answers from `fallbackItems` by itself; `InlineAutocomplete` caps at 6, else a modal picker; a stacked picker sets `stackBehavior="push"`.
- `DynamicFormFields` renders a `component` name through the registry `FieldRendererProvider` supplies; callbacks travel in `props`; an entry rendering its own message sets `ownsErrorDisplay`.
- Where the client lets the user give more than the API accepts, cap the input at its control; where a platform control can't be capped, say so and never send a part silently.
- Never set `letterSpacing` on a text input: iOS keeps it on the native field it reuses, so the next screen's field comes out spaced. (react-native 0.88.2; seen on a simulator)
- Setting a password uses `newPasswordRule`; signing in uses `passwordRule`, each mirroring the server (`auth.test.ts`).

## Quantities and money (§ Quantities; § Money)

- Stock changes through four jobs, named alike wherever one is offered: Bought more, Use, Throw out (`jobs.*`) and Fix the count (`stockCount.title`). An item's page holds them under its amount (`PantryItemJobs`), and the list's swipe is their shortcut. Copy never says batch, restock, adjust or inventory.
- An amount of food is asked for with `AmountInput` alone: a number with − and +, its slider, and one line on what it comes to; never a second number field, quick-pick chips or a format hint. It draws the slider from the `unit` it is given, never from a condition in the host. Where a row counts whole packages it is `numberAlone`: the − and + around the number, with its label spoken; the row's sheet holds the whole input.
- An editable quantity is seeded by `formatQuantityForInput`: a cooking fraction only where it equals the value to three places, else the number rounded to three, in the device's decimal separator (`notation: 'decimal'` for a `decimal-pad` field); `quantityInput` is re-formatted, never shown verbatim.
- A deduction that reads as the whole stock is the whole stock (`snapDeductionToCap`).
- Render code formats money through `useMoney` or `useFormatCurrency`.

## API facts the UI shows (the installed `@muzhaqi16/api-schema`)

- A shopping list is linked to a home only at creation (`UpdateShoppingListInput` takes no `homeId`); a home-linked list takes no collaborators.
- An owner deletes a list and never leaves it: there is no transfer mutation.
- A usage row is a correction when `adjustmentKind` is set, never by its `purpose` (a found-stock correction is `RESTOCK`).
