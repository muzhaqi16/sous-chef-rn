# Meal Planning

## Overview

Meal plans cover a date range (`WEEKLY` or `MONTHLY` from the create form) and hold
meals, each either a saved recipe or a free-text custom meal, on a date and a
`MealType`. Users complete meals (optionally deducting pantry stock), generate a
shopping list from a plan, duplicate plans, and move between plans and reusable
templates. A plan is personal or linked to a home.

Plans, templates and their meals are rows on the device, filled by the change feed
(`MEAL_PLAN` and `MEAL_TEMPLATE` scopes). Every write lands on the rows before it
fires and replays through the offline queue (`docs/local-first-architecture.md`).
What the server computes over a plan (nutrition, spend, generated lists, a
template's usage) is read online beside the rows and never held.

## Code layout

- `src/features/mealPlan/screens/` — `MealPlanMain` (tab root), `CreateMealPlanScreen`,
  `MealTemplateBuilderScreen`; the two detail screens are registered in
  `screens/registration.ts`, the tab stack is `src/navigation/stacks/MealPlanStack.tsx`.
- `src/features/mealPlan/components/` — sheets, calendar, rows, nutrition cards.
- `src/features/mealPlan/hooks/` — data and write hooks (colocated `.graphql`).
- `src/features/mealPlan/domain/` — the rules, as pure functions: a plan's span and
  limits, who may do what, the shopping-list derive, the week planner's choice.
- `src/features/mealPlan/graphql/` — the plan and template mutations.
- `src/features/mealPlan/offline/` — the feeds (`mealPlanRowFeed.ts`), the row reads
  (`useRowMealPlans.ts`) and one `defineRowWrite` per write (`localWrites.ts`).
- `src/features/mealPlan/cache/` — how Apollo joins the pages of a plan's figures.
- `src/features/mealPlan/utils/` — each form's values, schema, defaults and what it
  saves (`*FormConfig.ts`), plan ↔ template and duplicates, and the words a plan, a
  meal or a held food is shown with.

## MealPlanMain

`MealPlanMain` renders `DeferredScreen`, which paints `MealPlanSkeleton` first and
mounts `MealPlanMainInner` on the deferred render. The skeleton also stays up while the
feed is still bringing the person's plans.

Adding a meal with no plan, from this tab's `+` or handed over by Today, opens
`CreateMealPlan` with `thenAddMeal`: the form says a meal needs a plan, and a
landed save, from the form or a template, sets the pending add (`pendingTabAdd`)
that opens the meal picker on the new plan. Closing the form asks for nothing,
and plans that could not be read start none.

With no plans, the screen shows `MealPlanEmptyState` ("plan my dinners", "create"
and "create from template"), or `DataStateView` when the device is offline before the feed brought them;
its retry catches the feed up. With plans (pull-to-refresh catches the feed up and
re-reads the figures):

```
Screen  (title = active plan name, tap opens the plan selector;
         actions: OfflineStatusPill, cart, bookmark, ellipsis)
├── MealPlanDayView
│   ├── WeekStrip | MonthCalendar     in a short window these two scroll with the meals
│   ├── CalendarToggleBar             week ↔ month
│   └── DayMealList                   SwipeAwareScrollComponent + ThemedRefreshControl
│       ├── PlanDinnersCard           opens the week planner; see Planning a week of dinners
│       ├── NutritionSummaryCard      the day's nutrition per serving, then the plan's; none read, why
│       ├── EmptyDayState             selected day has no meals, on a phone
│       └── MealTypeSection           one per MealType group, "+" adds to that type
│           └── MealPlanItemCard      checkbox, swipe-to-delete, tap → RecipeDetail
├── AddMealSheet                      titled with the day it adds to
├── SaveAsTemplateSheet
├── TemplateBrowserSheet → TemplatePreviewSheet
├── GenerateShoppingListSheet
├── MealPlanSettingsSheet
├── DuplicatePlanSheet
├── PlannedMealCook                   recipes' CookMealSheet, or MarkCookedModal with the capability off
└── AnimatedItemSelector              plan selector, MealPlanFilterBar as list header
```

A tablet shows the same one day, with its nutrition standing open beside the meals
(`NutritionPanel`, the same `NutritionFigures` as the card) and each row stating one
serving of its meal. Breakfast, lunch, snack and dinner keep their places there on any
day: one with no meal is an `EmptyMealPlace`, which adds one. Its heading folds the
nutrition to one line over the meals, in the page's column, until it is pressed again;
the line's chevron points right, where the panel comes in, and the panel's back at the
meals. The device keeps the choice (`nutritionBesideMeals`). `useNutritionPane` decides: a window at
least 696 wide and 480 tall, wider as the text is larger, so a phone on its side and
half a tablet fold the nutrition over the meals as an upright phone does. The page
reads it once and hands it down. The pane holds a skeleton while the figures load; where
they could not load, or show once online, the pane and the card say so. It folds either
way. Without an account, which has no figures, neither is there.

The active plan is resolved by `useActiveMealPlan`: the persisted
`selectedMealPlanId`, then `useMealPlans`' `currentPlan` (active today → nearest
upcoming → the first held), by the rules in `domain/planInView.ts`. A picked plan
that covers today stays picked. One that doesn't is shown for the day it was picked
(`mealPlanPickedOn`), then gives way to the current plan, if there is one. A plan the
person can no longer reach is taken off the device by the feed, and a pick of it is
cleared from the store.

A home's plans may cover the same days, so Today lists the day's meals of every plan
covering it, each naming its plan when there are several. "See plan" there, and a
reminder of planned meals, open the tab on the plan of the meal they show, at today:
the route's `planId` picks it (`useLinkedId`).

Edit controls (tab-bar add button, checkbox, swipe-delete, "+") render only when
`useMealPlanPermissions(plan).canEdit` is true. Permissions follow the home-linked
model in `domain/homeLinkedPermissions.ts`: the owner is `plan.user` (not
`createdBy`); a home `MEMBER` edits but cannot delete.

## Hooks

| Hook                                                              | Purpose                                                                                      |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `useMealPlans`                                                    | The held plans, newest first, and `currentPlan`                                              |
| `useMealPlan`                                                     | One held plan and its meals; loading while the feed can still bring it                       |
| `useMealPlanFigures`                                              | `MealPlanFigures` online, re-read when the server changes the plan, and with each resync     |
| `useActiveMealPlan`                                               | Picks the plan the screen shows and drops a pick that is gone or over (above)                |
| `useMealPlanCalendar`                                             | Selected date, week/month mode, week navigation clamped to the plan's range                  |
| `useDailyMeals`                                                   | Filters items to the selected day, groups by `MealType`, sorts by name                       |
| `useMealPlanItemActions`                                          | Local-first create / toggle-completed / delete of meals                                      |
| `useMealAdd`                                                      | Whether a meal can be added to the plan on screen, and why not                               |
| `useMealPlanItemHandlers`                                         | Adds a meal to a day; opens a planned meal's recipe, ticks, cooks or deletes it              |
| `useSaveNewMealPlan`                                              | Saves the new plan's form, handing back a refusal that belongs on a field                    |
| `useMealPlanActions`                                              | Local-first update / delete of plans                                                         |
| `useAddRecipeToMealPlan`                                          | Adds a recipe to a chosen or current plan on a date clamped into its range                   |
| `useDuplicateMealPlan`                                            | Recreates a held plan under new dates                                                        |
| `useGenerateShoppingList`                                         | Derives a shopping list from the plan, its recipes and the pantry, and writes it local-first |
| `useMealTemplates` / `useMealTemplate` / `useMealTemplateForEdit` | Held templates (search + category), one template grouped by day, the builder's edit read     |
| `useMealTemplateUsage` / `usePlannedRecipe`                       | Every template's use, read online for all; a planned meal's recipe card, row first           |
| `useMealTemplateActions`                                          | Plan from template, template from plan, delete template, duplicate template                  |
| `useMealTemplateEditor`                                           | The template being built: its meals, a new one's held until it is saved, and every save      |
| `useWeekPlanner`                                                  | The planner's answers, the week proposed, swaps, "Don't suggest", and accepting it           |
| `useWeekPlannerOffer`                                             | Whether the Plan tab offers the planner for the week in view                                 |
| `useMealPlanPermissions`                                          | `canEdit`, `canDelete`, `canDuplicate`, `canGenerateShoppingList`, `canSaveAsTemplate`       |
| `useCanEditPlan`                                                  | `canEdit` of any held plan, where several are on screen or to choose from                    |
| `useMealPlanSelectorConfig`                                       | Config for the plan selector (rows, create / from template / new template actions)           |

## GraphQL

**Rows.** `offline/mealPlanFeed.graphql` and `offline/mealTemplateFeed.graphql` pull a
plan or template and its meals as rows (`src/entities/mealPlan/*Rows.generated.ts`).
Every view reads those rows, so a change reaches the plans list, the plan screen,
Today and the template screens alike.

**Writes.** `graphql/mealPlan.graphql` and `graphql/mealTemplate.graphql` hold the
create, update and delete mutations for plans, templates and their meals; each is one
`defineRowWrite` in `offline/localWrites.ts`. Mutations return result unions (e.g.
`CreateMealPlanItemResult = ConflictError | CreateMealPlanItemPayload | ForbiddenError |
NotFoundError | ValidationError`); hooks settle them with `settleMutation` /
`appliedPayload`.

**Read online, never held.** `MealPlanFigures` (each meal's nutrition, spend, used
pantry items, generated lists) is read at the server's largest page of meals
(`MEALS_PAGE_SIZE`, a variable: a literal `first` multiplies the server's cost limit),
with the later pages after it, as a full month has more meals than one. All of it is
read again when a feed page or a write's answer lands a row of the plan, and with each
resync, so figures missed offline show once the API is back; until a page lands, its
meals keep their last figures (`cache/typePolicies.ts`).
`MealTemplateUsage` is read once for every card when the template browser shows them.

**Averages and goals.** The plan's daily averages and its progress towards the person's
goals are worked out on the device (`src/entities/mealPlan/domain/planFigures.ts`) from
each meal's nutrition, the held meals and the held dietary profile; goals show only where
the plan tracks the person's own. An average leaves out the days that state nothing. A
goal is for a whole day, so only full days are scored: breakfast, lunch and dinner planned
(brunch stands for the first two), each stating every nutrient with a goal. With no full
day the planned meals show as their share of the goal, with no score and never "Under";
"Over" shows either way, since more food cannot undo it.

**A planned recipe is held.** Every recipe a held plan or template names is in its
planner's RECIPE reach, so a meal's recipe card and the list derive read its rows. Until
the feed has read it, the copy a pick from search left in the cache names the card
(`useRecipeSummaries_recipe`); with none, the card says it is loading, or offline
that the recipe shows once online. A recipe the device removed says it is unavailable.

A plan's `startsOn` / `endsOn` and a meal's `plannedOn` are calendar days (`LocalDate`,
`YYYY-MM-DD`): sent with `toDateKey`, compared as keys, and turned into a `Date` only
with `fromDateKey` — `new Date('2026-09-21')` is UTC midnight, the previous day west of
UTC. Both ends of a plan are days of the plan. `updateMealPlan` and `updateMealPlanItem`
state the `version` of the row they edit.

**Another device's change** arrives through the change feed: a poke names the plan or
template, and the feed pulls its rows.

## Data model

`CreateMealPlanItemInput` (from `src/graphql/generated/schema.graphql`):

```graphql
id: ID                 # client-minted CUID2; a replay converges on the existing row
mealPlanId: ID!
plannedOn: LocalDate!
mealType: MealType!
meal: MealRefInput!    # @oneOf: exactly one of { recipeId: ID } | { customMealName: String }
servings: Int
notes: String
calories: Float        # manual nutrition override, as are the three below
proteinGrams: Float
carbsGrams: Float
fatGrams: Float
```

`UpdateMealPlanItemInput` adds `isCompleted`, `completedAt` and
`shouldDeductFromPantry`; its `meal` is optional.

`MealType`: `BREAKFAST`, `BRUNCH`, `LUNCH`, `SNACK`, `DINNER`, `DESSERT` — the order
`useDailyMeals` groups in. Once a day has any meal, the Breakfast, Lunch, Dinner and
Snack sections always show (empty ones included); Brunch and Dessert show only when
they hold a meal.

## User flows

### Creating a plan

`CreateMealPlanScreen` (a `FormScreen`, react-hook-form + yup in
`createMealPlanFormConfig.ts`): name, description, plan type (weekly/monthly; the end
date is derived), start date, servings, budget, "track nutrition" (links the user's
dietary profile), and personal vs a home. Its save is `useSaveNewMealPlan`, which mints
the id, writes the plan row and marks the create unconfirmed until the server answers.
It hands back a refusal naming `name`, `description` or `startsOn`, which the screen
sets on that field; others alert. The screen can also start from a template.

Entry points: the empty state, and the plan selector's actions (create, create from
template, new template).

### Adding a meal on the Meal Plan tab

1. Pick a date on `WeekStrip` / `MonthCalendar`.
2. Open `AddMealSheet` from the tab-bar add button (defaults to the meal for the time of day), a section's
   "+" or, on a tablet, its `EmptyMealPlace` (both pre-select that type).
3. The sheet names the day it adds to and shows:
   - meal-type chips;
   - a `SearchBar` (500 ms debounce);
   - the user's own recipes from `useRecipePicker`: their saves, then the ones they
     wrote, all held on the device and narrowed by name as they type;
   - once the query is non-empty, an "add custom" row that calls `onAddCustomMeal`;
   - at 3+ characters, once they ask, the first page of `searchRecipesConnection`
     (`useRecipeTextSearch`; a newer query supersedes the one in flight), leaving out
     recipes of theirs already listed. A
     held recipe is added by id; a catalog one is first opened through
     `upsertExternalRecipe`, then the recipe it returns is added;
   - `EmptyState` for no saved recipes or no results.
4. `useMealPlanItemHandlers` calls `createItem` with `meal: { recipeId }` or
   `meal: { customMealName }` and the selected date.

### Adding a recipe from RecipeDetail

`RecipeDetail` has an "Add to meal plan" header action that opens
`AddToMealPlanSheet`, which `src/navigation/composedScreens.tsx` passes it. The sheet shows a plan chip row when
there is more than one plan, a `WeekStrip` limited to the chosen plan's range and
meal-type chips, and adds through `useAddRecipeToMealPlan`. Without a plan it shows a
warning and disables Add.

### Planning a week of dinners

`WeekPlannerScreen` proposes a dinner for each night of a week, and accepting puts
them on the plan with their shopping list. The `weekPlanner` flag switches it off.

**Where it is offered.** Weeks run Monday to Sunday (`WEEK_STARTS_ON`,
`src/domain/week.ts`), in the calendar, the planner and the plans it makes. The empty
Plan tab leads with it; with plans, `PlanDinnersCard` heads the day list when no day
still to come in the week in view has a dinner (`useWeekPlannerOffer`), and the plan's
menu offers it for that week whatever is planned. Only a person who may edit the plan
sees either. Today never offers it.

**The answers.** `PlannerAnswersForm` asks which nights, how many people and how much
time. The nights are those of the week from today on, those with a dinner starting
unselected; people and time start from the dietary profile (`cooksFor`,
`maxCookTimeMinutes`); accepting a week keeps on the profile each one it does not
state yet. A person with a plan is told the dates of any new one their nights will go on
(`plansToMake`, which accepting uses too), and nights past the month the week starts in
name theirs.

**Choosing.** The candidates are read once, so the week does not move on screen: the
saved recipes the device holds (`offline/savedDinners.ts`) and the server's dinner
suggestions (`DinnerSuggestions`: `mealType: DINNER`, `ranking: QUALITY`), less those
saved. `planDinners` takes the best by `scoreOf` (`domain/dinnerScore.ts`): the
catalog's score and likes, weighed against the app's reviews as they gather, then
lifted a little by the person's 4 or 5 stars, a save, cooking it more than once,
expiring food it uses and how much of it the pantry holds, basics aside. A week holds a
recipe once, one meat or fish on at most two nights and never two in a row
(`mainIngredient.ts`), and a recipe cooked or planned in the last 14 days only when
nothing else fits. A night nothing fits is left open, to be picked by hand from
`AddMealSheet`. Each card says why its dinner was chosen (`dinnerReason`).

A dinner that needs a food the person doesn't like comes later and is never left out
(`domain/dislikedInDinner.ts`). Each such food lowers its score, for two at most, unless
the person's own rating is 4 or 5 (`outweighsDislikes`). The device finds them in a saved
recipe's lines: an optional line never counts, and a food and a kind of it are one. For a
suggested dinner the server names them (`dislikedFoods`). A dinner lowered this way is
not credited for using up disliked stock, and its card names the food under its reason.

A recipe is never proposed, here or in the recipe suggestions, when the person
dismissed it or rated it 1 or 2 stars, on the save or in a review (`isBadlyRated`,
`readNeverSuggested` in `src/entities/recipe/heldRecipes.ts`).

**Dietary needs.** With restrictions held for the person or the home, a recipe whose
tags break one is left out, and the server reads the ingredients of those chosen, all in
one request against the selected pantry (`DinnersDietaryCheck`, `useScreenedWeek`); a home
with no pantry is asked about each recipe alone (`RecipeDietaryAlerts`). One it flags is
chosen again. A dinner whose ingredients could not be read says so.

**Changing it.** Swap replaces one night's dinner and keeps the recipe out of the rest
of this plan. "Don't suggest" dismisses the recipe, swaps it and offers Undo. The recipe's
own page dismisses it too, and takes a dismissal back. Both write through
`useRecipeDismissal` (`UpdateRecipeDismissal`), and the dismissal reaches every device of
the account.

**Accepting.** Nothing is written until then. `acceptedWeek` puts each dinner on the
latest-starting plan covering its day that the person may edit, else on a new plan
named for its dates, covering the free days of that week from today on and cut short by
the next plan, as the API refuses personal plans that overlap. "Add to plan and make list" then
makes the shopping list for the meals that landed, as Generating a shopping list
describes, and opens it; "Add to plan only" returns to the Plan tab. A refused meal is
named, and the rest stay. Telemetry gets `week_planned` and `week_list_made`.

**Offline.** The planner proposes from the saved recipes alone and says so; accepting
queues like any other write.

### Completing a meal

A recipe is cooked only as its planned meal is completed, once: `RecipeDetail`
shows a saved recipe's cooking history and offers no cook. A meal is checked on the Plan
tab or on Today, which lists today's meals still ahead, and both run
`usePlannedMealCook`: a meal checked on Today leaves it, and is unchecked on Plan.
Checking a meal with no cook yet (`MealPlanItem.cookingLogId` null) opens
`PlannedMealCook`:

- With `pantryTrackingFoundation`, it is one sheet (`CookMealSheet` over
  `useRecipeCookingActions`), with the meal as `plannedMeal`. It offers the servings
  the meal is planned for (`domain/plannedServings.ts`), as the shopping list
  counts them. "Needs a look" lists the ingredients the pantry gives nothing for, or
  whose amount the stack can't be measured in; the rest are folded with their count.
  Where units don't convert, the server may estimate what the line takes
  (`estimatedUse`): the sheet says "1 tbsp, about 15 g", in two figures and never past
  what the stack holds, and the cook sends it as `estimatedQuantity` beside the
  recipe's amount, so the item's history reads "1 tbsp", marked as an estimate. The device
  never computes one, and an amount the person states replaces it.
  The pantry's use and waste sheets do the same for a measure only an estimate reaches
  (`estimatedConsumptionUnits`, offered after the units that convert), in the same words
  (`useEstimateWords`).
  A package whose size nobody knows is taken by share, or by count where the stack
  holds several (`sharesOf`, `amountEntryOf`).
  Any line can be drawn from another of the pantry's items (`PantryItemPickerSheet`).
  With an account the cook sends a pick of another food as `choice`, which the server
  keeps for the household unless "Use this next time" is off. A choice goes with a draw,
  so the switch shows once the line takes some; "Not in my pantry" on a line served by
  such a choice drops it (`droppedChoiceIngredientIds`).
  When the pantry can't be read again, the lines stay as last read, at the servings
  entered, and the sheet says so and offers to try again. Lines never read are not
  shown: the cook then leaves the draws to the server.
  "Cooked" takes what the sheet shows, "Record without changing the pantry" takes
  nothing, and the one `markRecipeAsCooked` names `mealPlanItemId` and `mealPlanItemVersion`: the
  cook, its draws and the completion commit together, and the meal's `cookingLogId`
  names the cook (COOK-02). The meal row shows done and linked at once, beside the
  cook's draws; a refusal puts both back.
  A meal another cook completed is refused (`CONFLICT`), and one changed since it was
  read is `VERSION_CONFLICT`; either moves no stock and re-reads the plan. The cooking
  log keeps the servings and notes; the meal keeps its planned servings.
- Off, `MarkCookedModal` (whole servings, deduct, notes) completes the meal with
  `UpdateMealPlanItem` and `shouldDeductFromPantry`, and the server cooks it.

Checking a custom meal, unchecking, or checking a meal a cook already completed
toggles directly through `toggleCompleted`: `UpdateMealPlanItem` as a pending write
showing `isCompleted` / `completedAt` until the server answers. The server deducts
only while `cookingLogId` is null, so unchecking restores nothing and checking again
draws nothing. A completed meal with `usedPantryItems` shows a "pantry updated" badge.

### Deleting a meal

Swipe-to-delete on `MealPlanItemCard`. The write takes the meal's row off the device,
and a refusal puts it back. A replayed delete answers `converged`, which settles as
applied.

### Generating a shopping list

The cart icon (or the settings sheet) opens `GenerateShoppingListSheet`: check pantry
(default on), new list with an optional name, or an existing list. It names the lists
the plan made before (from the figures, read online), since generating again repeats
their items. `useGenerateShoppingList` derives the lines on the client
(`domain/deriveShoppingListFromMealPlan.ts`) from the plan's rows and each recipe's
held lines. A recipe the feed has not read yet, planned a moment ago, is waited for
once while the API is up (`feedEngine.catchUp`).

**What is shopped for** (`mealsToShopFor`): the meals dated today or later that nobody
has cooked, in day order. With none, the person is told and no list is made. An
ingredient is scaled by the meal's servings, else the plan's (`plannedServings`), over the recipe's; a
recipe that states no servings is taken as written. Optional ingredients are left out,
and one with no catalog item is listed by its name.

**What the pantry covers** (`domain/pantryCover.ts`):

- The pantry is the selected one, or for a plan of another home that home's default
  (`usePlanPantry`): the API lets a home's plan draw on that home's pantries alone.
- Online, `usePlanPantryMatches` asks `recipePantryMatches` about every recipe, once for
  each number of servings, in one request per 100, so two products of one food match.
  Each line's `stock.stacks` names every stack that serves it, in the order a cook draws
  them, each in the line's unit, so a stack the device cannot compare (a loaf against
  grams) still counts. A line whose `stock.state` is `UNTRACKED_BASIC` (salt, oil, with
  no stack of it) is named to check rather than listed.
- With the API out of reach, or when any recipe can't be read, the whole list uses the
  device's own match: the stacks of the item a line names, or of another product that
  stands in for it (`standsInFor`), and the same basics (`isPantryBasic`,
  `src/domain/pantryBasics.ts`: the API's list). It can't match a line that names one
  brand to another, a food the household chose for a line, or an amount only the server
  converts, so the check is partial. The two are never mixed in one list. Without an
  account this match is the only one, finds a stack by its name too (`sameFood`), and is
  the whole pantry's, not a partial check.
- The device gives a meal its stacks in the order a cook draws them (`stacksOfFood`):
  one with a package opened first, then the soonest to expire, then the oldest.
- A stack covers a meal only if its date has not passed on the meal's day; a long-life
  estimate never passes. Meals take their share of each stack in day order, so one pack
  covers an amount once.
- A stack whose amount neither the server nor the device can compare with the need
  covers nothing; an estimate is for a cook to confirm, so this read doesn't ask for one.
  A few spoons of such food (olive oil from a bottle) are named to check instead,
  unless a meal needs them after the bottle's date.
- A stack the server has `LOW` confidence in (`stockConfidence`, for the person's date)
  covers nothing either, under the same rule for a few spoons. A passed date as the only
  reason does not count against a long-life estimate or frozen food. The device's own
  match holds no confidence, so there every stack counts.
- With the check off, or no pantry held, everything is listed.

**What is listed**: an item is one line, summed over units that convert by their own
factors (`src/entities/unit/domain/conversion.ts`), with a line for each unit that does
not. Without an account an ingredient picked from the phone's food and one typed are one
item when their names match, as in the pantry. `buyableAmount` then rounds once, always up: a count or package to a whole one, a
measure to a readable step, and 15 g, 4 tbsp or less to no measure: the line is sent
with no amount, which the app and the API both read as one to buy.

**Why it is listed** (`domain/whyListed.ts`): a line for a food the pantry holds some of
carries one sentence as its note, with the amounts, and its row shows it on up to two
lines. The first that applies is said:

| Why it is on the list                       | Note                                         |
| ------------------------------------------- | -------------------------------------------- |
| an amount that doesn't compare              | Have 1 loaf, may not be enough               |
| doubted, enough if it is still there        | May have 1 lb, enough if still there         |
| past its date                               | Have 500 g, but it's past its date           |
| good today, past its date on the meal's day | Have 500 g, but it won't keep until the meal |
| doubted, too little even so                 | May have 2.21 lb of the 3 lb needed          |
| too little                                  | Have 100 g of the 400 g needed               |
| all of it goes to another ingredient        | Have 100 g, needed for another ingredient    |
| enough, but the line asks for more besides  | Have 1 kg                                    |
| checked, and gone                           | None left at home                            |

"Needed" is what every meal needs, not what is left to buy. An amount reads as the
pantry holds it, with what it converts to beside it when the decision rests on that
("1 loaf (about 510 g)"), and stacks that don't compare are joined by a plus. The note is
text in the maker's language and units, which every member of the list reads.

**What was left off**: the derive also answers the ingredients at home and those to
check. The list opens on the Shopping tab under one toast with the two counts and, below
them, what to check and, when the check was partial, that it was. What the toast says in
passing stays as the last row of the list, "3 at home when checked" (`ui/ListLeftOff.tsx`),
while the list has some of that plan's food to buy. It opens each food by name with what
was held when it was checked and what is needed, and an add for when the pantry was wrong.
With no food left off, that the check was partial ends the list in its place.
`store/madeLists.ts` keeps this per list on the device that made it, for the 20 made
last, until the session ends.
The shopping list draws the row and the check below through `ListLeftOffContext` and
`ListStockCheckContext`, as navigation hands them over (`ShoppingListStack.tsx`): it may
not import the meal plan. The counts are of
ingredients: one in two units is two lines, which the API merges into one with the
second amount in its note, as the phone does without an account.

**What may be at home** (`hooks/useListStockCheck.ts`, `ui/ListStockCheck.tsx`): a list
with doubted food on it is headed by the Pantry list's stock check card, with a count of
those foods, which opens the stock check for up to five stacks at a time. `madeLists.ts` keeps
what each meal needs of those foods, the stacks that may serve it as they were, and what
other foods' meals take of the same stacks. It is offered only where it can be answered: `pantryTrackingFoundation` is on, the
API is up, the pantry the list was made against is selected, and the person may edit
that pantry and take lines off the list. Adding a plan's food with no pantry looked in leaves
the list's pantry, and the food in doubt there, as they were. Store mode never shows it. Not now puts it away
for the food it asked about, and the offer to share the list waits for it.

Once a round is saved, `domain/checkedFood.ts` gives each food its stacks again, as the
device's rows hold them now, under the rule that made the list; no answer has a rule of
its own. Only meals still to cook count: one cooked, past or taken off its plan needs
nothing, and what it drew from a stack is already gone from it. Food no meal is left to
need keeps its line and is asked about no more. A stack that was refused or not answered
stays in doubt. Food that is
now covered comes off the list and joins what is at home, marked Confirmed. Only a line
this list-making added, still at the amount it was added with, comes off, and none is
reduced. A line that stays has its note rewritten from the table above, unless somebody
changed the note. A toast says how many came off, and a removal the server refuses puts
the food back in doubt.

The derive runs on a WHOLE source only. A plan the device does not hold, or one naming
a recipe it cannot read, is refused with a toast and nothing is sent, and so is a plan
holding a recipe over the ingredient limit.
A recipe has at most 100 ingredients (`MAX_RECIPE_INGREDIENTS`,
`domain/recipeIngredientsPaging.ts`), which is also the server's largest page, so a
recipe's list is read whole in one page (`$ingredientsFirst`) and nothing pages inside a
recipe. The recipe form refuses a 101st ingredient on the field. A recipe
that is over the limit all the same (an imported one, or one saved by another client)
answers `pageInfo.hasNextPage: true`; the generator, "Add all", a copy and the edit form's
save each refuse it and say so, the generator naming the recipe.
`Recipe.ingredientsConnection` is one cached list per recipe
(`features/recipes/cache/typePolicies.ts`), whichever selection filled it.

It then creates the list, linked to the plan by its `mealPlanId`, and adds the rows
through `useAddShoppingRows` — all local-first.

### Templates

- **Save plan as template** — bookmark icon → `SaveAsTemplateSheet` (name, description,
  category, tags). `createTemplateFromPlan` converts dates to day offsets
  (`utils/templateFromPlan.ts`) and creates the template local-first.
- **Plan from template** — `TemplateBrowserSheet` (search and category chips over the
  held templates) → `TemplatePreviewSheet` (plan name, start date, servings, day-by-day
  preview, or `DataStateView` while the template is not held) →
  `createPlanFromTemplate`, which creates a `WEEKLY` plan copied from the template
  (`utils/planFromTemplate.ts`, § Copies).
- **Author / edit** — `MealTemplateBuilderScreen` (`templateId` param for edit): template
  metadata plus a sub-form adding meals by day offset, meal type, custom name and
  servings. In create mode meals are drafts sent with `CreateMealTemplate`; in edit mode
  each change is its own template-item mutation.

### Copies

A copy is one request, whatever it holds. A plan made from a plan or a template sends
`CreateMealPlan` with `copyMealsFrom` naming its source, and the server reads the meals; a
template made from a plan or a template sends them in `CreateMealTemplate`. The device holds the
copy whole at once, offline too:

- A copied meal's id is computed from the new plan's id and its source's
  (`utils/copiedMealId.ts`), as the server computes it, so a change made to it before the copy is
  sent finds it.
- The copy keeps its place among the writes on its source (`orderedBy`): it holds what was changed
  before it, and nothing changed after.
- The answer states no copied meal. The write lands them (`createPlanRows.commit`), and the plan's
  feed scope is then read in full for what the server made of each.

A meal can be left out: it names neither a recipe nor itself, another holds its day and meal type
(a template keeps one), its recipe is gone, or its recipe can't be shared with the home. The copy
is made without it and a toast names it and says why (`utils/leftOutMealsText.ts`), as the queue
sends it for a copy made offline.

### Plan settings and duplicate

`MealPlanSettingsSheet` shows the home, creator, budget and spend (spend from the
figures, read online), and offers:
generate shopping list, duplicate (if `canDuplicate`), show nutrition, toggle nutrition
tracking (when the user has a dietary profile) and delete (if `canDelete`, confirmed by
alert). It also lists the plan's generated shopping lists, from the figures.

`DuplicatePlanSheet` proposes "Copy of …" starting the day after the plan ends with the
same duration. `useDuplicateMealPlan` copies the held plan with every date shifted by the
same offset (§ Copies).

### Plan selector

Tapping the header title opens `AnimatedItemSelector` with the held plans (name,
date range, type, home or "personal"). `MealPlanFilterBar` filters that list
client-side (name search, active only, weekly/monthly) without changing the active plan.

## Limitations

- **A planned meal cannot be edited.** Its servings, notes, date and meal type are set
  when it is added; changing one means deleting the meal and adding it again.

## Key files

| File                                                                 | Role                                                     |
| -------------------------------------------------------------------- | -------------------------------------------------------- |
| `src/features/mealPlan/screens/MealPlanMain.tsx`                     | Tab root: calendar, day list, every sheet, plan selector |
| `src/features/mealPlan/screens/CreateMealPlanScreen.tsx`             | Create-plan form                                         |
| `src/features/mealPlan/screens/MealTemplateBuilderScreen.tsx`        | Create / edit a template                                 |
| `src/features/mealPlan/components/AddMealSheet.tsx`                  | Saved recipes, custom meal, recipe search                |
| `src/features/mealPlan/ui/AddToMealPlanSheet/AddToMealPlanSheet.tsx` | Add a given recipe to a plan, date and meal type         |
| `src/features/mealPlan/components/DayMealList.tsx`                   | Day view grouped by meal type                            |
| `src/features/mealPlan/ui/MealPlanItemCard.tsx`                      | Meal row: completion, delete, nutrition and pantry badge |
| `src/features/mealPlan/screens/WeekPlannerScreen.tsx`                | The week planner: answers, proposed week, accept         |
| `src/features/mealPlan/hooks/useWeekPlanner.ts`                      | The planner's state, reads and writes                    |
| `src/features/mealPlan/domain/planDinners.ts`                        | Chooses a varied week from scored dinners                |
| `src/features/mealPlan/domain/acceptedWeek.ts`                       | The plans and meals an accepted week writes              |
| `src/features/mealPlan/hooks/useMealPlanItemActions.ts`              | Local-first meal writes                                  |
| `src/features/mealPlan/hooks/useMealPlanActions.ts`                  | Local-first plan writes                                  |
| `src/features/mealPlan/hooks/useActiveMealPlan.ts`                   | Active plan resolution                                   |
| `src/features/mealPlan/hooks/useGenerateShoppingList.ts`             | Client-derived shopping list                             |
| `src/features/mealPlan/hooks/useMealTemplateActions.ts`              | Plan ↔ template conversions                              |
| `src/features/mealPlan/graphql/mealPlan.graphql`                     | Plan and meal mutations                                  |
| `src/features/mealPlan/graphql/mealTemplate.graphql`                 | Template mutations                                       |
| `src/features/mealPlan/offline/localWrites.ts`                       | One `defineRowWrite` per plan and template write         |
| `src/features/mealPlan/offline/mealPlanRowFeed.ts`                   | The plan and template feeds over the rows                |
| `src/features/mealPlan/offline/useRowMealPlans.ts`                   | Row reads of plans, templates and their meals            |
| `src/features/mealPlan/hooks/useMealPlanFigures.ts`                  | The plan's figures, read online                          |
| `src/features/recipes/hooks/useRecipePicker.ts`                      | The recipes a meal is picked from, for `AddMealSheet`    |
| `src/features/recipes/screens/RecipeMain.tsx`                        | Recipe discovery and search                              |
| `src/features/recipes/screens/RecipeDetail/index.tsx`                | Recipe detail, incl. "Add to meal plan"                  |
