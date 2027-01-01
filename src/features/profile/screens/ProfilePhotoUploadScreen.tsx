import React, { useState } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { alertService } from '#services/alertService';
import { useFocusEffect } from '@react-navigation/native';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { usePageColumn } from '#hooks/ui/usePageColumn';
import { Icon } from '#components/atoms/Icon';
import { StyleSheet } from 'react-native-unistyles';
import { usePhotoCapture } from '#hooks/device/usePhotoCapture';
import { MAX_PROFILE_SIZE } from '#utils/imageValidation';
import type { ImageFile } from '#types/media';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { useTakePendingCroppedImage } from '#store/useAppStore';
import { LocalImage } from '#components/atoms/LocalImage';
import { Screen } from '#components/templates/Screen';
import { useProfilePhotoUpload } from '#features/profile/hooks/useProfilePhotoUpload';

export const ProfilePhotoUploadScreen: React.FC = () => {
  const { t } = useTranslation('profile');
  const { goBack, toImageCrop } = useAppNavigation();
  const { uploadProfilePhoto } = useProfilePhotoUpload();
  const takePendingCroppedImage = useTakePendingCroppedImage();
  const { width: pageWidth } = usePageColumn();
  const avatarSize = Math.min(pageWidth * 0.6, 250);

  const [selectedImage, setSelectedImage] = useState<ImageFile | null>(null);
  const [croppedImage, setCroppedImage] = useState<ImageFile | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  // Collect whatever the crop screen left, once.
  useFocusEffect(() => {
    const pending = takePendingCroppedImage();
    if (pending) {
      setCroppedImage(pending);
    }
  });

  const { takePhoto, pickPhoto } = usePhotoCapture({
    maxBytes: MAX_PROFILE_SIZE,
  });

  const selectImage = ([imageFile]: ImageFile[]) => {
    if (!imageFile) return;
    setSelectedImage(imageFile);
    setCroppedImage(null);
  };

  const handleTakePhoto = async () => selectImage(await takePhoto());
  const handleSelectPhoto = async () => selectImage(await pickPhoto());

  const handleCropImage = () => {
    if (!selectedImage) return;

    toImageCrop({ imageFile: selectedImage });
  };

  const handleUpload = () => {
    const imageToUpload = croppedImage ?? selectedImage;
    if (!imageToUpload) return;

    void executeWithLoadingState(
      async () => {
        // A failed upload is alerted where it failed, with copy from its code.
        if (await uploadProfilePhoto(imageToUpload)) goBack();
      },
      setIsUploading,
      () => {
        alertService.alert(
          t('errors.uploadFailedTitle'),
          t('profile.updatePhotoFailed'),
        );
      },
    );
  };

  const handleRetake = () => {
    setSelectedImage(null);
    setCroppedImage(null);
  };

  return (
    <Screen
      scroll="none"
      header={{
        title: t('profile.uploadYourPhoto'),
        // Presented from the bottom, so it closes; an upload in flight holds it.
        close: () => {
          if (!isUploading) goBack();
        },
      }}
    >
      <View style={styles.content}>
        <Text role="bodyStrong" align="center" tone="secondary">
          {croppedImage
            ? t('profile.photoReadyToUpload')
            : selectedImage
            ? t('profile.tapCropToAdjust')
            : t('profile.choosePicturePersonalize')}
        </Text>

        <View style={styles.avatar}>
          <View style={[styles.avatarPreview, styles.circle(avatarSize)]}>
            {croppedImage || selectedImage ? (
              <LocalImage
                uri={croppedImage?.uri ?? selectedImage?.uri ?? ''}
                style={styles.avatarImage}
              />
            ) : (
              <Icon tone="textSecondary" name="person" size="3xl" />
            )}
          </View>

          {/* Show crop icon below image if not cropped yet */}
          {!!selectedImage && !croppedImage && (
            <IconButton
              name="crop"
              size="sm"
              tone="background"
              onPress={handleCropImage}
              accessibilityLabel={t('a11y.cropPhoto')}
              disabled={isUploading}
              style={styles.cropIconButton}
            />
          )}
        </View>

        {selectedImage ? (
          <View style={styles.buttonContainer}>
            <Button
              onPress={handleUpload}
              loading={isUploading}
              disabled={isUploading}
              title={
                isUploading ? t('loading.uploading') : t('profile.uploadPhoto')
              }
            />
            <Button
              variant="outline"
              onPress={handleRetake}
              disabled={isUploading}
              title={t('profile.chooseDifferentPhoto')}
            />
          </View>
        ) : (
          <View style={styles.buttonContainer}>
            <Button
              onPress={handleTakePhoto}
              disabled={isUploading}
              title={t('labels.takePhoto')}
            />
            <Button
              variant="outline"
              onPress={handleSelectPhoto}
              disabled={isUploading}
              title={t('profile.selectPhoto')}
            />
          </View>
        )}
      </View>
    </Screen>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
  },
  avatar: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    alignItems: 'center',
    marginBottom: 'auto',
    padding: theme.spacing.xl,
  },
  circle: (size: number) => ({
    width: size,
    height: size,
    borderRadius: size / 2,
  }),
  avatarPreview: {
    marginTop: theme.spacing['3xl'],
    alignItems: 'center',
    justifyContent: 'center',
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.medium,
    borderStyle: 'dashed',
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.primary,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: theme.radii.full,
    borderCurve: 'continuous',
  },
  cropIconButton: {
    marginTop: theme.spacing.md,
    width: 48,
    height: 48,
    borderRadius: theme.radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.primary,
    ...theme.shadows.md,
  },
  buttonContainer: {
    gap: theme.spacing.base,
  },
}));

export default ProfilePhotoUploadScreen;
