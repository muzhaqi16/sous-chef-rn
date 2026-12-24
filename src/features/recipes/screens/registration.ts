import { createNativeStackScreen } from '@react-navigation/native-stack';
import { detailScreenOptions } from '#navigation/detailScreenOptions';
import { RecipeLinkScreen } from './RecipeLinkScreen';
import { RecipeFormScreen } from './RecipeForm';
import { SavedRecipes } from './SavedRecipes';
import { MyRecipes } from './MyRecipes';

/**
 * Recipe's sub screens, siblings of `Home` (see RootNavigator). `RecipeDetail`
 * is in `#navigation/composedScreens`: it shows the meal plan's sheet.
 */
export const recipeDetailScreens = {
  // The recipe link target, forwarding to `RecipeDetail`: a path param is a
  // REQUIRED param, and an external recipe opens RecipeDetail without an id.
  RecipeLink: createNativeStackScreen({
    screen: RecipeLinkScreen,
    options: { animation: 'none' },
    linking: 'recipes/:recipeId',
  }),
  // RecipeCreate/RecipeEdit share RecipeFormScreen, distinguished by route
  // params rather than by which component renders.
  RecipeCreate: createNativeStackScreen({
    screen: RecipeFormScreen,
    options: detailScreenOptions,
    linking: null,
  }),
  RecipeEdit: createNativeStackScreen({
    screen: RecipeFormScreen,
    options: detailScreenOptions,
    linking: null,
  }),
  SavedRecipes: createNativeStackScreen({
    screen: SavedRecipes,
    options: detailScreenOptions,
    linking: null,
  }),
  MyRecipes: createNativeStackScreen({
    screen: MyRecipes,
    options: detailScreenOptions,
    linking: null,
  }),
};
