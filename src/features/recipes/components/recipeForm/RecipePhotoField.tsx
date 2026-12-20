import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { CachedImage } from '#components/atoms/CachedImage';
import { FormFieldWrapper } from '#components/atoms/FormFieldWrapper';
import { IconButton } from '#components/atoms/IconButton';
import { Loading } from '#components/molecules/Loading';
import { ImagePicker } from '#components/organisms/ImagePicker/ImagePicker';
import type { RecipePhoto } from '#features/recipes/domain/recipeContent';
import { useRecipePhotoUpload } from '#features/recipes/hooks/useRecipePhotoUpload';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { useIsApiUnavailable, useUsesWithoutAccount } from '#store/useAppStore';
import type { ImageFile } from '#types/media';

interface RecipePhotoFieldProps {
  value: RecipePhoto | null;
  onChange: (photo: RecipePhoto | null) => void;
}

/**
 * The recipe's one photo, uploaded as it is picked. Picking needs the server,
 * so offline or without an account it is off and says so; removing saves offline like any edit. A
 * capture's staged photo has nothing to show until the recipe is saved.
 */
export const RecipePhotoField: React.FC<RecipePhotoFieldProps> = ({
  value,
  onChange,
}) => {
  const { t } = useTranslation();
  const offline = useIsApiUnavailable();
  const withoutAccount = useUsesWithoutAccount();
  const { upload, uploading } = useRecipePhotoUpload();

  const pick = async (file: ImageFile) => {
    const photo = await upload(file);
    if (photo) onChange(photo);
  };
  const pickOff = offline || uploading;
  const staged = value !== null && value.uri === null;

  return (
    <FormFieldWrapper
      label={t('recipes.photo')}
      hint={
        withoutAccount
          ? t('recipes.photoNeedsAccount')
          : offline
          ? t('imageUpload.offlineError')
          : staged
          ? t('recipes.capturedPhotoKept')
          : undefined
      }
    >
      {value ? (
        <View>
          <ImagePicker onImageSelected={pick} disabled={pickOff}>
            <CachedImage
              uri={value.uri}
              style={styles.photo}
              testID={recipesTestIDs.recipeFormPhoto}
            />
          </ImagePicker>
          <IconButton
            name="close"
            size="2xsPlus"
            tone="onScrim"
            onPress={() => onChange(null)}
            accessibilityLabel={t('a11y.removePhoto')}
            accessibilityRole="button"
            disabled={uploading}
            filled={{ size: 'xs', tone: 'scrim' }}
            style={styles.remove}
          />
        </View>
      ) : (
        <ImagePicker onImageSelected={pick} disabled={pickOff} />
      )}
      {uploading ? (
        <Loading size="small" message={t('loading.uploading')} />
      ) : null}
    </FormFieldWrapper>
  );
};

const styles = StyleSheet.create(theme => ({
  photo: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surfaceVariant,
  },
  // The fill sits a step in from the corner; its floor-sized target is pulled
  // out by half the difference.
  remove: {
    position: 'absolute',
    top:
      theme.spacing.xs -
      (theme.sizes.touchTarget.min - theme.sizes.iconFill.xs) / 2,
    right:
      theme.spacing.xs -
      (theme.sizes.touchTarget.min - theme.sizes.iconFill.xs) / 2,
  },
}));
