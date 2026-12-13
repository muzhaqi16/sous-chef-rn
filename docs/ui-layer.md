# UI layer — mechanisms

The reasoning behind CLAUDE.md § UI layer. CLAUDE.md states each rule and names
what holds it; this page carries the mechanism, the evidence and the traps. Where
a library's behaviour is reachable in Node, a `*.library.test.ts` probe pins it
and is named; what only a device shows is stated at the rule it shapes.

## One mechanism per concern

Each row of CLAUDE.md's table is a concern the app solves ONCE. An alternative is
not a style difference: it loses what the canonical path already handles — a
theme that follows the colour scheme, a locale that follows the language, a
scroll container that arbitrates gestures, a key the session reset can find. The
"Held by" column is what fails when you reach past the mechanism. A row with no
gate is one nobody has been able to express as a check yet, not one that is
optional:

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
  (`none | scroll | list`), `gutter`, `refresh`,
  `state`, `footer`, and — in `scroll` mode — `onScroll` (an animated scroll
  handler) and `scrollTestID`. It never applies the top inset: the navigator
  does, and `__tests__/navigation/screenTopInset.test.tsx` renders the
  composition to prove the inset lands once. Only the three hero registrations
  draw under the status bar (`edgeToEdgeScreenLayout`) and only
  `RootNavigator.tsx` lays out a navigator screen (`navigatorScreenLayout`)
  (`no-restricted-syntax` `edgeToEdgeLayoutUse`, `navigatorLayoutUse`). A bare `<SafeAreaView>` with no
  `edges` insets all four sides, and is the usual way a second inset happens.
- **A screen's header is the platform's bar.** Every native stack spreads
  `stackScreenOptions` (`src/navigation/stackScreenOptions.ts`), which keeps
  the bar hidden and gives it the theme's colours. A scaffold that draws a
  `standard` header turns it on for its route through `ScreenHeader` and
  `NativeHeader` (`setHeaderOptions`), so a route shows the bar exactly when
  its screen has a header; a camera, a nested stack or a step with no header
  shows none, and no route sets `headerShown`. The bar is UINavigationBar with
  the system's back on iOS, the top app bar on Android: the title, a
  `switchable` one as the title view; the actions, offline pill and "more" as
  `headerRight`; a close in place of back; and the back the platform leaves
  out when nothing is beneath in the same stack, as on a nested stack's first
  screen. A screen presented as a modal starts a bar of its own with no back
  in it, so it takes `close`, and a step inside a modal flow pushes as a card
  (`ReceiptReview`). `TopInsetLayout` leaves the top inset to it. The system's back pops
  without asking the screen's `back`, so a state shown in place of a screen's
  content takes every back with `usePreventRemove` (`LoginScreen`'s code
  entry), as an unsaved form does (`FormScreen`).
  `CollapsingHeroDetail` lays it over its photo (`background`), clear until
  the content card reaches it, and hands it the title only once the large
  title has scrolled under it; there iOS 26 sets the buttons on glass, and
  earlier iOS and Android give them the kit's chip (`commonStyles.photoChip`).
  A custom title view would neither truncate beside the bar's buttons nor
  stay out of VoiceOver, so the bar keeps the platform's title. Outside
  a navigator, as in a test, `ScreenHeader` draws the kit's `Header`.
- **One geometry.** A kit bar's first and last glyphs sit on the page gutter:
  `commonStyles.barInset` pads by `pageGutter − (touchTarget.md − icon.md) / 2`,
  so a 24pt icon centred in its 44pt target starts where content does
  (`Header`, `__tests__/ui/headerGeometry.test.tsx`). Standard titles are
  always centred.
- **One action contract.** Every bar's actions are `BarAction`s, an icon (or a
  photo, `photoUri`, for Profile) or a text label, rendered by `BarActions` (`src/components/molecules/BarActions.tsx`);
  no bar takes a bare node. In `Header` each is a whole 44pt target and a label
  is padded by the slack an icon has, so Save lands on the gutter just as a
  glyph does. The tab header, `Sheet` and `ActionTray` sit on a content gutter,
  so there each target is a whole box at the platform floor and the group is
  pulled out by the glyph's slack in it, worked out from the theme, so the glyph
  takes the edge at every density (`gutterTargetGeometry`). `hitSlop` cannot do
  it: a touch never reaches past the parent's bounds. The same test pins all of
  it, density included.
- **Three trailing slots.** Past three actions, `Header` and
  `NativeHeader` keep the first two and put the rest behind "more"
  (`src/components/organisms/HeaderActionMenu.tsx`), so the offline pill and a
  crowded bar never squeeze the title. A text action, one a spotlight measures
  and one with its own `menu` always stay; callers lead with the most used.
- **A bar's menu is the platform's.** An action with a `menu` opens
  `ActionMenu` (`@react-native-menu/menu`: UIMenu on iOS, a popup menu on
  Android) in place of running `onPress`; "more" is one. The menu takes the
  tap, so its trigger is a plain view. On iOS each choice shows an SF Symbol
  when every choice in the menu has one, and the menu follows the app's theme.
- **A tab header is its title and at most two actions for that tab.** Nothing
  above or below the title restates it, and `TabScreenHeader` refuses a third
  action in development (`TabScreenHeader.test.tsx`), so a further action moves
  into one of the two, such as a ⋮ menu. The standard header keeps its overflow
  into "more".
- **A title that names a switchable thing switches it.** `header.switchable`
  (`TitleSwitch`: `onPress`, `open`, `accessibilityHint`, `testID`, and
  `onMeasure` for a spotlight) draws the chevron (`ExpandChevron`) and makes the
  title open the picker, on either variant: the household on Today, a pantry on
  Pantry, a meal plan, a shopping list, the receipt's store. No separate action
  opens the same picker.
- **App-wide controls live on Today.** Its header holds the household switch,
  notifications and Profile; every other tab's header holds only its own title
  and actions, and Today's `+` starts any tab's add.
- **One way in per action.** A menu or sheet does not repeat an action that a
  visible control on the same screen already offers: Meal Plan's ⋮ sheet does
  not offer the header's "Generate shopping list".
- **One gutter.** `gutter="page"` (the default) is the only way a screen states
  its horizontal inset; `gutter="none"` is for a `scroll="list"` screen whose
  list owns its content inset. Content below the scaffold carries no edge inset
  of its own (`no-restricted-syntax` `pageGutterRead`, which the gutter-author
  override in `eslint/project.js` allows the page containers).
- **Trailing space.** `scroll | none` pad by the bottom inset plus
  `layout.pageBottom`; a `footer` takes the inset instead. A `list` child reads
  the same value from `useScreenListInset()`.
- **Every scrolling page keeps a focused field above the keyboard.** `scroll`,
  the default, is `ThemedKeyboardAwareScrollView`, so a page that gains an input
  needs no mode of its own. Measured on an SM-S908U1 (`localRelease`, A/B/A,
  20 opens and ~1,380 scrolled frames a set, 2026-11-30): Profile's
  `screen_interactive_duration_ms` median 26.5 / 27.5 / 26.9 ms and janky frames
  130 / 133 / 140 against a plain `ScrollView`, inside the control-to-control
  spread. Its footer sits in a `KeyboardStickyView` (dropping the
  home-indicator inset while open, with a `ThemeEpochSentinel` for its themed
  descendants), and the scroll view's `bottomOffset` is the footer's measured
  height, so a focused field clears it. A primary action that must stay
  reachable while typing belongs in the footer, as `OnboardingStepScaffold`'s
  does.
- **Back or close.** A pushed screen shows back; one presented from the bottom
  (modal or `slide_from_bottom` card) shows close in the same slot.
- **Presets.** `SubScreen` is a pushed screen whose back returns to the previous
  screen; `FormScreen` a full-screen form (close + save); `DetailTemplate` a
  screen of card sections; `PaginatedHistoryScreen` a `SubScreen` over one
  paginated list; `AuthWrapper` and `OnboardingStepScaffold` the auth and onboarding
  shells. A pushed screen whose back is plain `goBack` is `SubScreen`, never
  `Screen` with a hand-built `back`. A form sheet's header is `SheetHeader`
  (close, centred title, primary confirm); only templates render `Header`.
  `no-restricted-syntax` `screenRendersNoScaffold`, `handRolledSafeArea`,
  `plainBackOnScreen` and `gutterOffWithoutList`, and the Header and BackButton
  zones in `BOUNDARY_ZONES` (`eslint/boundaries.js`), hold all of this.
- **`Sheet`** (`src/components/templates/Sheet.tsx`) is every bottom sheet:
  only it and `ActionTray` render a `BottomSheetModal` (a one-door policy in
  `eslint/boundaries.js`). It takes `view | form | list`. `view`, the default,
  scrolls its content in one `BottomSheetScrollView`: a content-sized sheet
  takes its height from it and scrolls once the content passes the window, as
  gorhom's own dynamic-sizing example does. `form` is the same for inputs: it names no
  stops, so it sizes to its content and gorhom lifts it above the keyboard. In every mode the inputs inside resolve to
  gorhom's `BottomSheetTextInput` themselves. `list` puts its child in a plain
  `flex: 1` view the modal bounds, and clears the home indicator there unless
  `bottomInset="content"` says the content pads its own scroll. A scroll view
  bounds no height, so a sheet holding a scrollable that fills its parent uses
  `list` (`__tests__/ui/sheetScrollableIsBounded.test.ts`).
  `Sheet` hands gorhom's scroll views their content style as one entry: gorhom
  composes an array with `StyleSheet.compose`, which keeps two styles and drops
  the bottom inset (`gorhomContentContainerStyle.library.test.ts`).
  - **A list sheet insets its own content, as a page list does.** `Sheet`
    gutters `view` and `form` content; a `list` host puts
    `layout.pageGutter` on its header and its list's content container, never
    on a wrapper, so the whole width scrolls the list rather than dragging the
    sheet (`no-restricted-syntax` `listSheetSkipsGutter`).
  - **One bar, in gorhom's handle slot.** A sheet's bar is `SheetHeader`,
    passed as `header`, or rendered by the content through `SheetHeaderSlot`
    (`headerFromContent`) when the form's state owns its handlers; `title` and
    `actions` add a row under it. `Sheet` renders it with the grabber as
    gorhom's `handleComponent`, which gorhom measures into a content-sized
    sheet's height and holds above the scroll in every mode, so a field
    scrolled above the keyboard never carries it off. gorhom renders the slot
    outside the content, so the bar takes the sheet's close guard itself.
  - **Fresh on every opening.** gorhom unmounts a dismissed sheet's content,
    so state held in that content starts clean with no reset. A sheet whose
    state sat beside its `Sheet` moves it into a content component keyed by
    `useOpening(visible)`; what a sheet keeps on purpose lives in its parent.
    A payload a sheet opens on, such as the batch it acts on, rides the
    opening (`useOpening(visible, payload)`), so the sheet stays mounted,
    driven by `visible`, and keeps its payload while it animates out.
  - **One open sheet per screen, from `useActiveSheet`.** The sheets a screen
    opens from its own actions are one union in `useActiveSheet`: opening one
    closes the others, and a sheet's late dismiss never closes the one that
    replaced it. A sheet a flow owns, such as a write's batch-use or recount
    sheet, keeps that flow's state instead, since the flow produces its data;
    gorhom stacks presentations, not payloads.
  - **Typed input is never dropped without asking.** A form in a sheet reports
    `useSheetUnsavedInput(formState.isDirty)`, and closing it by the header's
    close, the backdrop, Back or a drag then asks "Discard changes?", as
    `FormScreen` does. A drag is snapped back first: gorhom reports the close
    in `onAnimate` as it starts, and a gesture's close is not a forced one. A
    close the owner makes, after a save, never asks. A pick written with
    `setValue` counts only with `shouldDirty: true`; a prefill never does.
  - **A sheet the shell does not fit grows the shell an option**, never a
    hand-rendered modal: `modalOptions` passes a typed pick of gorhom's props
    (`stackBehavior: 'push'` over a host sheet, an Android keyboard that
    resizes); a key left out keeps the standard value.
- **`Dialog`** (`src/components/templates/Dialog.tsx`) is a centred card over a
  scrim, for a short decision or a small form. The scrim and card fade together;
  a `slide` would carry the scrim up with the card. The Modal is
  `statusBarTranslucent`, so the dialog clears the safe area itself, and
  react-native-keyboard-controller's `KeyboardAvoidingView` (which also reaches
  an Android `Modal`) keeps it above the keyboard. `DialogBody` scrolls when the
  keyboard or a large text size leaves too little room; `DialogFooter` keeps the
  actions pinned below it.
  - **Keep it mounted and drive `visible`.** RN's `Modal` keeps its content on
    screen through the fade-out only while it stays in the tree (iOS renders it
    until the native dismiss lands), and unmounting a visible one can orphan its
    scrim on Android. A consumer whose caller clears the data as it closes holds
    the last value for the fade, as `InvitationAcceptanceModal` does.
  - **Content mounts on open**, so a form inside starts fresh with no `reset`.
  - `alertService` stays separate: it stacks alerts with its own animation.
- **`FormScreen`** is a screen with a form's chrome. The name is the only thing
  it shares with a modal.

## Spacing

One vertical rhythm, owned by whoever stacks the blocks and measured to what is
drawn. The tokens are `theme.layout`'s:

| Between                            | Token             | Owner                                                                 |
| ---------------------------------- | ----------------- | --------------------------------------------------------------------- |
| a header and the first content     | `pageTop` (16)    | `Screen`'s `leadIn`, `CollapsingHeroDetail`'s card                    |
| a page's sections                  | `sectionGap` (24) | `Screen` content, `DetailTemplate`, `CollapsingHeroDetail`            |
| blocks in a section, form or sheet | `stackGap` (16)   | `FormScreen` body, `Sheet` content, `DialogBody`, `DynamicFormFields` |
| a heading and its content          | `spacing.sm` (8)  | `SectionHeaderRow`; a field's label and control                       |
| list rows                          | `rowGap` (8)      | the row (`RowCard`): FlashList positions cells itself                 |
| fixed controls and a list's rows   | `stackGap` (16)   | `ListWithControls`, so it does not scroll away                        |

Three rules, each held by a test:

1. **No component carries an outer margin; the parent's `gap` spaces blocks**
   (`__tests__/ui/componentRootsCarryNoOuterMargin.test.ts`, every component in
   `src/`). A margin on a root adds to whatever sits beside it; that is how
   Pantry's header read 25, 14, 29 and 17 between four blocks. A feature
   container that stacks blocks itself takes `gap` with a token above. Inside
   a component, pad or `gap` its own children.
2. **Rows outside a virtualized list sit in a `RowGroup`**
   (`__tests__/ui/rowsOutsideListsAreGrouped.test.ts`). The group folds the last
   row's `rowGap` into the stack around it; a `gap` around rows would double it.
3. **Space is measured to what is drawn.** A touch target larger than its
   drawing is pulled by its slack, so it never takes room in the layout: a
   `TextLink` lays out at its text's height, a chip strip at its chips'
   (`chipTargetSlack`), bar actions on the gutter (`gutterTargetGeometry`), and
   an `IconButton` at its glyph or fill (`pulled`): a row's control takes the
   row's inset and slot gap, a heading's action leaves the heading its own
   height. A side beside another target stays whole (`pulled="start"` or
   `"end"`), as overhangs would overlap; a run of buttons keeps its targets
   whole and is pulled at its ends (`iconTargetSlack`). Inside a text field the
   border clips, so a control there keeps its target and its slack is the
   glyph's inset. `hitSlop` cannot stand in: a touch never reaches past the
   parent.

- **`leadIn={false}`** only where the first child brings its own lead-in: a tab
  strip, or a list that starts the page, whose content takes `pageTop` from
  `useScreenListInset` so its rows scroll up to the header.
- **Controls fixed above a list are `ListWithControls`**: search, filters and
  list-wide actions, stacked in the gutter. The gap to the rows is theirs, so
  the rows stop short of them while scrolling instead of passing flush under
  them. The list takes no lead-in: `useScreenListInset({ belowControls: true })`
  (`no-restricted-syntax` `listUnderControlsTakesLeadIn`), and a list with its
  own content style drops its top padding.
- **A zero-size child still takes a gap.** Render `null`, not an empty view; a
  `Sheet` or `Dialog` (portal or absolute) takes none.
- **Tokens only** (`sous-chef/no-raw-spacing`).

## Presenters: toasts, alerts and the screen

Core code asks; the mobile host presents. `toastService` and `alertService` are
core and have no React Native in them. A host registers what shows them:

- **Toasts:** `ToastProvider` registers itself through `_setToastDispatch` and
  pairs each outcome type with its haptic (success, error, warning; `info` is
  silent; `Toast.test.tsx`). No caller fires a haptic beside a toast
  (`no-restricted-syntax` `outcomeHapticBesideToast`).
- **An alert reports a failure or asks a question; news is a toast.** So one
  that only tells is trouble, and no rating request follows it soon. An alert
  offering a choice is a question, and a failure that offers one says so itself
  (`presentFailure`). `no-restricted-syntax` `alertCarriesNews` holds its copy
  to that.
- **Alerts:** `installNativePlatform` registers the OS alert at startup, so an
  alert raised before the app renders still shows. `AlertProvider` replaces it
  with the app's dialog once it mounts. A button whose action presents native UI
  (a scanner, the camera, a picker) sets `afterClose`, so the action runs once the
  dialog's modal has gone; on iOS it would otherwise be presented from that
  modal and stop responding.
- **Haptics:** a control's press feedback (the `light()` on press-in) belongs
  to the control. An action's own haptic (the `selection` of a toggle, the
  `warning` of a delete or clear) is fired by the action, through the
  `haptics` port (`requirePlatform('haptics')`). Every entry point that runs
  the action (the checkbox, a swipe, its accessibility action, store mode, a
  tutorial step) then gives the same feedback without firing any itself.
- **Navigation and focus:** a core hook navigates with `useNavigationIntents()`
  (`toRecipeDetail`, `goBack`, …) and runs focus work with
  `useScreenFocusEffect()`, both from `#platform/screen`. On mobile they are
  `useAppNavigation` and React Navigation's `useFocusEffect`
  (`src/hooks/navigation/screenHooks.ts`), called in the same screen, so their
  meaning is unchanged. A UI component keeps using `useAppNavigation` directly.

## The list row

Four shells compose one row — `BaseItemCard` (pantry), `ListItem` (shopping list,
meal plan), `ItemCard` and `RecipeCardView` — so the row lives in one place and
they read it.

- **Each row is its own card.** `RowCard` (`src/components/atoms/RowCard.tsx`)
  draws it: the fill, every corner rounded, the shadow (`theme.shadows.card`)
  and the `rowGap` below it. Its inner clip rounds whatever the row draws under
  itself (a swipe tray, a ripple); a clip on the card itself would cut its own
  shadow off. A grouped list puts each group's heading above its cards. The row
  itself is `rowSurface` (its fill) and `rowContent` (the slot layout inside
  it), in `src/styles/commonStyles.ts`, with no gap, radius, border or shadow of
  its own (`no-restricted-syntax` `rowPrimitiveDrawsCard`, `rowWrapperOrClip`
  and `rowCardDrawsNoCard`). Their steps are the named `theme.layout.row*`
  tokens (`rowInset`, `rowInsetHorizontal`, `rowSlotGap`, `rowTextGap`), so
  density scales them.
- **A row shows its photo or nothing** (`RowThumbnail` returns `null` without a
  `uri`). No placeholder tile and no stand-in picture (department, category or
  dish icon): the goal is a real photo for every item, and a generic one
  misrepresents it. Adding a photo belongs on the item's detail screen.
- **A row's status is its status line alone** (`StatusLine`): one coloured line
  under the title, with no border, tint or badge repeating it.
- **The whole row opens its detail.** No row shows a chevron.
- **A control in a row sits beside the row's press, never inside it.**
  `RowFrame` (`src/components/molecules/RowFrame.tsx`) lays a row out as a
  leading control (`ListItem`'s `checkboxElement`), the press surface, and the
  trailing controls (`trailingActions`); `rightElement` stays inside the press
  and holds nothing that presses. The press surface is one accessible element
  and, in a swipe row, RNGH's button: either swallows a control nested in it,
  for a tap and for a screen reader alike, so the control would never fire or
  be reached. A row's secondary actions that have no control of their own go
  to the surface as `accessibilityActions`, as a swipe row's actions do.
- **A swipe row is handed its press.** `SwipeableItem`'s child is a function of
  the press (`SwipeRowPress`), which the row passes to `ListItem` or
  `RowFrame` as `swipe`. Inside it, `GestureRowContext` makes `IconButton`
  press through RNGH, which a control inside a `Swipeable` needs.
- **Text** is `rowType` (`src/theme/foundations/type.ts`): `title` for the row's
  name and its trailing value, `subtitle` for everything supporting them. A shell
  names the role through `rowType`, never as a literal, so no screen can pick its
  own row title size.
- **A thumbnail carries no margin.** `rowContent`'s `gap` spaces every slot; a
  margin on top of it double-spaces the one slot that has it.
- **A skeleton row is a `RowCard` over the same primitives**, so a run of
  skeleton rows draws the same cards as the rows it stands in for, and its
  container adds no gap.
- **The skeleton owns the gutter exactly when the real list does.** A `RowCard`
  has no horizontal inset by design, because the list rendering the row owns
  it, so the answer depends on where the skeleton sits:
  - Nested inside the real list's padded `contentContainerStyle` (the pantry
    flap, absolute inside `ListHeaderComponent`), it inherits the inset and adds
    none.
  - A standalone sibling list overlaid on the real one (`SkeletonList` under the
    shopping tabs) is a second list and reproduces the gutter itself, or the
    whole skeleton sits flush against the screen edge.

## Search, sort and modes

- **A search field holds only the query** and its clear control. Every screen
  draws `SearchBar`, which always shows the magnifier, so the fields share one
  shape, height and icon. A screen
  action does not go inside the field: Pantry's "Select pantry" is in its header.
- **At most one control sits beside the field, and it sorts or filters the list
  below.** That control is `SearchBar`'s `accessory` (a `SearchBarAction`): a plain
  primary icon ending on the gutter, with an optional count `badge`. Its target
  is a whole box at the platform floor, and the bar reaches into the gutter by
  the glyph's slack so the box lies inside it (`gutterTargetGeometry`, as the
  gutter bars). Pantry's sorts (the `sort`
  glyph), and its label names the active sort. Recipes' filters by diet in name mode, and
  its badge counts the active filters. The shopping list and the add sheet have
  none, because scanning is in the tab's `+` menu.
- **Search runs on the keyboard's Search key.** No submit button sits beside
  the field.
- **A control that switches what a screen shows is `ModeTabs`**
  (`src/components/molecules/ModeTabs.tsx`): text tabs at their own width from
  the gutter, the chosen one underlined, each with its count when it has one.
  Shopping / Purchased and Recipes' By name / By ingredients use it. Controls
  for the view shown go in `trailing`, at the row's end, so they never take width
  from the tabs. A chip narrows a list and never switches modes, so Pantry's
  storage locations stay chips; a choice inside a form stays a
  `SegmentedControl`. `tabTestID` names each tab for tests and flows, and
  `onTabLayout` reports a tab's rect for a tutorial step.
- **A chip is `Chip`; a row of them is `ChipScrollRow`.** Every filter strip
  uses them: Pantry's locations, the notification categories, the store-mode
  aisles and Saved Recipes' folder and tag filters. A chip's `count` sits in a
  surface badge, so a label such as "Freezer 2" never runs into its number. A
  chip never takes a per-item colour or drawing: a location's colour fails
  contrast under white text on half its swatches, and the storage drawings are
  faint at chip size, so both stay on the location's card. A filtered list hides
  what describes the whole pantry, such as the stock-check banner.
- **A count badge is the only sign a control is active.** The control itself
  does not change when active; a fill in the badge's colour would swallow it.
- **An icon `Ionicons` lacks is an app glyph.** `Icon` draws the SVGs in
  `src/assets/icons/svg/glyphs/` by name, with the same `tone` and `size` as a
  font glyph, so no second icon font is installed for one shape. Each is listed
  with its source and licence in that folder's `NOTICE.md`.
- **A screen shows each count once.** Pantry's total appears only on its "All"
  chip. Its counts row shows the expired, expiring and running-low counts,
  each hidden at zero, and nothing else.

## Unistyles

- **`StyleSheet.create(theme => …)`** pushes theme changes straight to native
  through the C++ ShadowTree, with no React re-render — as long as theme reads
  happen inside the factory. `const variantStyles = styles.useVariants({ … })`
  carries runtime flags instead of conditional theme reads, and the variants are
  read from what it returns: the sheet ignores them. One element takes one `styles.*` entry,
  merged with a caller style as `style={[styles.x, callerStyle]}`: Unistyles 3
  styles are proxies, and two of them spread through reanimated's
  `StyleSheet.flatten()` lose their native binding
  ([`combinedUnistyles`](rules/restricted-syntax.md)).
- **`withUnistyles(Component)`** wraps a third-party component taking
  theme-derived props, so only the wrapper re-renders on a theme tick. Shared
  wrappers live in `src/components/atoms/themedComponents.tsx`
  (`ThemedTextInput`, `ThemedActivityIndicator`,
  `OnPrimaryActivityIndicator`, …); a new one goes there, not in a feature file.
  Switches use `BaseSwitch` (`src/components/atoms/BaseSwitch.tsx`); themed icon
  colours use `<Icon tone="X" />` (`src/components/atoms/Icon.tsx`), and the glyph
  package itself is an import ban.
- **A node reanimated animates takes no themed Unistyles style**
  ([`sous-chef/animated-node-takes-no-themed-style`](rules/animated-node-takes-no-themed-style.md)).
  After a theme change, the next React commit puts the old values back at and
  under a Reanimated view, while a `useAnimatedStyle` over `useAnimatedTheme()`
  follows every change.
  A Reanimated container with a scroll-driven style and themed descendants
  renders `<ThemeEpochSentinel />`, which re-keys on each theme commit so React
  rebuilds the container from current nodes (`CollapsingHeroDetail`'s hero and
  scroll view).
  The node's static key keeps only structure. Themed values go in a
  `useAnimatedStyle` of their own that reads only `useAnimatedTheme()`, which
  re-runs on a theme change and never per frame (`Toast`, `AlertProvider`,
  `FloatingTabBar`). Or they sit on a non-animated parent (the list rows'
  `RowCard`).
- **The animated theme is `useAnimatedTheme` from `#hooks/ui/useAnimatedTheme`**
  (`no-restricted-imports`). Unistyles' own hook stops listening while a paused
  screen is hidden and never reads the theme again, so the app's reads it when
  the screen is shown (`useAnimatedTheme.test.tsx`).
- **Never wrap a `Pressable`, RN's or RNGH's, with `withUnistyles`.** The
  wrapper copies a function-style `style={({ pressed }) => [...]}` into `{}`,
  which upstream holds by design. RN's `Pressable` needs no wrapper: the Metro
  integration swaps in Unistyles' own, which runs the function. Unistyles'
  guide suggests `withUnistyles(GHPressable)` for RNGH's, which drops the same
  style.
- **`useUnistyles()` is for runtime metadata** (`rt.colorScheme`, `rt.themeName`,
  `rt.insets`). Reading `theme.*` through it re-renders the whole component on
  every theme change. The deliberate exceptions are each a cross-library
  hand-off:
  - `useTheme` / `ThemedStatusBar`;
  - `RootNavigator.Navigation`, which builds React Navigation's `Theme`;
  - `TrendLineChart` and `SpotlightCoachMark`, which pass colours into Skia
    draw calls;
  - `BreakdownPieChart`, which hands colours to the chart library as data;
  - `RecipeMain`, `RecipeSearchInput` and `SortableShoppingList`, which put
    theme colours into data structures.
  - `EdgeFade`, which passes colours into SVG gradient stops;
  - `SearchBar`, which offsets a measured rect by `theme.spacing.sm` in JS.
  - `FilteredPantryItems`' loading skeleton, which counts a screenful of rows
    from `theme.spacing` and `theme.type` in JS.
- **Unistyles runs through its Metro integration** (`withUnistylesConfig`,
  outermost in `metro.config.js`), with no Babel plugin, so it has no order
  against the React Compiler. A StyleSheet records its dependencies at runtime,
  and `useVariants` returns a new object per call, so the compiler cannot freeze
  a read from it. A bare call selects nothing
  (`sous-chef/use-variants-return-is-read`).
- **A host that mounts its children later than they were created needs no
  theme wrapper.** A parent that outlives a theme change can hand a sheet,
  `Modal` or expanded section elements the compiler kept with the old theme's
  styles; Unistyles draws them in the current theme when they mount.
  A `ScopedTheme` pins a FIXED theme and its readers ignore theme events, so it
  is never a way to follow the current one.

## Typography roles

- **The eleven roles** live in `src/theme/foundations/type.ts`: `display`,
  `title`, `subheading`, `heading`, `body`, `bodyStrong`, `caption`, `label`,
  `footnote`, `footnoteStrong`, `error`. Each carries size, weight, leading and
  tracking together, and only those.
- **Colour is `tone`'s job**, so `role="error"` pairs with `tone="error"`. A role
  that carried a colour would decide it where the caller cannot see.
- **Error copy sets at the `error` role, whatever the text around it uses** — a
  field message, a failure line, a "not found" fallback, in the kit as in a
  feature. A red element that is not error copy (a destructive action's label, a
  required asterisk, an expired status, an error state's heading) is
  `tone="danger"` with its own role. `sous-chef/text-needs-role` holds both pairings.
- **An element that cannot take the prop** (a `TextInput`, a shared style module)
  spreads `...theme.type.<role>`.
- **`role` shadows RN's ARIA-style `role`**; this tree spells the accessibility
  role `accessibilityRole`.
- **`size`, `weight` and `lineHeight` are kit-only escape hatches** on `Text` — a
  breakpoint-mapped label, a 13px inset header. Outside `src/components/**` they
  are a second definition of a role that exists.
- **A stylesheet setting type properties itself** is the exception: a responsive
  size map, a 10px badge, a Skia draw call.
- **The font-scale ceiling is global.** The OS text size multiplies on top of the
  app's own 0.9–1.3 preference, which is already baked into the theme's numbers.
  So `theme.maxFontScaleMultiplier` is the remainder of `MAX_FONT_SCALE`, and the
  `Text` atom applies it. A per-element cap bounds only the OS half and leaves
  the product unbounded ([`maxFontSizeMultiplier`](rules/restricted-syntax.md)).

## Elevation & on-fill colour

- **The shadow ramp is per theme.** The geometry is shared and the ink is not: a
  4%-black shadow is invisible on charcoal, so `darkShadows` keeps the offsets
  and deepens the opacity.
- **`src/theme/foundations/shadows.ts` is the only place a `boxShadow` geometry is
  written.** A call site spreads a step (`...theme.shadows.md`). The exceptions
  are shadows whose COLOUR is the point, which no neutral step can express:
  - the FAB's brand glow;
  - the scanner's scan-line glow;
  - `commonStyles.shadow`'s primary tint.
- **Text or an icon on a fill reads that fill's `on*` token**, because the fill is
  user-overridable and the foreground follows its luminance. `onScrim` is the
  role for a ground the theme does NOT paint — over a photo, a camera preview, a
  dark overlay — and it stays light in both appearances. There is no
  `colors.white`.
- **The brand has three roles.**

  - **`primary`** is the fill, and `onPrimary` is what sits on it.
  - **`primaryText`** is the brand as text or an icon: the `accent` tone, `Icon`'s `primary` tone, and a link.
  - **`primaryLight`** is the tint, and `onPrimaryLight` is its content.

  A brand-coloured foreground reads `primaryText`, never `primary`, and a tint reads `primaryLight`, never `primary + 'NN'`. The roles let a picked brand and High Contrast lift a foreground to AA without changing the fill.

- **The default brand orange sits below AA by decision.** Its text on the page reads 2.35:1 and white on it 2.58:1. Each such pairing is listed where a contrast test reads it: `toneContrast.test.ts` `BELOW_AA_BY_DECISION`, `onColor.test.ts`, and `onFillTextUsesItsToken.test.ts`. High Contrast maps the default brand to `brand[700]` (`applyAppearance.ts`), and `applyAppearance.test.ts` holds every brand pairing at AA there.
- **`sous-chef/on-fill-text-uses-its-token`** catches the two per-file shapes: a
  raw white literal, and an `on*` token over a fill it does not name.
  **`__tests__/ui/onFillTextUsesItsToken.test.ts`** keeps what needs more than
  one file — a shared fill overridden locally — and the contrast maths.
- **`appThemes` in `src/theme/unistyles.ts` types each theme as the other**, so
  a token one lacks fails to compile; `foundations.test.ts` keeps that motion is
  one object. A token defined in one theme only is invisible until someone
  switches appearance, and then the style silently drops.

## Motion

- **Where the tokens live:** durations and springs in
  `src/theme/foundations/motion.ts`, the curves (Reanimated's) in
  `src/theme/motion.ts`, which composes all of them. Read as
  `theme.motion.timing.FAST` in a stylesheet and as `motion.timing.FAST` from
  `#theme/motion` elsewhere.
- **The scale stops at 300 ms.** A longer number is a loop's own period — a
  1500 ms shimmer, a 1200 ms bob — and stays a literal at its call site rather
  than becoming a token only one animation uses.
- **Reduce motion needs no branch.** Reanimated collapses `withTiming`,
  `withSpring`, `withRepeat` and the entering/exiting builders under the OS
  setting with no config, so the theme carries no zeroed motion twin
  (`reanimatedReduceMotion.library.test.ts`).
- **`useMotionEnabled()`** (`src/hooks/animations/useMotionEnabled.ts`) is the
  one `useReducedMotion` read. It is only for what a zero duration cannot stop:
  a loop's resting state, an ambient illustration.

## Pressable & gestures

- **Pick the `Pressable` by gesture system.** The default is `Pressable` from
  `#components/atoms/themedComponents`: RN's Pressable re-exported, which
  Unistyles binds to the ShadowTree, so function-style styles and theme switches
  work with no wrapper. RN's Pressable does not take part in
  RNGH's gesture system. So inside a `Swipeable`, a
  `GestureDetector`/`Gesture.X` chain, or `RectButton`-style coordination, the
  control imports `Pressable` from `react-native-gesture-handler`.
- **Pick the `ScrollView` by what is inside it.** RNGH's `ScrollView` is only for
  a container with RNGH gesture components inside it; plain forms and settings
  screens use RN's.
- **A swipeable row sits in an RNGH scrollable host.** RNGH cancels a row's
  pending v3 gesture when a native scrollable takes the touch, so a drifting
  scroll no longer opens rows and a fling-stopping tap no longer presses one,
  over either host. The RNGH host stays because RNGH's refresh control needs it
  and the measurement covers one list outside a pager. Probe:
  `rnghNestedScroll.library.test.ts`. Never pass `minDistance` beside
  `activeOffsetX` (`validatePanConfig` throws), and `dragOffsetFromRight` throws
  in `__DEV__` unless non-positive.
- **Every FlashList must decide its scroll host.**
  `sous-chef/flashlist-declares-scroll-component` makes every FlashList
  declare a `renderScrollComponent` — RNGH's, or gorhom's
  `BottomSheetScrollable` inside a sheet — or sit on an allowlist with a reason.
  It derives its file list from the tree, so a new list cannot skip the decision.
- **The refresh control must match the host.** RNGH's `ScrollView` hands its
  scroll gesture to the control as
  `cloneElement(refreshControl, { block: scrollGesture })`. Only a control built
  by `createNativeWrapper` (RNGH's own, which `ThemedRefreshControl` wraps) routes
  `block` into `useNativeGesture`; RN's control takes the prop and drops it.
  Given only `onRefresh`, FlashList builds RN's control itself
  (`useSecondaryProps.tsx`, `else if (onRefresh)`), so you get the wrong control
  without ever naming one. On the shopping list that control leaves an indicator
  hanging mid-list until it is pushed back up by hand. The mismatch in the other
  direction — RNGH's control in a plain RN scrollable — throws, so that host takes
  `PlainScrollRefreshControl`. The `withUnistyles` wrapper is transparent to
  either, since the gesture crosses by reference
  (`withUnistylesPropPassthrough.library.test.ts`).
- **A tab root's chrome sits above its list, never inside it.** The spinner
  drops from the scroll view's top edge and everything inside moves with the
  pull, so the header, search and filter tabs stay out of `ListHeaderComponent`;
  on every tab the spinner appears below still chrome. Pantry's test holds it
  (`keeps the header, search and tabs outside the refreshable list`).
- **The rule is about the host, not about FlashList.** A standalone RNGH scroller
  offering pull-to-refresh renders `SwipeAwareScrollComponent` too, never a
  hand-rolled RNGH `<ScrollView>`. The mechanism:

  1. RN turns `nestedScrollEnabled` on under a `refreshControl`
     (facebook/react-native#55189).
  2. That lets RNGH's `SwipeRefreshLayoutHook` fail the handler mid-pull.
  3. androidx ignores the ACTION_CANCEL that follows, so the Android spinner parks
     where the finger stopped. Only a pull past the trigger retracts it.

  `SwipeAwareScrollComponent` forces `nestedScrollEnabled={false}`. A hand-rolled
  host never reaches that shared prop, which is why the park reproduces on the
  meal plan and on no FlashList. The same test guards it.

- **Dropping the override is unmeasured.** RNGH ≥3.3.0 carries an upstream fix
  (`ScrollViewHook.shouldStopNestedScroll`, which gives androidx
  `onStopNestedScroll` → `finishSpinner()`), so removing the override is a live
  candidate. A synthetic hesitant pull does not reproduce the park even on 3.2.1,
  so only a real-finger A/B can settle it. Until one does, the override stays
  (`rnghNestedScroll.library.test.ts`).

## Bottom sheets

- **`BottomSheetModal`, never inline `BottomSheet`.** An inline sheet's backdrop
  conflicts with the global backdrop below.
  `useStandardBottomSheet` (`src/hooks/ui/useStandardBottomSheet.tsx`) drives it
  with a `visible` boolean and `onDismiss`; `present()`/`dismiss()` are called
  only inside the hook's own effects. It re-exports `BottomSheetModal`
  theme-wrapped, composes the backdrop claim into `modalProps.onChange`, and
  supplies the `animatedIndex` the backdrop's opacity follows — which is why
  neither may be overridden after the spread. `dismiss()` on a modal that was
  never presented wedges it closed for the session; the hook guards that and a
  raw ref does not.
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
- **A tip shown unasked waits for a clear screen; a guide the user started
  does not.** `useTutorialSequence` pauses an unprompted tour on any backdrop
  claim (`useOverlayBackdropPresence()`), the keyboard and the app leaving the
  foreground, and allows one unprompted tour a session (`tutorialSession`), none
  in the session onboarding finished. A sequence passing `startedByUser` (the
  Getting started card) pauses only on its caller's `isPaused` (focus,
  `isOverlayOpen`), since it opens sheets of its own, and runs with Show
  tutorials off. Not now puts a tour away until the next session; End marks
  every step shown.
- **Inputs in a sheet resolve to `BottomSheetTextInput`.** A plain RN `TextInput`
  leaves the sheet blind to the keyboard, and `BottomSheetTextInput` throws
  outside a sheet. `ThemedTextInput` picks one by asking gorhom where it renders
  (`useInBottomSheet`, over `useBottomSheetInternal(true)`), so every kit input,
  search field and counter is right in any sheet mode with no prop, and one ref
  reaches the input either way. A text input is only ever `ThemedTextInput`:
  gorhom's keyboard handling waits on its own input's focus, and that input
  throws outside a sheet, so `useInBottomSheet` reads gorhom's internal context
  (`useBottomSheetInternal(true)`, `null` outside a sheet) to pick one.
  In a sheet its `autoFocus` waits for the sheet to stop moving, once: a field
  focused while the sheet slides in is measured under the keyboard and scrolled
  out of view.
- **A form sheet names no stops; it sizes to its content** (`SheetProps` in
  `src/components/templates/Sheet.tsx`).
  gorhom's `interactive` lift raises it whole above the keyboard, and once the
  content passes what is left above the keyboard gorhom shrinks the content area
  to fit. Its scroll view is plain: a keyboard-aware one scrolls by the field's
  position measured before gorhom moves the sheet, and overshoots by the move.
  Measured on the Pixel 7 emulator with the real keyboard (2026-11-30): Adjust
  Quantity, the barcode Add Item form's Description and its lowest field (SKU)
  all sat above the keyboard with the header in view; the lowest field sat flush
  on it, brought there by Android's own scroll-to-focus. iOS has no such scroll,
  so a field below what gorhom's shrink leaves visible is checked on iOS.
- **A sheet set to `extend` has one stop** (`SheetProps` in
  `src/components/templates/Sheet.tsx`): gorhom locks
  its content below its top stop, so from a lower one it moves the sheet and a
  keyboard-aware scroll overshoots by that move.
  `BottomSheetFormScrollView` is a gorhom-registered `KeyboardAwareScrollView`
  that also supplies the input context. The raw `BottomSheetKeyboardAwareScrollView` supplies the keyboard
  offset but not the input context, so its inputs would resolve to RN's; only
  `BottomSheetFormScrollView` may import it.
- **`bottomOffset` defaults to the density-scaled `theme.spacing.md`**, applied as
  a `withUnistyles` mapping in `BottomSheetKeyboardAwareScrollView` (sheets) and
  `ThemedKeyboardAwareScrollView` in `themedComponents.tsx` (scrolling pages).
  - Pass the prop only to override deliberately.
  - Never pass `undefined`: an explicit `undefined` overrides the mapping.
  - It measures from the input's bottom edge, not the caret its docstring
    names.
- **Never wrap a scrollable in `BottomSheetView`.** This covers `FlashList` via
  `useBottomSheetScrollableCreator`, `BottomSheetScrollView` and
  `BottomSheetFlatList`. `BottomSheetView` is absolutely positioned with no
  bottom or height, so the list is never height-bounded and cannot scroll.
  `Sheet`'s `list` mode is the plain `flex: 1` view it needs;
  `sous-chef/no-scrollable-in-bottom-sheet-view` guards it.

## Lists (FlashList v2)

- **`estimatedItemSize` does not exist** in FlashList 2.3.3's props, so passing it
  is a type error. No workalike replaces it.
- **A FlashList needs a height from its host.** Its root is `flex: 1`, so
  `flexBasis: 0`: it claims free space and contributes none. A container that
  sizes to its children therefore gives it zero height and no rows — silently,
  and invisibly to any test asserting on data or props. `FlatList` survives the
  same container because RN's `ScrollView` base style uses `flexBasis: auto`,
  which is why swapping one for the other empties a picker that worked. gorhom's
  `BottomSheetView` is the same trap from the other direction (absolute, no
  height). A bounded option set belongs in a scroll container that sizes to its
  content. `sous-chef/recycling-list-host-is-bounded` holds the rule.
- **`data` never comes from `useDeferredValue` or `startTransition`.** FlashList
  truncates its layout table during render and re-indexes cells only at commit.
  Only a transition render can be interrupted between the two, and a native
  `onLayout` landing in that gap is a production fatal
  (`index out of bounds, not enough layouts`). The mechanism, and the hooks that
  can defer internally, are in
  [`flashlist-layout-index-race.md`](flashlist-layout-index-race.md).
- **`perfCallbacks.CellRendererComponent` and `onCommitLayoutEffect`**, both
  (`no-restricted-syntax` `flashListHalfWired`). FlashList's own viewability is geometric and lags 250 ms, so the renderer is how
  blank cells are counted; the commit callback drives the `hasContentLayout`
  latch. The renderer is sampled per session, so `undefined` in an unsampled
  session is normal ([`flashlist-performance-analysis.md`](flashlist-performance-analysis.md)
  § Reading the instrumentation).
- **Skeleton release.** FlashList v2 holds every cell, sticky sentinel rows
  included, at `opacity: 0` until its progressive first layout commits. "Data
  ready" therefore precedes "rows visible" by 300 ms+ on a mid-range device, and a
  release on a loading flag exposes a header-only blank frame. `onLoad` cannot
  stand in for the latch: it fires once per mount, and a sentinel-only skeleton
  layout consumes it: FlashList v2 holds every cell at `opacity: 0` until
  `commitLayout()`, and only `onCommitLayoutEffect` re-fires after each settled
  layout.
- **The cover exists from the list's first commit.** A cover whose mount waits on
  a post-commit state update (an `onLayout` measurement, a deferred flag) is
  starved behind the row-mount storm it exists to hide. That is why the pantry's
  cover renders in the same pass as its list, as an absolute earlier sibling
  the cells paint over (`PantryListSkeletonOverlay.tsx`).
- **A settled empty list releases on `rowCount: 0`, not on a commit.** For data
  that goes empty to empty, FlashList commits once. That commit lands while the
  skeletons are still up, and the placeholder guard discards it — so a list
  waiting on a commit, with no rows to reveal, waits forever.
- **`InteractionManager` is gone from React Native** (reading it throws in a
  development build). Defer non-urgent work with `requestIdleCallback`.

## Autocomplete & dropdowns

- **`useAutocompleteSearch`** (`src/features/catalog/hooks/useAutocompleteSearch.ts`)
  backs every autocomplete hook.
- **`localFirst`** short-circuits the network on a local match, which is safe only
  when the warmed cache is complete for the dataset. The decision rule:

  - A complete reference set gets `localFirst: true` (units).
  - A bounded slice of a larger catalog gets `localFirst: !isOnline` (stores,
    brands and categories warm ~100 rows; items keep a seen-items LRU).

  Current assignments: `grep -rn "localFirst" src/features/catalog/hooks`.

- **Stale results are handled centrally** by the `lastFiredTerm` guard; a
  consumer hook implements no relevance check of its own.
- **Inline or modal picker inside a sheet: pick by result set, not by host.**
  `InlineAutocomplete` caps at 6 suggestions, so inline suits a set the user
  narrows by typing; a catalog needing its own search gets the modal picker.
- **A stacked picker sets `stackBehavior="push"`.** gorhom's default `'switch'`
  minimizes the host, which reads as a crash. Where it can, the picker also takes
  a snap point taller than its host; `snapPoint` is a prop, overridden per call
  site.
- **`DropdownStack`** (`src/components/atoms/DropdownStack.tsx`) exists because RN
  `zIndex` orders siblings only and Android view flattening prunes layout-only
  wrappers. A missed level in a hand-rolled chain paints the dropdown UNDER later
  inputs — on device only, invisible to typecheck, lint and Jest.

## Row actions

- **The `SwipeAction` shape.** `SwipeAction`
  (`src/components/organisms/SwipeableItem/types.ts`) is
  `{ key, icon, labelKey, onPress, testID?, haptic?, removesRow? }`. The same
  descriptors flow through `BaseItemCard`, `ItemCard` and `ItemList`.
- **`key` doubles as the accessibility action name**, so a swipe action and its
  VoiceOver/TalkBack equivalent cannot drift apart.
- **The testID** defaults to `kitTestIDs.swipeAction(testIDPrefix, key)`, which is
  `${testIDPrefix}-${key}`.
- **Universal and domain verbs.** Edit and delete are the only universal verbs,
  with builders in `SwipeableItem/commonActions.ts`. A domain-flavoured action
  belongs to its feature (`src/features/pantry/components/pantrySwipeActions.ts`).
- **`removesRow: true`** tells the row renderer (`ItemCard`, `SortableItem`) to
  slide the row out, then hands the action to the list (`onRemoveRow`), which
  runs it through `useRowReflow` so the rows below slide up into the gap.
  `SwipeableItem` ignores it, since the swipe organism has no opinion about the
  list around it.
- **A FlashList that removes rows reflows through `useRowReflow`**
  (`src/hooks/animations/useRowReflow.ts`): `removeRow(commit)` for the
  removal, `RowReflowContext.Provider value={reflowing}` around the list, and
  the hook's `onScrollBeginDrag` (it wraps the list's own) on the FlashList.
  The cell renderer then animates
  each cell's `top` with a CSS transition — attached one commit BEFORE the
  removal (in the same commit it animates nothing) and detached on drag (while
  attached, every recycled cell animates across the viewport). FlashList's
  `prepareForLayoutAnimationRender()` only turns recycling off for one commit;
  it animates nothing on its own.

## Dynamic forms

- **`DynamicFormFields` renders a `component` NAME through a registry**, not a
  closed union.
- **The app supplies the registry once**, at the composition root:
  `FieldRendererProvider` in `App.tsx`, fed by
  `src/features/catalog/ui/catalogFieldRenderers.tsx`.
- **Field-specific callbacks travel in the field's `props` bag**, which the form
  forwards without reading.
- **`ownsErrorDisplay`** is set by an entry that renders its own validation
  message.

## Forms & validation

- **A field error goes on the field.** A modal alert covers the form and has to be
  dismissed before the field can be corrected. Once dismissed, it does not say
  which field it meant — or, in a paged sheet, which page. Alerts remain correct
  for SUBMISSION failures (a server refusal, a network throw), which are not a
  field the user can edit.
- **The form's shape.**
  - A yup schema sits next to the form, resolved through `yupResolver` on
    `useForm`.
  - Fields render through `Controller`, and Save goes through
    `handleSubmit(onValid, reportValidationErrors)`.
  - The submit hook does not validate: reaching it means the form is already
    valid. It takes the values it saves (`useListSettings`' `save`), never
    holds the fields.
  - Save is disabled only while saving, never for invalid input: pressed, it
    says on the field what is wrong.
- **The schema sits in a `*FormConfig.ts` beside its form**;
  `shoppingItemFormConfig.ts` is shared by the AddEditItem screen and the
  AddToShoppingList sheet.
- **Every `Controller` hands its input `field.ref`.** A failed submit focuses the
  first field in error, and the keyboard-aware scroller brings it into view, only
  through that ref. A kit input takes it as `ref` (`FormInput`, `FractionInput`,
  `FormTextArea`, `EditableCounter`, `BaseInput`), an inline autocomplete as
  `chaining.inputRef`; a `modal` autocomplete is a button and takes none
  (`__tests__/forms/controllersFocusTheirInput.test.ts`).
- **A cap a field is held to goes in the resolver's `context`** (what a stack
  holds, what a batch can give), never in a schema built per render. When the
  cap moves after a submit, `trigger` re-runs the field, so a shown message
  follows it (`ConsumePantryItemModal`, `RecordWastePantryItemModal`).
- **A form over data it reads** seeds `defaultValues` from the cached copy and
  passes the same object as `values`, with
  `resetOptions: { keepDirtyValues: true }`, so a later read restates every
  field the user has not touched (`PantryItemForm`, `PantrySettings`). A rule
  that judges a field against what it was seeded with reads that from the
  resolver's `context` (the edit form's amount).
- **A message that belongs to no field** (nothing answered) is a `root.*` error;
  a server refusal of one row is set on that row's field.
- **Schema messages resolve lazily** (`const msg = key => () => t(key)`, pattern
  in `src/utils/validation/common.ts`). A schema is built once at module scope,
  so an eagerly-resolved message freezes whichever language was active at
  import time. yup calls the function when the rule fails, which is after any
  language change.
- **A cross-field rule needs an explicit `trigger()`.**
  `setValue(field, v, { shouldValidate: true })` re-validates THAT field only:
  with a resolver, react-hook-form runs the whole schema but writes back only
  `errors[name]`. The all-or-nothing net-weight rule lives on the _unit_, while
  its inputs are the weight and the unit id. Without `trigger('netWeightUnit')`,
  typing a weight never raises the message and picking a unit never clears it.
- **Where a `Controller` owns the write**, the form has no `onChange` to hang the
  trigger on. It declares `rules={{ deps: ['otherField'] }}` instead
  (`FieldDef.deps` in `DynamicFormFields`), which react-hook-form turns into the
  same `trigger` call. Same concern, two spellings, picked by who writes the
  field.
- **A field a rule reads must live in the form.** A resolved autocomplete id kept
  in `useState` is invisible to the resolver, so its rule can never pass.
  `__tests__/forms/validationMessagesAreRendered.test.ts` derives the schema list
  from the tree.
- **A paged form maps field → page** (`FIELD_PAGE` in
  `addPantryItemFormConfig.ts`) and navigates before reporting, so the message is
  on screen rather than behind a tab the user has to find.
- **`dirtyFields` omits clean fields**, since react-hook-form never sets them
  `false`. Read it for truthiness (`if (dirtyFields.itemName)`), and assert
  `toBeUndefined()`, not `toBe(false)`.

## Quantities

- **`formatQuantityForDisplay`** (`src/utils/formatQuantity.ts`) renders a cooking
  fraction where one fits (`1/2`, `1/3`, `1/8`, `1 1/4`) and at most three
  decimals otherwise, since 1/8 is 0.125: 177.4412 reads `177.441`.
- **`formatQuantityForInput`** seeds an editable field. It writes a cooking
  fraction only where the fraction equals the value to three places (`0.33333334`
  → `1/3`, but `0.33` stays `0.33`), else the number rounded to three places in
  the device's decimal separator (`2,456` on a comma device). A `decimal-pad`
  field passes `notation: 'decimal'`, since its keypad has no `/`.
- **A deduction that reads as the whole stock is the whole stock**
  (`snapDeductionToCap`). A waste field seeded with 2.4566 shows `2.457`, which
  parses above the stock; it matches the stock in the seed's decimal or fraction
  form, or in the displayed form, so "use all of it" is never refused.
- **`QuantityDisplay`** maps the unit's `displayAsFraction` onto its
  `notation`. Only an explicit `displayAsFraction: false` — a unit nobody
  halves — opts out of fractions.
- **`quantityInput` is re-formatted, never shown verbatim.** It holds the user's
  own text ("1 1/4"), but the API echoes it back as a stringified float, so a
  1/3-cup recipe line comes back carrying `"0.33333334"`. Text no parser can read
  ("a pinch") is kept as written.
- **The fraction math lives in that one module.** A second fraction table would
  decide its own denominators and precision. fraction.js's float constructor
  runs a continued-fraction search that cost a quarter-second per row on a
  device; an integer pair (`new Fraction(Math.round(v * 1e6), 1e6)`) is exact
  and prints the same (`formatQuantity.test.ts`).
- **An editable field is seeded by the same function**, so a badge and its edit
  sheet cannot disagree. A decimal-only field (`PurchaseAmountSheet`, whose
  keypad has no `/`) seeds from `formatQuantity` instead.

## Money

- **Money is shown at its currency's `decimalPlaces`**, the precision the server
  stores it in, so iOS, Android and the admin show the same digits; Intl still
  places the symbol and separators for the locale. `useCurrencyDecimals` reads
  the device's currency rows (the reference data), retired currencies included,
  so a list cell needs no Apollo watcher. Until the first sync holds them, Intl's
  digits for the code apply.
- **Render code formats through `useMoney`** (a figure's own currency, else the
  account's) **or `useFormatCurrency`** (a known code; null shows a bare number).
  `formatCurrency` takes the precision as a required argument, so a call outside
  them states where its digits come from (a figure selecting
  `currency { decimalPlaces }`).

## Navigation

`inactiveBehavior` and the focus-gate recipe for a secondary consumer of another
tab's query are explained in [`architecture.md`](architecture.md) § Navigation:

- what `'pause'` destroys and re-runs on resume;
- why `Home` needs `'none'` for deep pushes;
- the background work `'none'` keeps alive;
- when to re-measure.

### The tab bar's `+`

A tab gives its `+` its add actions with `useTabBarAddMenu(actions)`. With two
or more the `+` opens `AddMenu` (`src/app/FloatingTabBar/`): labelled entries
above the `+`, which turns into the close control. One action runs on press;
one that cannot run dims the `+`, and the press shows its reason.

- **Per tab, not per focus.** A menu is keyed by the tab the hook finds at
  focus: the focused route of the nearest tab navigator. It is removed on
  unmount, and blur only closes it. The tab bar's active tab can lag a lazily
  mounted tab's first focus, so the menu never reads it.
- **Its own scrim.** `GlobalBackdrop` renders after the whole navigation tree,
  so a claim would paint over the `+`. The menu draws its own scrim at the
  bar's layer, ordered bar → scrim → entries → `+`, and handles Android back
  itself.
- **Disabled, never hidden.** An action that cannot run now carries a
  `disabledReason`, shown under its label.
- **Handlers are read at press.** A re-render with new closures registers
  nothing; a changed label, icon or reason re-registers.
