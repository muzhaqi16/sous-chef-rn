# UI layer — mechanisms

The mechanism, the evidence and the traps behind `.claude/rules/ui.md`, which
states each review rule; lint states the rest in its finding. A label in bold
names the rule it explains and links its section. Where a library's behaviour
is reachable in Node, a `*.library.test.ts` probe pins it and is named; what
only a device shows is stated where it applies.

## One mechanism per concern

A concern the app solves once (`ui.md` § One mechanism per concern) is solved
once because an alternative loses what the canonical path already handles: a
theme that follows the colour scheme, a locale that follows the language, a
scroll container that arbitrates gestures, a key the session reset can find.
Lint names the mechanism where you reach past it. Four concerns have no gate,
because no check can tell them apart:

- **A list row** is composed from views, so nothing tells it from any other row
  of views.
- **A shared actions bag** (`createActionsContext`) is a context holding
  callbacks, indistinguishable by shape from any other context.
- **Where a value lives** is a choice not visible at any one call site.
- **A duration, spring or curve** is convention at or below the 300 ms scale
  ceiling; above it the number is a loop's own period.

## Screen scaffold and sheet shell

- **`Screen`** (`src/components/templates/Screen.tsx`) takes `header`
  (`standard | tab | none`, plus title, actions, back and close), `scroll`
  (`none | scroll | list`), `gutter`, `width`, `refresh`, `state`, `footer`, and — in
  `scroll` mode — `onScroll` (an animated scroll handler) and `scrollTestID`.
  **The top inset is the navigator's** (`ui.md` § Screens and headers):
  `__tests__/navigation/screenTopInset.test.tsx` renders the composition to
  prove it lands once. A bare `<SafeAreaView>` with no `edges` insets all four
  sides, and is the usual way a second inset happens.
- **The template owns a page's width** (`ui.md` § Screens and headers).
  `commonStyles.pageColumn` centres at most `theme.sizes.pageMaxWidth` (640)
  on what `Screen` lays out (its content, tab header and footer) and on
  `CollapsingHeroDetail`'s photo and card; the background and the platform's
  bar stay full width. `width="window"` lifts the column for content that fills
  a tablet, which only the Plan tab has. In `list` the body spans the window
  too, so a drag on the empty margin scrolls: the column is the list's content,
  set by the scroll host (`SwipeAwareScrollComponent`), `ListWithControls`,
  `PageCentre` and the loading covers, and anything else fixed beside the list
  takes `pageColumn` itself. The barcode scanner has no template and puts the
  same style on its tray and instruction card. An overlay is placed by its margins,
  so it reads the numbers from `usePageColumn()`: `useStandardBottomSheet`'s
  `BottomSheetModal`, since gorhom pins a sheet to both sides, and `Toast`.
  What dims the whole window sits beside `Screen`, never in it.
- **The platform's bar** (`ui.md` § Screens and headers). Every native stack
  spreads `stackScreenOptions` (`src/navigation/stackScreenOptions.ts`), which
  keeps the bar hidden and gives it the theme's colours. A scaffold that draws
  a `standard` header turns it on for its route through `ScreenHeader` and
  `NativeHeader` (`setHeaderOptions`), so a route shows the bar exactly when
  its screen has a header; a camera, a nested stack or a step with no header
  shows none, and no route sets `headerShown`. The bar is UINavigationBar with
  the system's back on iOS, the top app bar on Android: the title, a
  `switchable` one as the title view; the actions, offline pill and "more" as
  `headerRight`; a close in place of back; and the back the platform leaves
  out when nothing is beneath in the same stack, as on a nested stack's first
  screen. A screen presented as a modal starts a bar of its own with no back
  in it, which is why it takes `close`, and a step inside a modal flow pushes
  as a card (`ReceiptReview`, `ImageCrop`): on iOS a route that is itself a
  modal mounts its screen again as the bar turns on, and the bar stays hidden.
  `TopInsetLayout` leaves the top inset to it.
  The system's back pops without asking the screen's `back`, which is why a
  state shown in place of a screen's content takes every back with
  `usePreventRemove` (`LoginScreen`'s code entry), as an unsaved form does
  (`FormScreen`). `CollapsingHeroDetail` lays the bar over its photo
  (`background`), clear until the content card reaches it, and hands it the
  title only once the large title has scrolled under it; there iOS 26 sets the
  buttons on glass, and earlier iOS and Android give them the kit's chip
  (`commonStyles.photoChip`). A custom title view would neither truncate
  beside the bar's buttons nor stay out of VoiceOver, which is why the bar
  keeps the platform's title. Outside a navigator, as in a test, `ScreenHeader`
  draws the kit's `Header`.
- **One geometry.** A kit bar's first and last glyphs sit on the page gutter:
  `commonStyles.barInset` pads by `pageGutter − (touchTarget.md − icon.md) / 2`,
  so a 24pt icon centred in its 44pt target starts where content does
  (`Header`, `__tests__/ui/headerGeometry.test.tsx`). Standard titles are
  always centred.
- **Bar actions.** A `BarAction` is an icon (or a photo, `photoUri`, for
  Profile) or a text label, rendered by `BarActions`
  (`src/components/molecules/BarActions.tsx`). In `Header` each is a whole 44pt
  target and a label is padded by the slack an icon has, so Save lands on the
  gutter just as a glyph does. The tab header, `Sheet` and `ActionTray` sit on
  a content gutter, so there each target is a whole box at the platform floor
  and the group is pulled out by the glyph's slack in it, worked out from the
  theme, so the glyph takes the edge at every density (`gutterTargetGeometry`).
  `hitSlop` cannot do it: a touch never reaches past the parent's bounds. The
  same test pins all of it, density included.
- **Three trailing slots** (`ui.md` § Screens and headers). Past three
  actions, `Header` and `NativeHeader` keep the first two and put the rest
  behind "more" (`src/components/organisms/HeaderActionMenu.tsx`), so the
  offline pill and a crowded bar never squeeze the title. A text action, one a
  spotlight measures and one with its own `menu` always stay.
- **A bar's menu** (`ui.md` § One mechanism per concern). An action with a
  `menu` opens `ActionMenu` (`@react-native-menu/menu`: UIMenu on iOS, a popup
  menu on Android) in place of running `onPress`; "more" is one. The menu takes
  the tap, so its trigger is a plain view. On iOS each choice shows an SF
  Symbol when every choice in the menu has one, and the menu follows the app's
  theme.
- **The tab header** (`ui.md` § Screens and headers). Nothing above or below
  the title restates it, and `TabScreenHeader` refuses a third action in
  development (`TabScreenHeader.test.tsx`), so a further action moves into one
  of the two, such as a ⋮ menu. The standard header keeps its overflow in
  "more". Today's header holds the household switch, notifications and
  Profile, and Today's `+` starts any tab's add.
- **A switchable title** (`ui.md` § Screens and headers). `header.switchable`
  (`TitleSwitch`: `onPress`, `open`, `accessibilityHint`, `testID`, and
  `onMeasure` for a spotlight) draws the chevron (`ExpandChevron`) and makes
  the title open the picker, on either variant: the household on Today, a
  pantry on Pantry, a meal plan, a shopping list, the receipt's store.
- **Trailing space** (`ui.md` § Screens and headers). `scroll | none` pad by
  the bottom inset plus `layout.pageBottom`; a `footer` takes the inset
  instead. A `list` child reads the same value from `useScreenListInset()`.
- **A focused field stays above the keyboard** (`ui.md` § Screens and
  headers). `scroll`, the default, is `ThemedKeyboardAwareScrollView`, so a
  page that gains an input needs no mode of its own. Measured on an SM-S908U1
  (`localRelease`, A/B/A, 20 opens and ~1,380 scrolled frames a set,
  2026-11-30): Profile's `screen_interactive_duration_ms` median 26.5 / 27.5 /
  26.9 ms and janky frames 130 / 133 / 140 against a plain `ScrollView`, inside
  the control-to-control spread. Its footer sits in a `KeyboardStickyView`
  (dropping the home-indicator inset while open), and the scroll view's
  `bottomOffset` is the footer's measured height, so a focused field clears
  it. That is why an
  action that must stay reachable while typing goes in the footer
  (`OnboardingStepScaffold`).
- **An empty or failed page centres above the keyboard.** A full-size
  `EmptyState` and a centred `ErrorState` sit in `PageCentre`,
  react-native-keyboard-controller's `KeyboardAvoidingView` in its `height`
  mode: its `padding` mode, inside a scroller, grows the height it measures.
- **A tap works while the keyboard is up.** React Native spends the first tap
  in a scroller on closing the keyboard. `Screen`, `Sheet`, `Dialog`,
  `SwipeAwareScrollComponent` (a page's list), `BottomSheetScrollable` (a
  sheet's list) and `BottomSheetFormScrollView` (a sheet's form) each spread
  `KEYBOARD_TAPS` (`src/components/atoms/keyboardTaps.ts`), so no page or list
  sets it. A tap on blank space closes the keyboard: iOS does it under
  `handled`, and Android, which needs `always`, through the scroller's
  `onTouchEnd`; `PageCentre` does it for an empty page. Dragging a page closes
  the keyboard, and so does opening a sheet, whose own field focuses after.
- **Presets.** `SubScreen` is a pushed screen whose back returns to the
  previous screen; `FormScreen` a full-screen form (close + save);
  `PaginatedHistoryScreen` a `SubScreen` over one paginated list; `AuthWrapper`
  and `OnboardingStepScaffold` the auth and onboarding shells; `SheetHeader` a
  form sheet's bar (close, centred title, primary confirm). A page of card
  sections is a `SubScreen` holding `DetailSection`s.
- **`Sheet`** (`src/components/templates/Sheet.tsx`) takes
  `view | form | list`. `view`, the default, scrolls its content in one
  `BottomSheetScrollView`: a content-sized sheet takes its height from it and
  scrolls once the content passes the window, as gorhom's own dynamic-sizing
  example does. `form` is the same for inputs: it names no stops, so it sizes
  to its content and gorhom lifts it above the keyboard. In every mode the
  inputs inside resolve to the kit's `SheetTextInput` themselves. `list`
  puts its child in a plain `flex: 1` view the modal bounds, and clears the
  home indicator there unless `bottomInset="content"` says the content pads its
  own scroll. A scroll view bounds no height, which is why a sheet whose
  content scrolls itself uses `list`. `modalOptions` passes a typed pick of
  gorhom's props (`stackBehavior: 'push'` over a host sheet, an Android
  keyboard that resizes); a key left out keeps the standard value. **One
  content style** (`ui.md` § Sheets and dialogs): gorhom composes an array
  with `StyleSheet.compose`, which keeps two styles and drops the bottom inset
  (`gorhomContentContainerStyle.library.test.ts`).
  - **A list sheet's inset** (`ui.md` § Sheets and dialogs). `Sheet` gutters
    `view` and `form` content (its `contentContainerStyle` takes no horizontal
    padding, `SheetContentStyle`); a `list` host insets its header and its
    list's content container rather than a wrapper, so the whole width scrolls
    the list rather than dragging the sheet.
  - **One bar, in gorhom's handle slot** (`ui.md` § Sheets and dialogs).
    `SheetHeaderSlot` (`headerFromContent`) serves the form whose state owns
    its handlers; `title` and `actions` add a row under it. `Sheet` renders the
    bar with the grabber as gorhom's `handleComponent`, which gorhom measures
    into a content-sized sheet's height and holds above the scroll in every
    mode, so a field scrolled above the keyboard never carries it off. gorhom
    renders the slot outside the content, so the bar takes the sheet's close
    guard itself.
  - **Fresh on every opening** (`ui.md` § Sheets and dialogs). gorhom unmounts
    a dismissed sheet's content, so state held in that content starts clean
    with no reset. A payload riding the opening
    (`useOpening(visible, payload)`) keeps the sheet mounted, driven by
    `visible`, with its payload while it animates out.
  - **One open sheet per screen** (`ui.md` § Sheets and dialogs). The sheets a
    screen opens from its own actions are one union in `useActiveSheet`:
    opening one closes the others, and a sheet's late dismiss never closes the
    one that replaced it. A flow's sheet, such as those of an item's jobs
    (`usePantryJobs`), keeps the flow's state because the flow produces its data;
    gorhom stacks presentations, not payloads.
  - **Unsaved input** (`ui.md` § Sheets and dialogs). With
    `useSheetUnsavedInput(formState.isDirty)` reported, closing the sheet by
    the header's close, the backdrop, Back or a drag asks "Discard changes?",
    as `FormScreen` does. A drag is snapped back first: gorhom reports the
    close in `onAnimate` as it starts, and a gesture's close is not a forced
    one. A close the owner makes, after a save, never asks. A pick written with
    `setValue` counts only with `shouldDirty: true`.
- **`Dialog`** (`src/components/templates/Dialog.tsx`) is a centred card over a
  scrim, for a short decision or a small form. The scrim and card fade
  together; a `slide` would carry the scrim up with the card. The app runs
  edge-to-edge (`edgeToEdgeEnabled`), so the Modal draws under the status bar
  and the dialog clears the safe area itself (`rt.insets`), and
  react-native-keyboard-controller's `KeyboardAvoidingView` (which also reaches
  an Android `Modal`) keeps it above the keyboard. `DialogBody` scrolls when
  the keyboard or a large text size leaves too little room; `DialogFooter`
  keeps the actions pinned below it.
  - **The way the phone is held** (`ui.md` § Sheets and dialogs). `Dialog`, the
    alert, the photo viewer and a tour's own window open in `AppModal`
    (`src/components/atoms/AppModal.tsx`), which allows every orientation.
  - **Mounted, driven by `visible`** (`ui.md` § Sheets and dialogs). RN's
    `Modal` keeps its content on screen through the fade-out only while it
    stays in the tree: iOS renders it until the native dismiss lands, then
    fires `onDismiss`. A consumer whose caller clears the data as it closes
    holds the last value for the fade, as `InvitationAcceptanceModal` does.
    Its content mounts on open, so a form inside starts fresh.
  - `alertService` is not a `Dialog`: it stacks alerts with its own animation.
- **`FormScreen`** is a screen with a form's chrome. The name is the only thing
  it shares with a modal.
  - **Unsaved input** (`ui.md` § Sheets and dialogs). `useFormScreenExit(hasInput)`
    hands the form `unsavedChanges`, and while it holds input, leaving by the
    close, Back or a gesture asks "Discard changes?". A landed save calls
    `leave`, which goes back through the guard without asking. The guard is
    never lifted first: that changes the header of a screen being removed, and
    `react-native-screens` then crashes on Android.

## Spacing

One vertical rhythm, owned by whoever stacks the blocks and measured to what is
drawn. The tokens are `theme.layout`'s:

| Between                            | Token             | Owner                                                                 |
| ---------------------------------- | ----------------- | --------------------------------------------------------------------- |
| a header and the first content     | `pageTop` (16)    | `Screen`'s `leadIn`, `CollapsingHeroDetail`'s card                    |
| a page's sections                  | `sectionGap` (24) | `Screen` content, `CollapsingHeroDetail`                              |
| blocks in a section, form or sheet | `stackGap` (16)   | `FormScreen` body, `Sheet` content, `DialogBody`, `DynamicFormFields` |
| a heading and its content          | `spacing.sm` (8)  | `SectionHeaderRow`; a field's label and control                       |
| list rows                          | `rowGap` (8)      | the row (`RowCard`): FlashList positions cells itself                 |
| fixed controls and a list's rows   | `stackGap` (16)   | `ListWithControls`, so it does not scroll away                        |

The rules are in `ui.md` § Spacing; the mechanisms:

1. **No outer margin.** A margin on a root adds to whatever sits beside it;
   that is how a header read 25, 14, 29 and 17 between four blocks.
   It holds for every component, kit or feature (`.claude/rules/ui.md`).
2. **`RowGroup`.** The group folds the last row's `rowGap` into the stack
   around it; a `gap` around rows would double it.
3. **Measured to what is drawn.** A touch target larger than its drawing is
   pulled by its slack, so it never takes room in the layout: a `TextLink` lays
   out at its text's height, a chip strip at its chips' (`chipTargetSlack`),
   bar actions on the gutter (`gutterTargetGeometry`), and an `IconButton` at
   its glyph or fill (`pulled`): a row's control takes the row's inset and slot
   gap, a heading's action leaves the heading its own height. A side beside
   another target stays whole (`pulled="start"` or `"end"`), as overhangs
   would overlap; a run of buttons keeps its targets whole and is pulled at its
   ends (`iconTargetSlack`). Inside a text field the border clips, so a control
   there keeps its target and its slack is the glyph's inset. `hitSlop` cannot
   stand in: a touch never reaches past the parent.

- **`leadIn={false}`** (`ui.md` § Screens and headers): a tab strip, or a list
  that starts the page, whose content takes `pageTop` from
  `useScreenListInset` so its rows scroll up to the header.
- **`ListWithControls`** stacks search, filters and list-wide actions in the
  gutter. The gap to the rows is theirs, so the rows stop short of them while
  scrolling instead of passing flush under them; a list with its own content
  style drops its top padding.
- **A zero-size child still takes a gap**: a `Sheet` or `Dialog` (portal or
  absolute) takes none.

## Presenters: toasts, alerts and the screen

Core code asks; the mobile host presents. `toastService` and `alertService` are
core and have no React Native in them. A host registers what shows them:

- **Toasts:** `ToastProvider` registers itself through `_setToastDispatch` and
  pairs each outcome type with its haptic (success, error, warning; `info` is
  silent; `Toast.test.tsx`).
- **A change to stock** is told by `useStockMessage` (`tellChange`,
  `tellAdded`), never by a toast of its own: what the item holds now, what
  changed in the history's words, a date the app worked out, and Fix, which
  opens the count. A stock check tells its round in one message.
- **Alerts:** `installNativePlatform` registers the OS alert at startup, so an
  alert raised before the app renders still shows. `AlertProvider` replaces it
  with the app's dialog once it mounts. An alert that only tells is trouble,
  which is why news is a toast, and no rating request follows an alert soon. A
  failure that offers a choice says so itself (`presentFailure`). **`afterClose`**
  (`ui.md` § Sheets and dialogs): an action that presents native UI (a
  scanner, the camera, a picker) runs once the dialog's modal has gone; on iOS
  it would otherwise be presented from that modal and stop responding.
- **Haptics:** a control's press feedback (the `light()` on press-in) belongs
  to the control. An action's own haptic (the `selection` of a toggle, the
  `warning` of a delete or clear) is fired by the action, through the
  `haptics` port (`requirePlatform('haptics')`), so every entry point that runs
  the action (the checkbox, a swipe, its accessibility action, store mode, a
  tutorial step) gives the same feedback without firing any itself.
- **Navigation and focus** (`.claude/rules/react.md`): `useNavigationIntents()`
  (`toRecipeDetail`, `goBack`, …) and `useScreenFocusEffect()` come from
  `#platform/screen`. On mobile they are `useAppNavigation` and React
  Navigation's `useFocusEffect` (`src/hooks/navigation/screenHooks.ts`), called
  in the same screen, so their meaning is unchanged.

## The list row

Three shells compose one row — `BaseItemCard` (pantry), `ListItem` (shopping list,
meal plan) and `ItemCard` (the standard card, recipes included) — so the row lives
in one place and they read it (`ui.md` § Rows).

- **The card.** `RowCard` (`src/components/atoms/RowCard.tsx`) draws the fill,
  every corner rounded, the shadow (`theme.shadows.card`) and the `rowGap`
  below it. Its inner clip rounds whatever the row draws under itself (a swipe
  tray, a ripple); a clip on the card itself would cut its own shadow off. A
  grouped list puts each group's heading above its cards. The row itself is
  `rowSurface` (its fill) and `rowContent` (the slot layout inside it), in
  `src/styles/commonStyles.ts`. Their steps are the named `theme.layout.row*`
  tokens (`rowInset`, `rowInsetHorizontal`, `rowSlotGap`, `rowTextGap`), so
  density scales them.
- **Its photo or nothing.** `RowThumbnail` returns `null` without a `uri`. The
  goal is a real photo for every item, and a generic one (department, category
  or dish icon) misrepresents it, so adding a photo belongs on the item's
  detail screen.
- **The status line** (`StatusLine`) is one coloured line under the title.
- **A control beside the press.** `RowFrame`
  (`src/components/molecules/RowFrame.tsx`) lays a row out as a leading control
  (`ListItem`'s `checkboxElement`), the press surface, and the trailing
  controls (`trailingActions`); `rightElement` stays inside the press. The
  press surface is one accessible element and, in a swipe row, RNGH's button:
  either swallows a control nested in it, for a tap and for a screen reader
  alike, so the control would never fire or be reached. That is also why a
  row's other actions reach a screen reader as `accessibilityActions`.
- **A swipe row's press.** `SwipeableItem`'s child is a function of the press
  (`SwipeRowPress`), which the row passes to `ListItem` or `RowFrame` as
  `swipe`. Inside it, `GestureRowContext` makes `IconButton` press through
  RNGH, which a control inside a `Swipeable` needs.
- **Text** is `rowType` (`src/theme/foundations/type.ts`): `title` for the row's
  name and its trailing value, `subtitle` for everything supporting them,
  named through `rowType` so no screen picks its own row title size. What
  matters least, such as the place a location is inside, is the row's `note`: a
  smaller, quieter line under the subtitle, drawn by `ListItem`.
- **A thumbnail's margin** would double-space the one slot that has it:
  `rowContent`'s `gap` spaces every slot.
- **Skeleton rows** are `RowCard`s over the same primitives, so a run of them
  draws the same cards as the rows they stand in for. A `RowCard` has no
  horizontal inset by design, because the list rendering the row owns it, so
  who draws the gutter depends on where the skeleton sits:
  - Nested inside the real list's padded `contentContainerStyle` (the pantry
    flap, absolute inside `ListHeaderComponent`), it inherits the inset and adds
    none.
  - A standalone sibling list overlaid on the real one (`SkeletonList` under the
    shopping tabs) is a second list and reproduces the gutter itself, or the
    whole skeleton sits flush against the screen edge.

## Search, sort and modes

The rules are in `ui.md` § Search, chips, badges.

- **`SearchBar`** always shows the magnifier, so the fields share one shape,
  height and icon. A screen action goes elsewhere: Pantry's "Select pantry" is
  in its header.
- **The accessory** (a `SearchBarAction`) is a plain primary icon ending on the
  gutter, with an optional count `badge`. Its target is a whole box at the
  platform floor, and the bar reaches into the gutter by the glyph's slack so
  the box lies inside it (`gutterTargetGeometry`, as the gutter bars). Pantry's
  sorts (the `sort` glyph), and its label names the active sort. Recipes'
  filters by diet in name mode, and its badge counts the active filters. The
  shopping list and the add sheet have none, because scanning is in the tab's
  `+` menu.
- **`ModeTabs`** (`src/components/molecules/ModeTabs.tsx`; `ui.md` § One
  mechanism per concern): text tabs at their own width from the gutter, the
  chosen one underlined, each with its count when it has one. Shopping /
  Purchased and Recipes' By name / By ingredients use it. Controls for the view
  shown go in `trailing`, at the row's end, so they never take width from the
  tabs. A chip narrows a list and never switches modes, so Pantry's storage
  locations stay chips. `tabTestID` names each tab for tests and flows, and
  `onTabLayout` reports a tab's rect for a tutorial step.
- **Chips.** Every filter strip uses `Chip` and `ChipScrollRow`: Pantry's
  locations, the notification categories, the store-mode aisles and Saved
  Recipes' folder and tag filters. A chip's `count` sits in a surface badge,
  so a label such as "Freezer 2" never runs into its number. A location's
  colour fails contrast under white text on half its swatches, and the storage
  drawings are faint at chip size, so both stay on the location's card.
- **The count badge** is the only sign a control is active because a fill in
  the badge's colour would swallow it.
- **App glyphs** (`ui.md` § One mechanism per concern). `Icon` draws the SVGs
  in `src/assets/icons/svg/glyphs/` by name, with the same `tone` and `size` as
  a font glyph. Each is listed with its source and licence in that folder's
  `NOTICE.md`.
- **Store mode is its own screen** (`StoreMode`), which the shopping list's
  header opens when the person turns it on in App Settings and the build
  allows it (the `storeMode` flag). Its aisles live only there, so the main
  list carries no aisle chips, headings or toggle. The two are measured apart,
  `StoreModeList` against `SortableShoppingList`, and whether store mode
  replaces the main list is decided on those numbers.
- **Each count once** (`ui.md` § Screens and headers). Pantry's total appears
  only on its "All" chip. Its counts row shows the expired, expiring and
  running-low counts, each hidden at zero, and nothing else.

## Unistyles

The rules are in `ui.md` § Unistyles, type and colour; the mechanisms:

- **`StyleSheet.create(theme => …)`** pushes theme changes straight to native
  through the C++ ShadowTree, with no React re-render, as long as theme reads
  happen inside the factory. `styles.useVariants({ … })` carries runtime flags
  instead of conditional theme reads, and the variants are read from what it
  returns: the sheet ignores them. Styles merge in an array, in its order, and
  are never object-spread, which loses that order
  ([Merging styles](https://www.unistyl.es/v3/guides/merging-styles); lint
  entry `combinedUnistyles`). Two themed styles in one array both follow a
  theme change, on a plain node and on one with a Reanimated CSS transition
  (react-native-unistyles 3.9.1, react-native-reanimated 4.8.1; Android 16
  emulator, iOS unchecked).
- **`withUnistyles(Component)`** wraps a third-party component taking
  theme-derived props, so only the wrapper re-renders on a theme tick. The
  shared wrappers are in `src/components/atoms/themedComponents.tsx`
  (`ThemedTextInput`, `ThemedActivityIndicator`, `OnPrimaryActivityIndicator`,
  …).
- **A node Reanimated animates takes a themed style like any other.** Its
  Unistyles values follow a theme change, as do its descendants'
  (react-native-unistyles 3.9.1, react-native-reanimated 4.8.1; Android
  emulator and iOS simulator; no probe). A worklet reads the theme through
  `useAnimatedTheme` only when it animates between theme values.
- **`useAnimatedTheme` from `#hooks/ui/useAnimatedTheme`.** Unistyles' own
  hook stops listening while a paused screen is hidden and never reads the
  theme again, so the app's reads it when the screen is shown
  (`useAnimatedTheme.test.tsx`).
- **`withUnistyles` around a `Pressable`** copies a function-style
  `style={({ pressed }) => [...]}` into `{}`, which upstream holds by design.
  RN's `Pressable` needs no wrapper: the Metro integration swaps in Unistyles'
  own, which runs the function. Unistyles' guide suggests
  `withUnistyles(GHPressable)` for RNGH's, which drops the same style.
- **`useUnistyles()`** reading `theme.*` re-renders the whole component on
  every theme change, in a later JS task than the one that set the theme. The
  components that read it are each a cross-library hand-off:
  - `TrendLineChart` and `SpotlightCoachMark`, which pass colours into Skia
    draw calls;
  - `BreakdownPieChart`, which hands colours to the chart library as data;
  - `SortableList`, which puts theme colours into one context for every row;
  - `EdgeFade`, which passes colours into SVG gradient stops.
- **`useCurrentTheme` from `#hooks/ui/useCurrentTheme`** colours a native view
  through React in step with the page. `UnistylesRuntime.setTheme` changes the
  runtime's theme at once and queues the rest: a later task recolours the
  stylesheets, then tells React, so a `useUnistyles()` reader is always last
  (`HybridStyleSheet.cpp`, react-native-unistyles 3.9.2). The hook reads the
  runtime in the task that wrote the setting. `RootNavigator` builds React
  Navigation's `Theme` from it, which colours every native header.
- **`Text` takes its stylesheet style directly, with no `withUnistyles`**, so
  its colour changes with the other stylesheets and a theme change re-renders no
  text.
- **The Metro integration** (`withUnistylesConfig`, outermost in
  `metro.config.js`) needs no Babel plugin, so Unistyles has no order against
  the React Compiler. A StyleSheet records its dependencies at runtime, and
  `useVariants` returns a new object per call, so the compiler cannot freeze a
  read from it.
- **A host that mounts its children later than they were created needs no
  theme wrapper.** A parent that outlives a theme change can hand a sheet,
  `Modal` or expanded section elements the compiler kept with the old theme's
  styles; Unistyles draws them in the current theme when they mount. A
  `ScopedTheme`'s readers ignore theme events, which is why it only pins a
  fixed theme.

**Check a theme change on a paused screen by sampling pixels, signed in.**
Reanimated-owned values are invisible to `UnistylesShadowRegistry.verify()` and
to a fiber walk. The signed-out stack (Landing → Log In → Forgot password) has no
`useAnimatedTheme` reader, so it passes while a signed-in screen stays stale.
Only the screen two levels down is paused, so stack three. `ThemedStatusBar`
always shows as one stale reader: it reads only `rt`.

## Typography roles

- **The eleven roles** live in `src/theme/foundations/type.ts`: `display`,
  `title`, `subheading`, `heading`, `body`, `bodyStrong`, `caption`, `label`,
  `footnote`, `footnoteStrong`, `error`. Each carries size, weight, leading and
  tracking together, and only those.
- **Colour is `tone`'s job**: a role that carried a colour would decide it where
  the caller cannot see.
- **`size`, `weight` and `lineHeight` on `Text`** (`ui.md` § Unistyles, type and
  colour) serve a breakpoint-mapped label or a 13px inset header in the kit.
  Outside `src/components/**` they are a second definition of a role that
  exists.
- **The font-scale ceiling is global.** The OS text size multiplies on top of the
  app's own 0.9–1.3 preference, which is already baked into the theme's numbers.
  So `fontScaleCeiling` is the remainder of `MAX_FONT_SCALE`: the `Text` atom
  applies it through `useFontScaleCeiling`, and the themed inputs through
  `theme.maxFontScaleMultiplier`. A per-element cap bounds only the OS half and
  leaves the product unbounded.

## Elevation & on-fill colour

- **The shadow ramp is per theme** (`ui.md` § Unistyles, type and colour). The
  geometry is shared and the ink is not: a 4%-black shadow is invisible on
  charcoal, so `darkShadows` keeps the offsets and deepens the opacity. The
  shadows whose COLOUR is the point, which no neutral step can express, are the
  FAB's brand glow, the scanner's scan-line glow and `commonStyles.shadow`'s
  primary tint.
- **An `on*` token** follows its fill's luminance, because the fill is
  user-overridable. `onScrim` is the role for a ground the theme does NOT
  paint — over a photo, a camera preview, a dark overlay — and it stays light
  in both appearances. There is no `colors.white`.
- **The brand has three roles.**

  - **`primary`** is the fill, and `onPrimary` is what sits on it.
  - **`primaryText`** is the brand as text or an icon: the `accent` tone, `Icon`'s `primary` tone, and a link.
  - **`primaryLight`** is the tint, and `onPrimaryLight` is its content.

  The roles let a picked brand and High Contrast lift a foreground to AA without changing the fill.

- **The default brand orange sits below AA by decision.** Its text on the page reads 2.35:1 and white on it 2.58:1. Each such pairing is listed where a contrast test reads it: `toneContrast.test.ts` `BELOW_AA_BY_DECISION` and `onColor.test.ts`. High Contrast maps the default brand to `brand[700]` (`applyAppearance.ts`), and `applyAppearance.test.ts` holds every brand pairing at AA there.
- **A token in one theme only** is invisible until someone switches appearance,
  and then the style silently drops; `appThemes` in `src/theme/unistyles.ts`
  types each theme as the other so that fails to compile.

## Motion

The rules are in `ui.md` § Motion and § One mechanism per concern; the
mechanisms:

- **The tokens:** durations and springs in `src/theme/foundations/motion.ts`,
  the curves (Reanimated's) in `src/theme/motion.ts`, which composes all of
  them.
- **The 300 ms ceiling.** A longer number is a loop's own period — a 1500 ms
  shimmer, a 1200 ms bob — and a token only one animation uses names nothing.
- **Reduce motion.** Reanimated collapses `withTiming`, `withSpring`,
  `withRepeat` and the entering/exiting builders under the OS setting with no
  config, so the theme carries no zeroed motion twin. Under Jest, worklets'
  mock never reduces an animation, so no probe can show it.
- **`useMotionEnabled()`** (`src/hooks/animations/useMotionEnabled.ts`) covers
  what a zero duration cannot stop: a loop's resting state, an ambient
  illustration.

## Pressable & gestures

The rules are in `ui.md` § Gestures; the mechanisms:

- **The default `Pressable`** is RN's re-exported from
  `#components/atoms/themedComponents`, which Unistyles binds to the
  ShadowTree, so function-style styles and theme switches work with no
  wrapper. RN's Pressable does not take part in RNGH's gesture system, which is
  why a control inside a `Swipeable`, a `GestureDetector` chain or
  `RectButton`-style coordination takes `GesturePressable`, RNGH's with one
  addition: RNGH reports TalkBack's double tap at (0, 0) and drops it until a
  finger has pressed the control, so on Android the `activate` action takes it.
- **A swipeable row in an RNGH scrollable host.** RNGH cancels a row's pending
  v3 gesture when a native scrollable takes the touch, so a drifting scroll
  does not open rows and a fling-stopping tap does not press one, over either
  host. The RNGH host stays because RNGH's refresh control needs it, and the
  measurement covers one list outside a pager (react-native-gesture-handler
  3.5.1; no probe).
- **The refresh control matches the host.** RNGH's `ScrollView` hands its
  scroll gesture to the control as
  `cloneElement(refreshControl, { block: scrollGesture })`. Only a control
  built by `createNativeWrapper` (RNGH's own, which `ThemedRefreshControl`
  wraps) routes `block` into `useNativeGesture`; RN's control takes the prop
  and drops it. Given only `onRefresh`, FlashList builds RN's control itself
  (`useSecondaryProps.tsx`, `else if (onRefresh)`), so you get the wrong
  control without ever naming one. On the shopping list that control leaves an
  indicator hanging mid-list until it is pushed back up by hand. The mismatch
  in the other direction — RNGH's control in a plain RN scrollable — throws,
  so that host takes `PlainScrollRefreshControl`. The `withUnistyles` wrapper
  is transparent to either, since the gesture crosses by reference
  (`withUnistylesPropPassthrough.library.test.ts`).
- **A tab root's chrome above its list** (`ui.md` § Screens and headers). The
  spinner drops from the scroll view's top edge and everything inside moves
  with the pull, so a header, search or filter tabs inside
  `ListHeaderComponent` would move with it; on every tab the spinner appears
  below still chrome. The exception is Plan in a window under 480 dp tall
  (`useShortWindow`), a phone on its side: its calendar scrolls with the meals,
  which it would otherwise leave no room.
- **`SwipeAwareScrollComponent`** serves a standalone RNGH scroller offering
  pull-to-refresh as well as a FlashList, because of the host, not the list:

  1. RN turns `nestedScrollEnabled` on under a `refreshControl`
     (facebook/react-native#55189; `scrollViewNestedScroll.library.test.tsx`).
  2. That lets RNGH's `SwipeRefreshLayoutHook` fail the handler mid-pull.
  3. androidx ignores the ACTION_CANCEL that follows, so the Android spinner
     parks where the finger stopped. Only a pull past the trigger retracts it.

  `SwipeAwareScrollComponent` forces `nestedScrollEnabled={false}`. A
  hand-rolled host never reaches that shared prop, which is why the park
  reproduces on a hand-rolled host and on no FlashList. Step 1 is
  `scrollViewNestedScroll.library.test.tsx`'s; steps 2 and 3 are native
  (react-native-gesture-handler 3.5.1, androidx; no probe).

- **Dropping the override is unmeasured.** RNGH ≥3.3.0 carries an upstream fix
  (`ScrollViewHook.shouldStopNestedScroll`, which gives androidx
  `onStopNestedScroll` → `finishSpinner()`), so removing the override is a live
  candidate. A synthetic hesitant pull does not reproduce the park, so only a
  real-finger A/B can settle it.

## Bottom sheets

The rules are in `ui.md` § Sheets and dialogs; the mechanisms:

- **`useStandardBottomSheet`** (`src/hooks/ui/useStandardBottomSheet.tsx`)
  drives a `BottomSheetModal` with a `visible` boolean and `onDismiss`, because
  an inline `BottomSheet`'s backdrop conflicts with the global backdrop below.
  It re-exports `BottomSheetModal` theme-wrapped, composes the backdrop claim
  into `modalProps.onChange`, and supplies the `animatedIndex` the backdrop's
  opacity follows. `dismiss()` on a modal that was never presented wedges it
  closed for the session; the hook guards that and a raw ref does not.
- **A sheet is dragged up or down, never sideways.** gorhom's pan sets no
  offsets of its own, so it starts on the first move in any direction. On
  Android that cancels the touch of a native slider in the sheet before the
  slider's own drag begins, and only a tap moves it. `SHEET_DRAG` gives gorhom
  `activeOffsetY` and `failOffsetX`, its own props, so a sideways move fails the
  sheet's pan and stays with what is under the finger. `failOffsetX` is twice
  `activeOffsetY`, so a slanted swipe down still moves the sheet.
- **A sheet never reaches the very top.** When the window changes its size
  (a turn, a resized iPad window), gorhom sets the sheet's new place without
  animating, and that step skips a place of exactly 0, the top of a sheet
  taller than the window. The themed `BottomSheetModal` gives it
  `maxDynamicContentSize`, a small gap short of the window, so the place is
  never 0. (5.2.14)
- **What changes while a sheet is open is read under its portal.**
  `BottomSheetModal` sends its content through gorhom's portal, which hands
  the host new children in an effect, so a re-render of the owner that gives
  the sheet new children is a second commit of the whole sheet. A sheet whose
  rows change while it is open, such as `AddItemSheet`, reads that data in its
  per-opening content component, where a change re-renders the content in
  place. Content there sees only the providers above `BottomSheetModalProvider`
  in `App.tsx`: a screen's context, such as the List's tour, is read by the
  owner and passed in as a prop.
- **One global backdrop, claimed per overlay.** The dim behind every sheet is one
  `GlobalBackdrop` fed by `OverlayBackdropProvider`, not gorhom's per-sheet
  `BottomSheetBackdrop`, because the floating tab bar hides on the same opacity
  (`useOverlayBackdropOpacity`). A leaked claim is an invisible layer that eats
  every tap, so `useBottomSheetBackdropClaim` covers each way a sheet closes:
  - It **claims** on `onAnimate(toIndex >= 0)`, so the dim ramps with the sheet
    instead of popping in late; `onChange(index >= 0)` covers a `present()`
    while already open.
  - It **releases** on `onChange(-1)` first (also reached through
    `useStandardBottomSheet`'s `safeOnDismiss`), because a modal dismiss can stop
    driving `animatedIndex` before it reaches -1; on `animatedIndex` settling at
    -1 for an interrupted close, where gorhom skips `onChange(-1)`; and on
    unmount as the last backstop.
  - `ActionTray` claims declaratively instead: `useBackdropClaim(active)` ties
    the slot to React state.
- **A sheet pushed over another dims it.** The global dim sits behind every
  sheet, so a `push` sheet (`Sheet`'s `modalOptions`, `ActionTray`'s
  `stackBehavior`) also takes `createHostScrim` as gorhom's `backdropComponent`,
  which renders in that sheet's own portal, above its host. It shows only when
  the claim lands while another is live (`overHost`, set by the provider), so a
  `push` sheet opened from a screen does not dim it twice. A `switch` sheet
  takes none: gorhom minimizes its host.
- **Two overlay signals, on purpose.** `useOverlayBackdropPresence()` (any claim)
  resets the tab bar's scroll-hide and holds the pantry rows still behind a
  sheet. `isOverlayOpen` in `TabBarActionsContext`, set only by selectors, is
  what a tour the user started pauses on.
- **Tips** (`ui.md` § Screens and headers). `useTutorialSequence` pauses an
  unprompted tour on whatever covers the screen (`useOverlayOpen()`: a sheet, a
  dialog, the `+`'s menu), the keyboard and the app leaving the foreground, and
  allows one unprompted tour a session (`tutorialSession`), none in the session
  onboarding finished. A sequence passing `startedByUser` (the Getting started
  card) pauses only on its caller's `isPaused` (focus, `isOverlayOpen`), since
  it opens sheets of its own, and runs with Show tutorials off. Not now puts a
  tour away until the next session; End marks every step shown.
- **`ThemedTextInput` in a sheet.** A plain RN `TextInput` leaves the sheet
  blind to the keyboard: gorhom's keyboard handling waits on an input telling
  it of its focus, as `SheetTextInput` does through `useSheetKeyboard`. On
  Android it hands over the focus as
  [gorhom's own handlers](https://gorhom.dev/react-native-bottom-sheet/keyboard-handling)
  do, moved to the UI thread. On iOS it gives gorhom how much of the window the
  keyboard covers, since gorhom takes the window to fill the screen and an
  iPad's may not. It throws outside a sheet, so `ThemedTextInput`
  asks gorhom where it renders (`useInBottomSheet`, over
  `useBottomSheetInternal(true)`, `null` outside a sheet), and every kit input,
  search field and counter is right in any sheet mode with no prop; one ref
  reaches the input either way. In a sheet its `autoFocus` waits for the sheet
  to stop moving, once: a field focused while the sheet slides in is measured
  under the keyboard and scrolled out of view.
- **A form sheet sizes to its content** (`SheetProps` in
  `src/components/templates/Sheet.tsx`). gorhom's `interactive` lift raises it
  whole above the keyboard, and once the content passes what is left above the
  keyboard gorhom shrinks the content area to fit. A keyboard-aware scroll view
  would scroll by the field's position measured before gorhom moves the sheet,
  and overshoot by the move. Measured on the Pixel 7 emulator with the real
  keyboard (2026-11-30): the barcode Add Item form's
  Description and its lowest field (SKU) both sat above the keyboard with the
  header in view; the lowest field sat flush on it, brought there by Android's
  own scroll-to-focus. iOS scrolls to a field only as it takes focus, before
  gorhom shrinks the content, so there `useFocusedFieldInView` scrolls to it
  once the shrunk scroll view lays out (iPhone 18 Pro simulator, 2026-12-27:
  Generate shopping list's name and Add ingredient's Notes both end just above
  the keyboard).
- **An `extend` sheet's one stop.** gorhom locks its content below its top
  stop, so from a lower one it moves the sheet and a keyboard-aware scroll
  overshoots by that move. `BottomSheetFormScrollView` is a gorhom-registered
  `KeyboardAwareScrollView` that also supplies the input context; the raw
  `BottomSheetKeyboardAwareScrollView` supplies the keyboard offset but not the
  input context, so its inputs would resolve to RN's.
- **`bottomOffset`** defaults to `focusedFieldClearance`
  (`src/theme/focusedFieldClearance.ts`): room for a field's error line plus the
  usual gap, so a refused field shows why above the keyboard. In a window under
  480 dp tall, a phone on its side, it is the usual gap alone: the error line's
  room would push the field itself out of sight. It is a
  `withUnistyles` mapping in `BottomSheetKeyboardAwareScrollView` (sheets) and
  `ThemedKeyboardAwareScrollView` in `themedComponents.tsx` (scrolling pages),
  so an explicit `undefined` overrides it. The gap is kept between the keyboard
  and the caret, measured from the input's bottom edge until a selection
  arrives.
- **`BottomSheetView`** is absolutely positioned with no bottom or height, so a
  scrollable inside it is never height-bounded and cannot scroll; `Sheet`'s
  `list` mode is the plain `flex: 1` view a list needs.

## Lists (FlashList v2)

- **A FlashList's height comes from its host.** Its root is `flex: 1`, so
  `flexBasis: 0`: it claims free space and contributes none. A container that
  sizes to its children therefore gives it zero height and no rows — silently,
  and invisibly to any test asserting on data or props. `FlatList` survives the
  same container because RN's `ScrollView` base style uses `flexBasis: auto`,
  which is why swapping one for the other empties a picker that worked. A
  bounded option set belongs in a scroll container that sizes to its content.
- **`data` from `useDeferredValue` or `startTransition`** (`ui.md` § Lists).
  FlashList truncates its layout table during render and re-indexes cells only
  at commit. Only a transition render can be interrupted between the two, and
  a native `onLayout` landing in that gap is a production fatal
  (`index out of bounds, not enough layouts`). The mechanism, and the hooks
  that can defer internally, are in
  [`flashlist-layout-index-race.md`](flashlist-layout-index-race.md).
- **`perfCallbacks.CellRendererComponent` and `onCommitLayoutEffect`.**
  FlashList's own viewability is geometric and lags 250 ms, so the renderer is
  how blank cells are counted; the commit callback drives the
  `hasContentLayout` latch. The renderer is always set; in an unsampled session
  it wraps cells without registering them and blank evaluation is skipped
  ([`flashlist-performance-analysis.md`](flashlist-performance-analysis.md)
  § Reading the instrumentation).
- **Skeleton release** (`ui.md` § Lists). FlashList v2 holds every cell,
  sticky sentinel rows included, at `opacity: 0` until its progressive first
  layout commits (`commitLayout()`). "Data ready" therefore precedes "rows
  visible" by 300 ms+ on a mid-range device, and a release on a loading flag
  exposes a header-only blank frame. `onLoad` fires once per mount, and a
  sentinel-only skeleton layout consumes it; only `onCommitLayoutEffect`
  re-fires after each settled layout.
- **The cover from the first commit.** A cover whose mount waits on a
  post-commit state update (an `onLayout` measurement, a deferred flag) is
  starved behind the row-mount storm it exists to hide. That is why the
  pantry's cover renders in the same pass as its list, as an absolute earlier
  sibling the cells paint over (`PantryListSkeletonOverlay.tsx`).
- **Other rows in the same list start at its top** through
  `useListStartsAtTop` (the pantry's tabs and sort, the recipe list's search
  and ideas). It goes by `scrollToIndex`, which draws the first rows before it
  scrolls; after `scrollToOffset` they come only once the scroll is reported.
  From a scrolled pantry, that left the page half blank for 1 to 3 frames on
  each of 5 tab changes (iOS release build, simulator), against none.
- **An empty list's release.** For data that goes empty to empty, FlashList
  commits once. That commit lands while the skeletons are still up, and the
  placeholder guard discards it — so a list waiting on a commit, with no rows
  to reveal, waits forever; `rowCount: 0` releases it.
- **Deferring non-urgent work**: `.claude/rules/react.md` (`InteractionManager`).

## Autocomplete & dropdowns

The rules are in `ui.md` § Forms; the mechanisms:

- **`useAutocompleteSearch`** (`src/features/catalog/hooks/useAutocompleteSearch.ts`)
  backs every autocomplete hook. `localFirst` short-circuits the network on a
  local match, which is safe only when the warmed cache is complete for the
  dataset. Offline, a network picker answers from its `fallbackItems` by
  itself. Stale results are dropped centrally by the `lastFiredTerm` guard.
- **Inline or modal.** `InlineAutocomplete` caps at 6 suggestions, so inline
  suits a set the user narrows by typing; a catalog needing its own search
  gets the modal picker.
- **`stackBehavior="push"`.** gorhom's default `'switch'` minimizes the host,
  which reads as a crash. Where it can, the picker also takes a snap point
  taller than its host; `snapPoint` is a prop, overridden per call site.
- **`DropdownStack`** (`src/components/atoms/DropdownStack.tsx`) exists because RN
  `zIndex` orders siblings only and Android view flattening prunes layout-only
  wrappers. A missed level in a hand-rolled chain paints the dropdown UNDER later
  inputs — on device only, invisible to typecheck, lint and Jest.
- **An inline list shows above the keyboard.** A keyboard-aware scroller keeps
  the field in view, not the list under it. The open list asks its page or sheet
  to show both (`useScrollToView`), and takes the height left when they are
  taller than the room, so its last row is always reached. A field at the end of
  a page or of a sheet sized to its content sets `reserveDropdownSpace`, as a
  page scrolls no further than its content.

## Row actions

The rules are in `ui.md` § Rows; the mechanisms:

- **`SwipeAction`** (`src/components/organisms/SwipeableItem/types.ts`). The
  same descriptors flow through `BaseItemCard`, `ItemCard` and `ItemList`.
  `key` doubles as the accessibility action name, so a swipe action and its
  VoiceOver/TalkBack equivalent cannot drift apart.
- **The testID** defaults to `kitTestIDs.swipeAction(testIDPrefix, key)`, which is
  `${testIDPrefix}-${key}`.
- **Universal and domain verbs.** Edit and delete are the only universal verbs,
  with builders in `SwipeableItem/commonActions.ts`. A domain-flavoured action
  belongs to its feature (`src/features/pantry/components/pantrySwipeActions.ts`).
- **`SwipeRowList`** (`src/components/organisms/SwipeRowList.tsx`) is the page of
  things a person keeps: own and saved recipes, storage locations, a brand list,
  the food each of Today's counts opens. It holds RNGH's scroll view, one row open at a time, the slide-out of a removed
  row and the page gutter, and hands each row what it needs of them (`ListedRow`).
- **`removesRow: true`** hands the action to the list with its row
  (`resolveRowActions` → `onRemoveRow(id, commit)`), which runs it at the tap
  and slides the row out (`SortableList`). `SwipeableItem` ignores it, since the
  swipe organism has no opinion about the list around it.
- **A row a tap removes** leaves through `useRowPresence` over `useRowReflow`
  (`src/hooks/animations/`): the list's `data` is the hook's `rows`, each cell is
  a `PresenceRow` under `RowPresenceContext`, the tap calls `slideOut(key)` and
  writes at once, and the FlashList takes the hook's `onScrollBeginDrag`. The
  write drops the row from the device before its slide ends, so a cell that
  reads its row by id reads the entity's preserved read
  (`usePreservedPantryItem`, `usePreservedListedLine`: the last row held for
  that id, through `usePreservedValue`). The rows keep their own objects, so
  FlashList redraws only the cells that change.
  A change no tap waits on (a sort, a filter, a sync) lands at once.
- **`useRowReflow`** glides the rows below into the gap: the cell renderer animates
  each cell's `top` with a CSS transition, attached one commit BEFORE the removal
  (in the same commit it animates nothing) and detached on drag (while attached,
  every recycled cell animates across the viewport). FlashList's
  `prepareForLayoutAnimationRender()` only turns recycling off for one commit;
  it animates nothing on its own. FlashList's own removal recipe, React Native's
  `LayoutAnimation`, does nothing on Android (`docs/reanimated.md`).

## Dynamic forms

`DynamicFormFields` renders a `component` name through a registry, not a closed
union, so a feature adds a field renderer without touching the kit. The app
supplies the registry once, at the composition root: `FieldRendererProvider`
in `App.tsx`, fed by `src/features/catalog/ui/catalogFieldRenderers.tsx`. The
form forwards a field's `props` bag without reading it.

## Forms & validation

The rules are in `ui.md` § Forms; the mechanisms:

- **A field error on the field.** A modal alert covers the form and has to be
  dismissed before the field can be corrected. Once dismissed, it does not say
  which field it meant — or, in a paged sheet, which page. A submission
  failure (a server refusal, a network throw) is not a field the user can
  edit, which is why it is an alert.
- **Save stays enabled.** Pressed, it says on the field what is wrong; the
  submit hook is reached only by a valid form. `shoppingItemFormConfig.ts` is
  shared by the AddEditItem screen and the AddToShoppingList sheet.
- **When a message shows.** Every form is the same: nothing while it is filled
  in, every message at Save, then each field checked again as it changes, so a
  message goes the moment its field is right. That is react-hook-form's default
  (`mode: 'onSubmit'`, `reValidateMode: 'onChange'`), so no form states a mode,
  and a value written by hand follows it with `shouldValidate: isSubmitted`.
  Forms here are mostly short sheets, where checking a field as it is left
  would report the required one a person skipped on the way to a picker.
- **An earlier refusal** (`useRefusedField`: a receipt line, a scanned
  product). Before a Save react-hook-form validates nothing, so a message set
  as the form opens would outlast the change that answers it; the hook clears
  it once that field's value changes.
- **`field.ref`.** A failed submit focuses the first field in error, and the
  keyboard-aware scroller brings it into view, only through that ref. A kit
  input takes it as `ref` (`FormInput`, `FormTextArea`, `AmountInput`,
  `BaseInput`), an inline autocomplete as `chaining.inputRef`; a `modal` autocomplete is a button and takes none. A
  section with no input gives it a `focus` that scrolls the page to itself
  through `useScrollToView`, which `Screen`, `Sheet` and
  `BottomSheetFormScrollView` provide
  (`RecipeFormSection`; a sheet scrolls no further than it takes): a
  tap in the iOS title bar, Save included, scrolls the page to its top.
- **A cap in the resolver's `context`** (what a stack holds, what a batch can
  give): `trigger` re-runs the field when the cap moves after a submit, so a
  shown message follows it (`useConsumeForm`, `useWasteForm`).
- **A form over data it reads** passes the seeded object as `values`, with
  `resetOptions: { keepDirtyValues: true }`, so a later read restates every
  field the user has not touched (`usePantryItemForm`, `usePantrySettingsForm`).
- **Lazy messages** (`const msg = key => () => t(key)`, pattern in
  `src/utils/validation/common.ts`). A schema is built once at module scope,
  so an eagerly-resolved message freezes whichever language was active at
  import time. yup calls the function when the rule fails, which is after any
  language change.
- **A cross-field rule's `trigger()`.**
  `setValue(field, v, { shouldValidate: isSubmitted })` re-validates THAT field
  only: with a resolver, react-hook-form runs the whole schema but writes back
  only `errors[name]`. The all-or-nothing net-weight rule lives on the _unit_,
  while its inputs are the weight and the unit id. Without
  `if (isSubmitted) void trigger('netWeightUnit')`, picking a unit after a
  failed Save never clears the message. Where a `Controller` owns the write, the
  form has no `onChange` to hang the trigger on, so
  `rules={{ deps: ['otherField'] }}` (`FieldDef.deps` in `DynamicFormFields`)
  makes react-hook-form call the same `trigger`, after a Save only.
- **A field a rule reads in the form.** A resolved autocomplete id kept in
  `useState` is invisible to the resolver, so its rule can never pass.
  `__tests__/forms/crossFieldRulesAreRerun.test.ts` derives the schema list
  from the tree.
- **A paged form** (`FIELD_PAGE` in `addPantryItemFormConfig.ts`) navigates
  before reporting, so the message is on screen rather than behind a tab the
  user has to find.
- **`dirtyFields` omits clean fields**, since react-hook-form never sets them
  `false`. Read it for truthiness (`if (dirtyFields.itemName)`), and assert
  `toBeUndefined()`, not `toBe(false)`.

## Quantities

The rules are in `ui.md` § Quantities and money; the mechanisms:

- **`formatQuantityForDisplay`** (`src/utils/formatQuantity.ts`) renders a cooking
  fraction (`1/2`, `1/3`, `1/8`, `1 1/4`) only where it equals the value to
  three places, as the input does, and at most three decimals otherwise, since
  1/8 is 0.125: 177.4412 reads `177.441`, and a weighed 1.82 lb reads `1.82`.
- **`AmountInput`** is how an amount of food is asked for, on every screen: a
  number with − and +, what it comes to (`says`), and `PartSlider` for the part
  of one. The number is how much there is and the slider is the last one of it,
  so "1 1/2 jars" is two jars, the second half full. Given the `unit`, it takes
  its step from it and draws the slider wherever a part of one is an amount
  someone would give: not for a unit counted in whole steps, such as grams, nor
  for what the API records whole, such as sized packages and eggs. `wholeOne`
  says how much of the unit one of those is: 1 draws no slider, and 1/12, an egg
  in dozens, holds the steps and the slider to whole eggs. A host whose
  food has no "one", such as bacon by the ounce, passes a `slider` over all
  there is. People, days and minutes give no `unit` and get no slider; a
  threshold ("Alert when down to") or a package's size is a plain number field.
- **`QuantityTextInput`** is the field `AmountInput` types in. It opens iOS's
  numbers-and-punctuation pad, which has `/` and a space, and Android's decimal
  pad, since Android has no number pad with `/` (React Native maps
  `numbers-and-punctuation` on iOS only; Android would open the full
  keyboard). While focused on Android it draws a `/` key above its row's end;
  `takesFractions={false}` leaves the key out. A keystroke no quantity starts
  with is dropped.
- **`formatQuantityForInput`** writes a cooking fraction only where the
  fraction equals the value to three places (`0.33333334` → `1/3`, but `0.33`
  stays `0.33`), so a badge and its edit sheet cannot disagree. A
  field on a plain `decimal-pad` passes `notation: 'decimal'`.
- **`snapDeductionToCap`.** A waste field seeded with 2.4566 shows `2.457`,
  which parses above the stock; it matches the stock in the seed's decimal or
  fraction form, or in the displayed form, so "use all of it" is never refused.
- **`QuantityDisplay`** maps the unit's `isDisplayedAsFraction` onto its
  `notation`, and `formatQuantityDisplay` reads it off the unit it is handed:
  the API marks a pound decimal, so 1.5 lb reads `1.5 lb` and 1.5 cups
  `1 1/2 cups`. Only an explicit `isDisplayedAsFraction: false` — a unit nobody
  halves — opts out of fractions; a unit given by its label alone keeps them.
- **`quantityInput`** holds the user's own text ("1 1/4"), but the API echoes
  it back as a stringified float, so a 1/3-cup recipe line comes back carrying
  `"0.33333334"`. Text no parser can read ("a pinch") is kept as written.
- **One fraction module.** A second fraction table would decide its own
  denominators and precision. fraction.js's float constructor runs a
  continued-fraction search that cost a quarter-second per row on a device; an
  integer pair (`new Fraction(Math.round(v * 1e6), 1e6)`) is exact and prints
  the same (`formatQuantity.test.ts`).

## Money

- **A currency's `decimalPlaces`** is the precision the server stores money in,
  so iOS, Android and the admin show the same digits; Intl still places the
  symbol and separators for the locale. `useCurrencyDecimals` reads the
  device's currency rows (the reference data), retired currencies included, so
  a list cell needs no Apollo watcher. Until the first sync holds them, Intl's
  digits for the code apply.
- **`useMoney`** formats a figure in its own currency, else the account's;
  **`useFormatCurrency`** a known code (null shows a bare number). The
  precision is a required argument of `formatCurrency`, so a call outside them
  states where its digits come from (a figure selecting
  `currency { decimalPlaces }`).

## Navigation

`inactiveBehavior` and the focus-gate recipe for a secondary consumer of another
tab's query are explained in [`architecture.md`](architecture.md) § Navigation:

- what `'pause'` destroys and re-runs on resume;
- why `Home` needs `'none'` for deep pushes;
- the background work `'none'` keeps alive;
- when to re-measure.

### The tab bar's `+`

`useTabBarAddMenu(actions)` (`ui.md` § Screens and headers) gives a tab's `+`
its add actions. With two or more the `+` opens `AddMenu`
(`src/app/FloatingTabBar/`): labelled entries above the `+`, which turns into
the close control. One action runs on press. When none can run for one same
reason (`opensAddMenu`), the `+` is dimmed, read with that `disabledReason`,
and says it on the press; an entry refused among others shows its own under its
label.

- **Per tab, not per focus.** A menu is keyed by the tab the hook finds at
  focus: the focused route of the nearest tab navigator. It is removed on
  unmount, and blur only closes it. The tab bar's active tab can lag the
  screen's focus, so the menu never reads it, and which tab's menu is open is
  held by name: the bar reporting its tab closes any other tab's, never the one
  that tab's screen has just opened (`openAddMenu`).
- **Its own scrim.** `GlobalBackdrop` renders after the whole navigation tree,
  so a claim would paint over the `+`. The menu draws its own scrim at the
  bar's layer, ordered bar → scrim → entries → `+`, and handles Android back
  itself.
- **Handlers are read at press.** A re-render with new closures registers
  nothing; a changed label, icon or reason re-registers.
