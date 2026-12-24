import { useImageUpload } from '#hooks/data/useImageUpload';
import { ImageUploadPurpose } from '#graphql/generated/schemaTypes';
import { useTranslation } from '#i18n';
import type { RecipePhoto } from '#features/recipes/domain/recipeContent';
import type { ImageFile } from '#types/media';

/** A picked photo, uploaded as a recipe's: the save sends its key. */
export function useRecipePhotoUpload() {
  const { t } = useTranslation('recipes');
  const { uploadOne, uploading } = useImageUpload();

  /** The recipe's new photo; null when it did not go up, which the person was told. */
  const upload = async (file: ImageFile): Promise<RecipePhoto | null> => {
    const uploadKey = await uploadOne(
      file,
      ImageUploadPurpose.RecipeImage,
      t('errors.uploadFailedTitle'),
    );
    return uploadKey ? { uri: file.uri, uploadKey } : null;
  };

  return { upload, uploading };
}
