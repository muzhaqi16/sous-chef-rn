import { useTranslation, type TranslationKey } from '#i18n';
import { ModerationContentType } from '#graphql/generated/schemaTypes';
import type { RecipeStatus } from '#entities/recipe/domain/recipe';
import { useWhyNeverSuggested } from '#entities/recipe/recipeData';
import { useRecipeDismissal } from '#entities/recipe/recipeDismissalData';
import type { IconName } from '#components/atoms/Icon';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { useForkRecipe } from '#features/recipes/hooks/useForkRecipe';
import { usePublishRecipe } from '#features/recipes/offline/recipeEdits';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { DEFAULT_RECIPE_FOLDER } from '#features/recipes/utils/folders';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useUser, useUsesWithoutAccount } from '#store/useAppStore';
import type { RecipeDetailState } from '#features/recipes/hooks/useRecipeDetail';
import type { RecipeSheet } from '#features/recipes/components/recipeDetail/RecipeDetailSheets';

/** Submit a draft, withdraw one in review, unpublish a published one. */
const PUBLISH_ACTION_ICON: Readonly<Record<RecipeStatus, IconName>> = {
  DRAFT: 'cloud-upload-outline',
  PENDING_REVIEW: 'hourglass-outline',
  PUBLISHED: 'cloud-done-outline',
};
const PUBLISH_ACTION_LABEL: Readonly<
  Record<RecipeStatus, TranslationKey<'recipes'>>
> = {
  DRAFT: 'recipes.publishA11y',
  PENDING_REVIEW: 'recipes.withdrawA11y',
  PUBLISHED: 'recipes.unpublishA11y',
};

/**
 * The recipe bar's actions. Favourite and meal plan lead: they stay in the bar
 * when the rest go behind its "more".
 */
export function useRecipeHeaderActions(
  detail: RecipeDetailState,
  openSheet: (sheet: RecipeSheet) => void,
): HeaderAction[] {
  const { t } = useTranslation('recipes');
  const { toRecipeEdit, toRecipeDetail } = useAppNavigation();
  const user = useUser();
  const withoutAccount = useUsesWithoutAccount();
  const { forkRecipe, forking } = useForkRecipe();
  const { setSubmitted, publishing } = usePublishRecipe();
  const { dismiss, allow } = useRecipeDismissal();
  const {
    recipeId,
    backendRecipe,
    displayData,
    isSaved,
    savedFolder,
    saving,
    updatingFolderTags,
    handleSaveRecipe,
    handleUpdateFolder,
  } = detail;
  const busy = saving || updatingFolderTags;
  const keptOut = useWhyNeverSuggested(user?.id, recipeId);

  const isInFavorites = isSaved && savedFolder === DEFAULT_RECIPE_FOLDER;
  const isInOtherFolder =
    isSaved && !!savedFolder && savedFolder !== DEFAULT_RECIPE_FOLDER;

  // A catalog recipe has no author, so nobody owns it and it offers a fork,
  // once fetched: a fork of a stub copies only its name and image.
  const isOwner = !!user && backendRecipe?.createdBy?.id === user.id;
  const canFork =
    !!backendRecipe && !isOwner && displayData?.details === 'complete';
  // Another user's recipe only: a catalog recipe has no author to report.
  const author = backendRecipe?.createdBy;
  const reportTarget =
    user && backendRecipe && author && author.id !== user.id
      ? {
          reportedUserId: author.id,
          contentType: ModerationContentType.Recipe,
          contentId: backendRecipe.id,
        }
      : null;
  const status: RecipeStatus = displayData?.status ?? 'DRAFT';

  // A home's meal plan shows its members each other's unpublished recipes; the
  // API refuses to save one, and a save made before stays manageable.
  const canSave =
    isSaved || !reportTarget || backendRecipe?.status === 'PUBLISHED';
  const saveRefusal = canSave ? undefined : t('recipes.saveOncePublished');
  const showHeartIcon = isInFavorites || !savedFolder;
  const showFolderIcon = isInOtherFolder || !savedFolder;

  // Saved in Favorites: manage it. Otherwise one press files it there, a move
  // for one saved in no folder, as saving it again keeps the save it has.
  const handleHeartPress = () => {
    if (busy) return;
    if (isInFavorites) openSheet({ type: 'manage' });
    else if (isSaved) void handleUpdateFolder(DEFAULT_RECIPE_FOLDER);
    else void handleSaveRecipe(DEFAULT_RECIPE_FOLDER);
  };

  // Saved: manage it. Otherwise save it with a folder, tags and notes.
  const handleFolderPress = () => {
    if (busy) return;
    openSheet({ type: isSaved ? 'manage' : 'save' });
  };

  // Fork a recipe into an editable copy, then open the new copy.
  const handleForkRecipe = async () => {
    if (!recipeId) return;
    const newId = await forkRecipe(recipeId);
    if (newId) toRecipeDetail({ recipeId: newId });
  };

  return [
    ...(showHeartIcon
      ? [
          {
            icon: isInFavorites ? 'heart' : 'heart-outline',
            accessibilityLabel: isInFavorites
              ? t('recipes.unfavoriteA11y')
              : t('recipes.favoriteA11y'),
            onPress: handleHeartPress,
            tone: isInFavorites ? 'favorite' : undefined,
            loading: busy,
            disabledReason: saveRefusal,
            testID: recipesTestIDs.heartButton,
          } satisfies HeaderAction,
        ]
      : []),
    ...(recipeId
      ? [
          {
            icon: 'calendar-outline',
            onPress: () => openSheet({ type: 'mealPlan' }),
            accessibilityLabel: t('recipes.addToMealPlanA11y'),
            testID: recipesTestIDs.mealPlanButton,
          } satisfies HeaderAction,
        ]
      : []),
    ...(isOwner && recipeId
      ? [
          {
            icon: 'create-outline',
            accessibilityLabel: t('labels.edit'),
            onPress: () => toRecipeEdit({ recipeId }),
            testID: recipesTestIDs.editButton,
          } satisfies HeaderAction,
        ]
      : []),
    // With no account there is nobody to publish to.
    ...(isOwner && recipeId && !withoutAccount
      ? [
          {
            // A draft is submitted for review; one in review or published
            // goes back to a draft.
            icon: PUBLISH_ACTION_ICON[status],
            onPress: () => {
              void setSubmitted(recipeId, status === 'DRAFT');
            },
            loading: publishing,
            accessibilityLabel: t(PUBLISH_ACTION_LABEL[status]),
            testID: recipesTestIDs.publishButton,
          } satisfies HeaderAction,
        ]
      : []),
    ...(canFork
      ? [
          {
            icon: 'git-branch-outline',
            onPress: () => {
              void handleForkRecipe();
            },
            loading: forking,
            accessibilityLabel: t('recipes.forkA11y'),
            testID: recipesTestIDs.forkButton,
          } satisfies HeaderAction,
        ]
      : []),
    ...(showFolderIcon
      ? [
          {
            icon: isInOtherFolder ? 'folder' : 'folder-outline',
            accessibilityLabel: t('folderPicker.selectFolder'),
            onPress: handleFolderPress,
            disabled: busy,
            disabledReason: saveRefusal,
            testID: recipesTestIDs.folderButton,
          } satisfies HeaderAction,
        ]
      : []),
    ...(reportTarget
      ? [
          {
            icon: 'flag-outline',
            accessibilityLabel: t('reports.reportRecipe'),
            onPress: () => openSheet({ type: 'report', target: reportTarget }),
            testID: recipesTestIDs.reportButton,
          } satisfies HeaderAction,
        ]
      : []),
    // With no account nothing is suggested.
    ...(recipeId && displayData && !withoutAccount
      ? [
          {
            icon: keptOut ? 'thumbs-up-outline' : 'thumbs-down-outline',
            accessibilityLabel: keptOut
              ? t('recipes.suggestAgainA11y')
              : t('recipes.dontSuggestA11y'),
            onPress: () => {
              const change = keptOut ? allow : dismiss;
              change({ id: recipeId, name: displayData.title });
            },
            disabledReason:
              keptOut === 'rated'
                ? t('recipes.ratedOutOfSuggestions')
                : undefined,
            testID: recipesTestIDs.suggestButton,
          } satisfies HeaderAction,
        ]
      : []),
  ];
}
