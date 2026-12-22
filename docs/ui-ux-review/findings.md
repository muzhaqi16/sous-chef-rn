# Findings from the Android walkthrough and source review

[Review overview](README.md) · [Proposed standards](standards.md) · [Work plan](plan.md)

**How to read the evidence.** “Observed” describes this APK and configuration. “Source” describes executable code or test assertions in the working tree. “Proposal” is the intervention to test. Treat likely causes as hypotheses until reproduced against the same build. No participants were observed.

**Reproduce the starting state.** Use a fresh test profile, English, standard app appearance and OS text, on a Pixel 9a Android API 36 emulator. Start from [the landing screen](evidence/landing.png), enter airplane mode, choose Continue without an account and confirm [local storage](evidence/local-profile.png). Skip [household size](evidence/household.png) and [dietary setup](evidence/dietary.png), then select Get Started. The [Today screen](evidence/today.png) shows My home, Weekly Groceries and four tasks. Feature flags, local data and account permissions may produce different paths. “Large text” below means the Argent Android preset `accessibility-extra-extra-extra-large`. The standard preset is `large`. No exact rendered multiplier is assumed.

## F1. The default colors make important actions hard to distinguish

**Measured.** The [reading and interaction targets](standards.md#3-establish-a-visual-hierarchy-that-can-reflow) apply to text and essential graphics on their actual backgrounds. The [brand configuration](../../src/config/appConfig.ts#L90) selects [orange 500](../../src/theme/foundations/colors.ts#L13) through [brand resolution](../../src/theme/foundations/brand.ts#L11). [Light](../../src/theme/themes.ts#L91) and [dark](../../src/theme/themes.ts#L222) share the same solid primary fill and white foreground. The [button fill](../../src/components/molecules/Button.tsx#L127) and [label](../../src/components/molecules/Button.tsx#L173), [plus glyph](../../src/app/FloatingTabBar/AddButton.tsx#L44), [tab text](../../src/app/FloatingTabBar/TabItem.tsx#L201), [tab icon mapping](../../src/components/atoms/Icon.tsx#L45) and [selected date](../../src/features/mealPlan/components/WeekStrip.tsx#L236) establish where the colors meet.

| Default foreground and background | Ratio | Implication under the proposed standard |
| --- | ---: | --- |
| White on `#F58234` | 2.585∶1 | Primary button text, the plus glyph and selected day text miss both thresholds. See [Plan](evidence/plan-saved.png). |
| `#F58234` on white | 2.585∶1 | Selected light tab text and icon on the solid bar are below target. |
| `#F58234` on `#F6F4F0` | 2.353∶1 | The ghost action on [entry](evidence/landing.png) is below target. |
| `#F58234` on `#FFEDD5` | 2.256∶1 | The light theme’s foreground on its own tint is below target. |
| `#F58234` on `#2C2B3C` | 5.353∶1 | Selected text on the solid dark bar passes. Preserve this pairing. |
| `#696459` on white | 5.886∶1 | Inactive tab text in the light theme passes. |

**Proposal.** Keep the orange identity. Test the existing near-black `#211E18` over orange for text and glyphs (6.430∶1), `#C2420C` as light-page action text (4.687∶1) and `#9A3412` on the pale tint (6.377∶1). The middle shade on the pale tint reaches only 4.493∶1. Do not round it up to pass. Where the fill boundary itself conveys the control or state, check it separately or add a contrasting outline. Exercise [overrides and high contrast](../../src/theme/applyAppearance.ts#L107) and all interaction states. Validate these trials before adopting a palette.

## F2. The floating controls lose a menu entry in landscape

| Portrait at large text | Same open menu after rotation |
| --- | --- |
| <img src="evidence/today-add-large.png" alt="Four Today actions with Add recipe first." width="195"> | <img src="evidence/today-add-landscape-large.png" alt="Only three actions remain. Add meal overlaps the status area." width="450"> |

**Observed.** Start with [four choices at standard size](evidence/today-add.png). Increase system text, open Today’s plus in portrait and rotate left. Add recipe disappears from the visible menu and the returned element tree. Add meal collides with the system indicators. Rotating back restores all four. The Recipes destination remains available. “Recipes” truncates to “Recipe…” on [portrait](evidence/today-large.png) and [landscape](evidence/today-landscape-large.png) tabs. Two attempts to open the menu directly in enlarged landscape produced no visible change. Retest direct activation separately.

**Source.** [AddMenu](../../src/app/FloatingTabBar/AddMenu.tsx#L91) reverses the entries in a [bottom-anchored view](../../src/app/FloatingTabBar/AddMenu.tsx#L158) without a scroll container or top bound. [FloatingTabBar](../../src/app/FloatingTabBar/FloatingTabBar.tsx#L345) uses the smallest room-to-label ratio for all labels. [TabItem](../../src/app/FloatingTabBar/TabItem.tsx#L126) renders one line and a button role on both platforms. [Labels default on](../../src/store/displayStore.ts#L59).

**Proposal.** Keep the compact menu only where all entries fit. Otherwise open a bounded, scrollable action sheet with a visible close control. Test a side rail or reflowed labels in short or wide windows. Preserve all five destinations, their names and selection. The installed bottom-tabs alpha uses a tab list, button on iOS, tab elsewhere and explicit selection in `src/views/BottomTabBar.tsx` and `BottomTabItem.tsx` within the package. Compare the custom bar with [the library’s events](https://reactnavigation.org/docs/8.x/bottom-tab-navigator/), including long press. Validate what is spoken before changing roles.

**Focus risk.** [HomeTabs](../../src/navigation/stacks/HomeTabs.tsx#L33) hides the screen subtree when Add is open. The bar is a separate sibling. The [menu](../../src/app/FloatingTabBar/AddMenu.tsx#L50) handles Android Back and requests focus on the lowest entry. The inspection tree still listed background controls. Test focus containment, reading order, first enabled item and return to the opener with TalkBack and VoiceOver. A debug tree cannot establish the spoken result.

## F3. The calendar leaves almost no room for meals

**Observed.** After saving the dinner in F10, use dark appearance and large text. Reopen Plan and rotate left. The [portrait view](evidence/plan-large-dark.png) offers horizontally scrollable days. In [landscape](evidence/plan-landscape-dark.png), the floating bar covers the lower calendar controls. The Android inspection tree reported the meal list starting at 91.2% of screen height with just 8.8% remaining. Only the top of Breakfast showed in the captured viewport. This measures only the initial layout. Scroll and focus traversal still need testing.

**Source.** [MealPlanDayView](../../src/features/mealPlan/components/MealPlanDayView.tsx#L47) places the calendar and toggle above the day list. [WeekStrip](../../src/features/mealPlan/components/WeekStrip.tsx#L186) supports horizontal scrolling. The [bottom clearance](../../src/constants/layout.ts#L38) cannot recover the height occupied by the fixed elements above it.

**Proposal.** When the remaining viewport cannot show a complete meal row and its actions, use a compact selected-date button opening the full calendar, or move the date controls into the scrolling list header. Keep the chosen date and plan through rotation. Require an unobstructed first meal, last meal and Add control, including with the month view expanded.

## F4. The last checkmark looks like an empty list

**Observed.** With large text, open Today → Add → Add to shopping list. Search for Milk, use manual entry and save the prefilled quantity of 1. In [the populated list](evidence/list-large.png), the Purchased count is cut at the edge of Clear. Check Milk. The [remaining-items screen](evidence/list-finished-large.png) now says “Your list is empty” and suggests starting a list. The tab bar covers most of the central Add Item button at this scroll position. After restoring standard text and reopening List, [the same message](evidence/list-finished.png) appears beside Purchased 1. [Purchased](evidence/purchased.png) still contains Milk. No loss of the purchase was observed.

**Source.** [ShoppingListTabs](../../src/features/shoppingList/components/ShoppingListTabs/ShoppingListTabs.tsx#L386) checks both collections for the overall empty state. [ShoppingTab](../../src/features/shoppingList/components/ShoppingListTabs/ShoppingTab.tsx#L73) distinguishes a search from a generic empty shopping subset, without a completion branch. The shared [ModeTabs](../../src/components/molecules/ModeTabs.tsx#L103) scroll horizontally beside [trailing actions](../../src/features/shoppingList/components/ShoppingListTabs/FilterTabBar.tsx#L42). [Clear](../../src/features/shoppingList/components/ShoppingListTabs/ShoppingListTabs.tsx#L233) changes scope with the active tab and already requests confirmation.

**Proposal.** Keep the current mode on the last check. Announce the change once and show “Everything is checked off” with “View purchased (1)”. Keep a way to uncheck and a secondary Add action. Reserve first-use copy for a truly empty list. Hide counts until known, distinguish a filtered subset and move bulk removal into a clearly named list action when space runs out. Retain confirmation and permission checks. Validate the affected count against the actual operation when searching or paginating.

## F5. A quick grocery entry leads to a long form

**Observed.** The [initial search sheet](evidence/list-search-large.png) on this empty local profile showed a title, a search field and a drag handle. There was no visible close button or manual action in that initial view. Typing Milk exposed a manual option. Selecting it preserved the name. [The next screen](evidence/list-manual-large.png) put Brand and Category before required Quantity. The header checkmark saved Milk with no unit. The two unit placeholders were truncated at large text.

**Source.** The [shared add sheet](../../src/features/catalog/ui/AddItemSheet/AddItemSheet.tsx#L252) has a search step and [passes the typed name](../../src/features/catalog/ui/AddItemSheet/AddItemSheet.tsx#L129). [ShoppingListDetailsStep](../../src/features/shoppingList/components/AddToShoppingListSheet/ShoppingListDetailsStep.tsx#L174) orders the fields. List’s [own Add menu](../../src/features/shoppingList/components/ShoppingListMainContent.tsx#L425) already has direct manual entry. The paths differ.

**Proposal.** Keep prefill and the direct manual path. Make Close and “Enter manually” visible in the initial search state. Put name and quantity together, allow an optional unit and use “Add to Weekly Groceries” where the destination is ambiguous. Test optional details collapsed by default against the current form, including for shoppers who routinely specify a brand. Preserve expanded fields and reopen a group with a validation error.

## F6. Putting purchases away requires a second quantity decision

**Observed.** Select the archive-shaped action beside Milk in Purchased. [Move to Pantry](evidence/move.png) carries over quantity 1. Unit is now required. A second Unit field belongs to “Each holds”. The default-on “Remove from shopping list” switch sits near the bottom, well below the header confirm action. Submitting with no unit kept the draft and showed [an inline correction](evidence/move-validation.png).

Typing [L](evidence/move-unit.png) showed an Australian tablespoon, bottle, bulb, centiliter and clove in the visible rows. Typing [Liter](evidence/move-liter.png) showed the exact match third, after centiliter and deciliter. Choosing liter, selecting Refrigerated and confirming left [both list counts at zero](evidence/list-after-move.png) and [Milk, 1 L in Pantry](evidence/pantry.png). The [item detail](evidence/pantry-detail.png) repeats 1 L three times and calls the storage location Fridge.

**Source.** The [transfer form](../../src/features/shoppingList/components/moveToPantry/MoveToPantryModal.tsx#L126) uses a [required unit rule](../../src/features/shoppingList/components/moveToPantry/moveToPantryFormConfig.ts#L70) and [defaults to removing the list item](../../src/features/shoppingList/components/moveToPantry/moveToPantryFormConfig.ts#L148). It [attempts to resolve typed units before validating](../../src/features/shoppingList/components/moveToPantry/useMoveToPantryForm.ts#L281). The [local fallback](../../src/features/catalog/hooks/useUnitAutocomplete.ts#L59) [filters in original order](../../src/hooks/search/useLocalSearch.ts#L39) with [substring matching](../../src/utils/searchUtils.ts#L14) and [slices the result](../../src/features/catalog/hooks/useAutocompleteSearch.ts#L154). This explains why an exact symbol may be hard to find. Online ranking was not tested.

**Proposal.** Show the destination, quantity, stock unit and “Remove from Weekly Groceries” together before confirming. Treat package size as a separate optional concept. Rank exact supported symbols and localized names first, then prefixes and broader matches. Retain valid free typing and never silently convert ambiguous entries. Show the resulting amount once prominently in [Pantry detail](../../src/features/pantry/screens/PantryItemDetail.tsx#L198). Use one storage term and keep secondary history distinct.

**Touch and focus risk.** [Inline rows](../../src/features/catalog/components/InlineAutocomplete.tsx#L253) have no minimum in their suggestion style. The [unit result](../../src/features/catalog/components/AutocompleteField/AutocompleteRow.tsx#L88) with a single 24-unit line and two 8-unit insets suggests roughly 40 units before native text metrics. The Android tree also reported a clipped [per-item move icon](../../src/features/shoppingList/components/SortableShoppingList/SortableItem.tsx#L208) and a [quantity input](../../src/components/molecules/FractionInput.tsx#L75) named only “1”, while Unit included its error. Verify actual hit regions, announced field names, suggestion traversal and error recovery on devices. A small drawing or one tree dump cannot prove the effective size or speech.

## F7. The checklist marks a different milestone from its label

**Observed.** “Shop from your list” stayed unchecked after the purchase. Moving Milk to Pantry changed Today from [0 of 4](evidence/today.png) to [2 of 4](evidence/today-after-move.png). Stock and Shop were now checked.

**Source.** [useGettingStarted](../../src/features/today/hooks/useGettingStarted.ts#L89) looks at pantry count for Stock and [list.movedToPantry](../../src/features/today/hooks/useGettingStarted.ts#L125) for Shop. The [transfer emits that event](../../src/features/shoppingList/hooks/useMoveToPantry.ts#L83). [GettingStartedCard](../../src/features/today/components/GettingStartedCard.tsx#L93) nests a Start button inside a button for the same action. The tree included both.

**Proposal.** First test “Move a purchase to your pantry” against the current wording, retaining the completion event. If the intended milestone is checking off a purchase, decide how that affects historical progress and permissions before changing the event. Present one clear action per task row and a noninteractive completion indicator. Make the guide optional and reachable later.

## F8. Household choices advance differently

**Observed.** Skipping both [household size](evidence/household.png) and [dietary setup](evidence/dietary.png) worked. The selection paths below come from source review.

**Source.** All three household answers use [radio controls](../../src/components/molecules/RadioRow.tsx#L30). [One or two people](../../src/features/onboarding/screens/HouseholdStepScreen.tsx#L138) call [save and advance](../../src/features/onboarding/screens/HouseholdStepScreen.tsx#L56). The family answer reveals a stepper and [a Continue action](../../src/features/onboarding/screens/HouseholdStepScreen.tsx#L69). [Dietary setup](../../src/features/onboarding/screens/DietaryStepScreen.tsx#L120) also has explicit progression.

**Proposal.** Test selecting any household size and then pressing Continue. Keep the value on Back and leave Skip available. Compare accidental advances, corrections and time with a quicker version that clearly signals navigation before selection. [WCAG’s guidance about changes on input](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html) provides a useful analogy for predictable behavior.

## F9. Account creation gets priority over personal recipes

**Observed.** In [Recipes](evidence/recipes.png), search and filters are prominent. “This needs an account” explains the limitation on recipe search and says personal recipes are available. The visible call to action is “Create an account”. The upper-right compose icon actually opened [My Recipes](evidence/my-recipes.png), with a personal search and “Create Recipe”. An account was unnecessary to reach that screen. Creating and reopening a recipe still needs a test.

**Source.** [RecipeMain](../../src/features/recipes/screens/RecipeMain.tsx#L142) distinguishes account availability, registers [a manual creation action](../../src/features/recipes/screens/RecipeMain.tsx#L216) with any capture options and provides [named header actions](../../src/features/recipes/screens/RecipeMain.tsx#L286) for saved and personal recipes. The [discovery state](../../src/features/recipes/screens/RecipeMain.tsx#L422) uses a [shared account prompt](../../src/components/organisms/NeedsAccountState.tsx#L31) with one action.

**Proposal.** On a local profile, put “My recipes” and “Write a recipe” in view. Label the search scope and explain the account requirement where someone chooses catalog search. Keep Saved distinct from authored recipes. Test whether people can find their own work again and explain what an account adds. Preserve existing permissions and test with capture options both available and absent.

## F10. Adding one dinner takes a detour through plan setup

**Observed.** Without a plan, Today → Add → Add meal led to [the prerequisite message](evidence/plan-add.png). Tapping the faded plus on [Plan](evidence/plan.png) also produced “Create a meal plan first, then add meals to it.” The inspection tree reported that button as disabled. The screen offered planning dinners, creating a first plan and using a template.

Choosing “Plan my dinners” with seven nights, two people and no time restriction left [all seven nights open](evidence/dinners.png) with both save actions dimmed. “Pick a dinner” showed [No recipes yet](evidence/pick-dinner.png). The placeholder mentions a custom meal. Only after typing Soup did [the action to add it](evidence/dinner-custom.png) appear. It worked. “Add to plan only” produced [Soup for two on Monday, December 21](evidence/plan-saved.png).

**Source.** [Today](../../src/features/today/screens/TodayMain.tsx#L113) forwards the intent. The [receiving tab](../../src/hooks/navigation/useTabBarAddMenu.ts#L48) and [plus handler](../../src/app/FloatingTabBar/FloatingTabBar.tsx#L103) can show a toast. [AddButton](../../src/app/FloatingTabBar/AddButton.tsx#L27) reports disabled while retaining a press handler. [Plan](../../src/features/mealPlan/screens/MealPlanMain.tsx#L226) distinguishes empty, restricted, unavailable and pending. [The planner](../../src/features/mealPlan/screens/WeekPlannerScreen.tsx#L101) [disables both actions](../../src/features/mealPlan/screens/WeekPlannerScreen.tsx#L140) for an entirely open week. [The meal sheet](../../src/features/mealPlan/components/AddMealSheet.tsx#L280) only exposes custom creation for a nonempty query.

**Proposal.** Offer a named “Create a plan to add a meal” path when creation is allowed. Carry the chosen day and meal through setup, resume once, and clear the request on cancel or household change. Keep unavailable controls inert and explain why beside the next valid action. Show “Add a custom meal” before typing. Give each repeated “Pick a dinner” control the date in its accessible name. Keep weekly planning and optional list generation distinct from adding one meal.

## Verification details

**Build and device.** The walkthrough used the existing `android/app/build/outputs/apk/localRelease/app-x86_64-localRelease.apk`. The file at that path changed after the walkthrough. Record the artifact hash, build number and source revision together on the next run. Screenshots are reduced-size captures from Argent. Use device measurements for hit areas. Tests started in light appearance, included large text and ended with a dark Plan view. The emulator offered a floating handwriting keyboard. Repeat with standard docked keyboards. Changing text size returned the app to Today during the session. Draft preservation remains unverified. The element tree supports inspection of names, states and bounds. It cannot establish what a screen reader speaks.

**Contrast method.** I calculated the ratios with Node using [WCAG relative luminance](https://www.w3.org/TR/WCAG22/#dfn-relative-luminance) and [contrast ratio](https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio). Divide each 8-bit sRGB channel by 255. For values up to 0.04045 divide by 12.92, otherwise use `((value + 0.055) / 1.055) ** 2.4`. Combine linear channels as `0.2126 R + 0.7152 G + 0.0722 B`. Divide the lighter luminance plus 0.05 by the darker plus 0.05. Compare before rounding. F1 uses opaque source values. Measure translucent composites, pressed states and glass surfaces separately.

**Existing tests.** Nine suites and 78 tests passed in the working tree. The second run disabled the [configured forced exit](../../jest.config.js#L166) and completed with open-handle detection. Reproduce from the repository root with installed dependencies.

```sh
node node_modules/jest/bin/jest.js --runInBand --watchman=false --no-cache --coverage=false \
  --reporters=default --forceExit=false --detectOpenHandles --runTestsByPath \
  src/theme/__tests__/onColor.test.ts \
  src/theme/__tests__/toneContrast.test.ts \
  src/theme/__tests__/navigationContrast.test.ts \
  src/app/FloatingTabBar/__tests__/AddButton.test.tsx \
  src/app/FloatingTabBar/__tests__/AddMenu.test.tsx \
  src/app/FloatingTabBar/__tests__/TabItem.test.tsx \
  src/features/today/hooks/__tests__/useGettingStarted.test.ts \
  src/features/mealPlan/components/__tests__/AddMealSheet.test.tsx \
  src/features/shoppingList/components/ShoppingListTabs/__tests__/FilterTabBar.test.tsx
```

| What passes | What still needs a check |
| --- | --- |
| [onColor](../../src/theme/__tests__/onColor.test.ts#L82) requires white on the default primary and contrast below 4.5. [Tone tests](../../src/theme/__tests__/toneContrast.test.ts#L56) exclude light accent and text on the light primary tint. [Navigation tests](../../src/theme/__tests__/navigationContrast.test.ts#L20) check unselected glyphs. | Test rendered foreground and background pairs for default and custom themes, including selected labels and icons. Change assertions that preserve the shortfall in the same change as the fix. |
| [AddButton](../../src/app/FloatingTabBar/__tests__/AddButton.test.tsx#L20) requires disabled semantics and a working press handler. [TabItem](../../src/app/FloatingTabBar/__tests__/TabItem.test.tsx#L27) checks a single line. [AddMenu](../../src/app/FloatingTabBar/__tests__/AddMenu.test.tsx#L49) checks that actions render. | Agree on the disabled behavior, then verify it by touch and assistive input. Test every action’s visibility, activation and focus on a small screen. |
| The [Maestro large-text flow](../../e2e/maestro/flows/layout/large-text.yaml) calls a [walkthrough](../../e2e/maestro/subflows/walk-main-screens.yaml) with a bar crop comparison and date checks. I inspected these steps only. | Add rotation with the menu open and closed. Reach both ends of the meal list, activate each control and check overlap. Compare relevant regions against reviewed references. |
