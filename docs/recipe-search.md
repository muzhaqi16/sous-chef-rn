# Recipe search

## Overview

The Recipes tab finds recipes in three ways. Each is an online read
(`docs/data-tiers.md` § Online read) that is never written to the cache:

- **Ideas**: what `useRecipeDiscovery` reads before any search. With
  `pantrySuggestions` on, these are the API's `recipeSuggestions`, ranked for
  the pantry. When the server has none, or the flag is off, the catalog fills
  in: recipes using the pantry's items, or random recipes for an empty pantry.
- **By name**: `searchRecipesConnection(query, filters)`. The recipes the API
  holds come first, then the catalog's, all under one cursor.
- **By ingredients**: `catalogRecipesByIngredients`, with the picked
  ingredients, `first: 25` and the filters. This is one page ranked by how many
  of the picked ingredients each recipe uses, with no later page.

The two searches are modes (`ModeTabs`) because the API cannot combine them.
Switching modes drops the shown search, and the picked ingredients stay picked.

## Code layout

- `src/features/recipes/hooks/useRecipeSearch.ts`: the last search, its rows,
  and its outcome. A newer search or a clear supersedes one still in flight.
- `src/features/recipes/offline/recipeSearchData.ts`: the requests.
  `filtersInput` maps the app's filters to the API's names for both searches.
- `src/features/recipes/hooks/useRecipeScreen.ts`: what an outcome says, and
  why the list is empty.
- `src/features/recipes/components/RecipeFilterSheet.tsx` and
  `ActiveFilterChipsRow.tsx`: the filters, and the row of chips over a search
  that took them.

## Filters

The filter sheet holds diets, intolerances, one meal type and a time limit. It
starts from the person's dietary profile. The filters narrow a search by name,
and, with `ingredientSearchFilters` on, a search by ingredients as well. For an
ingredient search the API applies the filters to the whole catalog before its
limit of 25, so a match that falls below the first unfiltered page is still
found. A recipe that states no time fails a time limit, and a recipe with no
diet tag fails a diet.

Changing, removing or clearing a filter runs the shown search again with the
same words or ingredients. The filters only add to the screening the API always
applies: the person's own dietary profile, plus the restrictions shared in their
homes (`shouldExcludeDietaryConflicts`). Clearing the filters never lifts that
screening.

The meal type is sent as `recipeCategory`. The app sends neither `mealType` nor
`cuisines`. A combination the catalog has no equivalent for gets an empty answer
from the API, and the app never builds one.

With `ingredientSearchFilters` off:

- a search by ingredients sends no filters;
- the pantry picker has no filter button beside it;
- the sheet's note says the filters apply to text search alone.

Turning the flag off rolls the capability back.

## What a search says

| Outcome                                                    | The screen                                                                                                                                           |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Found                                                      | The rows, under a count                                                                                                                              |
| The catalog could not answer (`isCatalogAvailable: false`) | A toast says more may exist. With no rows, the list says the recipes couldn't be loaded, never that none exist                                       |
| Failed or rate-limited                                     | An alert. The list says the recipes couldn't be loaded, and a pull runs the same search again                                                        |
| API unreachable                                            | A toast. A name search narrows what is on screen, naming no filter over ideas. An ingredient search shows no ideas. Either runs once the API is back |
| Nothing, under filters the search took                     | "No matches" with the count of active filters, and a one-tap clear that searches again with the same words or ingredients                            |
| Nothing                                                    | "No recipes found"                                                                                                                                   |

Searching, changing filters and refreshing only read: they never change stock,
a shopping list or the saved recipes.

## Saved recipes by what the pantry holds

With `savedRecipeMatching` on, each card in Saved Recipes and My Recipes says what
the selected pantry holds of it as the list opens. Saved Recipes can also be
narrowed to the recipes that pantry covers: **Can make**, or **Missing 1 or 2**.
**All** is ordinary browsing. The modes combine with the search, folder and tag
filters, and never add a recipe that isn't saved.

`useRecipeMatches` reads `Recipe.pantryMatch(pantryId, servingsToCook, today)`
over every page of the list's connection, 100 recipes a page:
`savedRecipesConnection`, or `recipesConnection` for the ones the person wrote. It
asks on every visit, and keeps each recipe's answer in Apollo's cache under its
pantry, servings and the diets that screened it, without the day: the next visit
opens with those answers and replaces them as the new ones land. It judges the
whole library, then `useSavedMatching` filters the saves on the device
(`domain/pantryMatch.ts`):

- **Can make**: nothing left to buy.
- **Missing 1 or 2**: one or two ingredients left to buy. An ingredient the
  recipe uses twice counts once.
- **Out of both modes**: a recipe that breaks a diet the person keeps, or one
  shared in the pantry's home.
- **Counted apart, as needing a check**: a recipe the API could not judge (a
  null match), one with an ingredient nobody can say is held in enough, and one
  covered only by stock past its date. The note under the filters counts them.
  A save the answer leaves out counts here too, and its card says it is not
  checked yet.

Basics the pantry has no record of, such as salt or oil, exclude nothing, and
the card leaves them out. Each recipe is judged at its own servings, which the
card states. The note can change the servings for every recipe at once.

A card counts what is held out of all, and what is left to buy, as every recipe
card matched against the pantry does (`utils/recipeCardText.ts`): the held number
in green, the total muted, and the whole count green once nothing is left to buy
(`ui/recipeBadge.ts`). An ingredient the pantry holds in an amount nobody can
tell counts as held; one matched to no food counts as left to buy, as the
recipe's page counts it. The card names what to buy only when that is one or two
ingredients.

Under a mode, the note names the pantry and the servings, and says whether
matching is:

- still running;
- incomplete, with a retry;
- waiting for a connection.

When a mode leaves none of the recipes the other filters kept, the list says so
and offers a way back to all saved recipes. When matching stops, offline or
failed, the note offers the same way back. A change to the pantry's stock judges
the library again. Until the new answer arrives, the old results show as still
checking, and they are dropped if the read fails. A change to the person's diets,
or to those shared in the pantry's home, judges it again too, and drops the old
results at once, the kept ones included (`dropScreenedAnswers`): they say nothing
of the new diet.

Reading a match never changes stock: cooking deducts only through the cook
review on the Meal Plan.

With `savedRecipeMatching` off, Saved Recipes offers search, folders and tags
alone, and neither list counts anything. Turning the flag off rolls the
capability back.
