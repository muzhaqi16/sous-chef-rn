import React, { useState } from 'react';
import { logger } from '#utils/environment';
import { useTranslation } from '#i18n';
import { View, Image } from 'react-native';
import { alertService } from '#services/alertService';
import {
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  GestureDetector,
} from 'react-native-gesture-handler';
import { Button } from '#components/molecules/Button';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  clamp,
} from 'react-native-reanimated';
import type { StaticScreenProps } from '@react-navigation/native';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { usePageColumn } from '#hooks/ui/usePageColumn';
import { Icon } from '#components/atoms/Icon';
import { StyleSheet } from 'react-native-unistyles';
import { MAX_PROFILE_SIZE } from '#utils/imageValidation';
import ImageEditor from '@react-native-community/image-editor';
import type { ImageFile } from '#types/media';
import { errorService } from '#services/errorService';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { Text } from '#components/atoms/Text';
import { useSetPendingCroppedImage } from '#store/useAppStore';
import { profileTestIDs } from '#features/profile/testIDs';
import { LocalImage } from '#components/atoms/LocalImage';
import { Screen } from '#components/templates/Screen';
import { firstNonBlank } from '#domain/firstNonBlank';

interface Size {
  width: number;
  height: number;
}

/** How far the photo's short side reaches past the crop circle it fills. */
const FILL = 1.2;

/** A photo's size in crop circles; zero until the photo has loaded. */
const inCircles = ({ width, height }: Size): Size => {
  const shortSide = Math.min(width, height);
  if (!shortSide) return { width: 0, height: 0 };
  return {
    width: (width / shortSide) * FILL,
    height: (height / shortSide) * FILL,
  };
};

/** The square under the circle, in the photo's pixels; `moved` is in circles. */
const squareUnder = (
  photo: Size,
  scale: number,
  moved: { x: number; y: number },
) => {
  const circle = Math.min(photo.width, photo.height) / FILL / scale;
  const side = Math.min(circle, photo.width, photo.height);
  const start = (length: number, by: number) =>
    Math.max(
      0,
      Math.floor(Math.min(length / 2 - by * circle - side / 2, length - side)),
    );
  // A pixel less: Android rounds each edge to the sample it decodes.
  const cropped = Math.max(1, Math.floor(side) - 1);
  return {
    offset: { x: start(photo.width, moved.x), y: start(photo.height, moved.y) },
    size: { width: cropped, height: cropped },
  };
};

export const ImageCropScreen: React.FC<
  StaticScreenProps<{ imageFile: ImageFile }>
> = ({ route }) => {
  const { t } = useTranslation('profile');
  const { goBack } = useAppNavigation();
  const setPendingCroppedImage = useSetPendingCroppedImage();
  const { imageFile } = route.params;

  const [originalSize, setOriginalSize] = useState({ width: 0, height: 0 });
  const [isCropping, setIsCropping] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);

  const { width: pageWidth } = usePageColumn();
  const cropSize = Math.min(pageWidth * 0.8, 300);
  const photo = inCircles(originalSize);
  const imageSize = {
    width: photo.width * cropSize,
    height: photo.height * cropSize,
  };

  // `offset` is in crop circles, so a resized window keeps the photo's place.
  const scale = useSharedValue(1);
  const startScale = useSharedValue(1);
  const offset = useSharedValue({ x: 0, y: 0 });
  const startOffset = useSharedValue({ x: 0, y: 0 });

  // Get image dimensions when loaded
  const handleImageLoad = () => {
    setImageLoaded(true);

    Image.getSize(imageFile.uri, (width, height) => {
      if (__DEV__) {
        logger.debug('[ImageCrop] Image.getSize raw:', {
          width,
          height,
          uri: imageFile.uri,
        });
      }
      setOriginalSize({ width, height });
      // Reset transforms
      scale.set(1);
      startScale.set(1);
      offset.set({ x: 0, y: 0 });
      startOffset.set({ x: 0, y: 0 });
    });
  };

  // Create pinch gesture
  const pinch = usePinchGesture({
    onActivate: () => {
      startScale.set(scale.get());
    },
    onUpdate: e => {
      scale.set(clamp(startScale.get() * e.scale, 0.5, 3));
    },
  });

  // Create pan gesture
  const pan = usePanGesture({
    averageTouches: true,
    onActivate: () => {
      const currentOffset = offset.get();
      startOffset.set({ x: currentOffset.x, y: currentOffset.y });
    },
    onUpdate: e => {
      // The photo's edge stops at the circle's.
      const maxX = Math.max(0, (photo.width * scale.get() - 1) / 2);
      const maxY = Math.max(0, (photo.height * scale.get() - 1) / 2);

      const currentStartOffset = startOffset.get();
      const newX = clamp(
        currentStartOffset.x + e.translationX / cropSize,
        -maxX,
        maxX,
      );
      const newY = clamp(
        currentStartOffset.y + e.translationY / cropSize,
        -maxY,
        maxY,
      );

      offset.set({ x: newX, y: newY });
    },
  });

  // Compose gestures
  const composed = useSimultaneousGestures(pan, pinch);

  // Animated style
  const animatedStyle = useAnimatedStyle(() => {
    const currentOffset = offset.get();
    return {
      transform: [
        { translateX: currentOffset.x * cropSize },
        { translateY: currentOffset.y * cropSize },
        { scale: scale.get() },
      ],
    };
  });

  const handleCrop = () => {
    if (
      !imageSize.width ||
      !imageSize.height ||
      !originalSize.width ||
      !originalSize.height
    ) {
      alertService.alert(t('labels.error'), t('profile.imageNotLoaded'));
      return;
    }

    if (__DEV__) {
      logger.debug('[ImageCrop] handleCrop called:', {
        imageFileUri: imageFile.uri,
        imageFileType: imageFile.type,
        imageFileSize: imageFile.fileSize,
        imageSize,
        scale: scale.get(),
        offset: offset.get(),
      });
    }

    void executeWithLoadingState(
      async () => {
        // The size read as the photo loaded: Android can refuse a second read
        // of a content:// URI.
        const crop = squareUnder(originalSize, scale.get(), offset.get());
        const displaySize = { width: cropSize, height: cropSize };

        if (__DEV__) {
          logger.debug('[ImageCrop] Crop params:', {
            uri: imageFile.uri,
            ...crop,
            displaySize,
            originalSize,
          });
        }

        const { uri: croppedUri } = await ImageEditor.cropImage(imageFile.uri, {
          ...crop,
          displaySize,
          resizeMode: 'contain',
        });

        // Estimate file size for logging purposes only
        // Note: Cropping always reduces size, so no validation needed here.
        // Original image was already validated before cropping.
        const cropRatio =
          (crop.size.width * crop.size.height) /
          (originalSize.width * originalSize.height);
        const estimatedFileSize = imageFile.fileSize
          ? Math.floor(imageFile.fileSize * cropRatio * 0.8)
          : MAX_PROFILE_SIZE / 2; // Conservative estimate if original size unknown

        const croppedImage: ImageFile = {
          uri: croppedUri,
          fileName: `cropped_${
            firstNonBlank(imageFile.fileName) ?? 'profile.jpg'
          }`,
          fileSize: estimatedFileSize,
          type: firstNonBlank(imageFile.type) ?? 'image/jpeg',
        };

        setPendingCroppedImage(croppedImage);
        logger.debug('Stored cropped image in MMKV:', {
          uri: croppedUri,
          fileName: croppedImage.fileName,
          fileSize: estimatedFileSize,
          type: croppedImage.type,
        });

        goBack();
      },
      setIsCropping,
      error => {
        errorService.reportError(error, {
          operation: 'ImageCrop.cropImage',
          imageUri: imageFile.uri,
          originalSize,
          displaySize: imageSize,
        });
        alertService.alert(t('labels.error'), t('profile.cropImageFailed'));
      },
    );
  };

  const resetTransforms = () => {
    scale.set(withSpring(1));
    startScale.set(1);
    offset.set(withSpring({ x: 0, y: 0 }));
    startOffset.set({ x: 0, y: 0 });
  };

  return (
    <Screen
      // The crop area brings its own vertical room around the photo.
      leadIn={false}
      header={{
        title: t('profile.cropPhoto'),
        close: goBack,
        actions: [
          {
            icon: 'refresh',
            accessibilityLabel: t('a11y.resetCrop'),
            onPress: resetTransforms,
            disabled: isCropping,
            size: 'sm',
          },
        ],
      }}
      scroll="none"
    >
      <View style={styles.content}>
        <Text
          role="caption"
          align="center"
          tone="secondary"
          style={styles.instructions}
        >
          {!imageLoaded
            ? t('profile.loadingImage')
            : t('profile.cropInstructions')}
        </Text>

        <View style={styles.cropContainer}>
          {/* Crop overlay */}
          <View style={[styles.cropOverlay, styles.circle(cropSize)]} />

          {/* Image container with gesture detection */}
          <View style={[styles.imageContainer, styles.circle(cropSize)]}>
            {imageLoaded && imageSize.width > 0 ? (
              <GestureDetector gesture={composed}>
                <Animated.View
                  style={[
                    styles.animatedImageContainer,
                    styles.square(cropSize),
                    animatedStyle,
                  ]}
                >
                  <LocalImage
                    uri={imageFile.uri}
                    style={[styles.image, imageSize]}
                  />
                </Animated.View>
              </GestureDetector>
            ) : (
              <View style={[styles.cropSpinner, styles.square(cropSize)]}>
                <LocalImage
                  uri={imageFile.uri}
                  style={[styles.imageFallback, styles.square(cropSize)]}
                  onLoad={handleImageLoad}
                  testID={profileTestIDs.cropSourceImage}
                />
                <View style={styles.loadingIconContainer}>
                  <Icon tone="textSecondary" name="image-outline" size="xl" />
                </View>
              </View>
            )}
          </View>
        </View>

        <View style={styles.buttonContainer}>
          <Button
            title={isCropping ? t('profile.cropping') : t('profile.cropPhoto')}
            onPress={handleCrop}
            disabled={isCropping || !imageLoaded}
          />
        </View>
      </View>
    </Screen>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.xl,
  },
  instructions: {
    marginBottom: theme.spacing.xl,
  },
  cropContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  square: (size: number) => ({ width: size, height: size }),
  circle: (size: number) => ({
    width: size,
    height: size,
    borderRadius: size / 2,
  }),
  cropOverlay: {
    position: 'absolute',
    borderColor: theme.colors.primary,
    borderWidth: theme.borderWidth.medium,
    borderCurve: 'continuous',
    zIndex: theme.zIndex.elevated,
    backgroundColor: 'transparent',
    pointerEvents: 'none',
  },
  imageContainer: {
    overflow: 'hidden',
    borderCurve: 'continuous',
    backgroundColor: 'transparent',
  },
  animatedImageContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    // Its size is `imageSize`.
  },
  imageFallback: {
    opacity: 0.01, // Nearly invisible but still triggers onLoad
  },
  cropSpinner: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  loadingIconContainer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonContainer: {
    paddingTop: theme.spacing.xl,
    width: '100%',
  },
}));

export default ImageCropScreen;
