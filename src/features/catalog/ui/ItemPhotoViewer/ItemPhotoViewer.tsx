import React, { useEffect, useState } from 'react';
import { useModalPresence } from '#components/providers/OverlayBackdropProvider';
import { AppModal } from '#components/atoms/AppModal';
import { IconButton } from '#components/atoms/IconButton';
import { GesturePressable } from '#components/atoms/GesturePressable';
import {
  View,
  FlatList,
  StatusBar,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useTranslation } from '#i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useTapGesture,
  useExclusiveGestures,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { Icon } from '#components/atoms/Icon';
import { CachedImage } from '#components/atoms/CachedImage';
import type { ItemPhoto } from '#domain/image';
import { photoDisplayUrl } from '#utils/imageUtils';
import { useMarkPrimaryItemImage } from '#features/catalog/hooks/useMarkPrimaryItemImage';
import { useReportWrongPhoto } from '#features/catalog/hooks/useReportWrongPhoto';
import { writesItemDirectly } from '#domain/itemWriteAccess';
import { PhotoCredit } from '#features/catalog/ui/PhotoCredit';
import { photoCaption } from '#features/catalog/utils/photoCaption';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { useOpening } from '#hooks/ui/useOpening';

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
/**
 * Scale within this of 1x counts as fit-to-screen, snapped to exactly
 * MIN_SCALE. A pinch settles on a float, so a 1.02 that looks unzoomed would
 * otherwise read as "zoomed" and kill both paging and tap-to-close.
 */
const ZOOM_EPSILON = 0.01;

/**
 * At scale s the content overflows by `extent * (s - 1)`, half per side.
 * Unclamped, a drag walks the photo off screen and `savedX/Y` persist a black
 * modal, unrecoverable since paging is disabled while zoomed.
 */
function clampPan(value: number, extent: number, scaleValue: number): number {
  'worklet';
  const limit = Math.max(0, (extent * (scaleValue - 1)) / 2);
  return Math.min(Math.max(value, -limit), limit);
}

interface ItemPhotoViewerProps {
  visible: boolean;
  /** The photos the carousel renders, in the same order. */
  photos: readonly ItemPhoto[];
  /** Page to open on — the photo the user tapped. */
  initialIndex: number;
  onClose: () => void;
  /**
   * The photos' item. Only the viewer's own private one (`writesItemDirectly`)
   * offers "set as main photo", which the app never takes on a public item, even
   * for an admin; a public one (`canSuggest`) offers "report wrong photo"
   * instead. Omitted means read-only — no affordance.
   */
  item?: (Parameters<typeof writesItemDirectly>[0] & { id: string }) | null;
  /**
   * A household entry's photo: "use this photo" on an approved photo other
   * than the one its entries show. Omitted means not offered.
   */
  entryPhoto?: {
    currentPhotoId: string | null;
    onUse: (photoId: string) => void;
  } | null;
}

type ItemPhotoViewerContentProps = Omit<ItemPhotoViewerProps, 'visible'>;

/** One opening, on the tapped photo, unzoomed. */
const ItemPhotoViewerContent: React.FC<ItemPhotoViewerContentProps> = ({
  photos,
  initialIndex,
  onClose,
  item,
  entryPhoto,
}) => {
  const { t } = useTranslation('catalog');
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(initialIndex);

  const total = photos.length;
  const canEdit = !!item && writesItemDirectly(item);
  const reportableItemId = item?.canSuggest === true ? item.id : null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <PhotoPager
        // Scrolled by page widths: a window of another width starts it again.
        key={width}
        photos={photos}
        index={index}
        onIndexChange={setIndex}
        width={width}
        height={height}
        onClose={onClose}
      />

      <IconButton
        name="close"
        size="md"
        tone="onScrim"
        onPress={onClose}
        accessibilityLabel={t('labels.close')}
        accessibilityRole="button"
        filled={{ size: 'lg', tone: 'scrim' }}
        style={[styles.closeButton, { top: insets.top + 8 }]}
      />

      {/* box-none so the photo keeps receiving the taps that close it, while
            the action button inside still gets its own. */}
      <View
        style={[styles.caption, { bottom: insets.bottom + 16 }]}
        pointerEvents="box-none"
      >
        {!!canEdit && !!photos[index] && (
          <SetPrimaryAction photo={photos[index]} />
        )}
        {!!reportableItemId && !!photos[index] && (
          <ReportPhotoAction photo={photos[index]} itemId={reportableItemId} />
        )}
        {!!entryPhoto && !!photos[index] && (
          <UsePhotoAction
            photo={photos[index]}
            currentPhotoId={entryPhoto.currentPhotoId}
            onUse={entryPhoto.onUse}
          />
        )}
        <View style={styles.captionStack} pointerEvents="none">
          {!!photos[index] && <PhotoCaption photo={photos[index]} />}
          {total > 1 && (
            <View style={styles.captionRow}>
              <Text role="caption" style={styles.captionText}>
                {t('itemPhotos.counter', { current: index + 1, total })}
              </Text>
            </View>
          )}
        </View>
        {!!photos[index] && <CurrentPhotoCredit photo={photos[index]} />}
      </View>
    </GestureHandlerRootView>
  );
};

/**
 * Fullscreen, pinch-zoomable photo viewer — the hero band crops to 280pt, so a
 * label is only legible here. Paging is disabled while zoomed, so a pan on a
 * magnified photo moves the image instead of flicking to the next one.
 */
export const ItemPhotoViewer: React.FC<ItemPhotoViewerProps> = ({
  visible,
  ...content
}) => {
  const opening = useOpening(visible);
  const [shownId, setShownId] = useState<number>();
  useModalPresence(visible);

  return (
    <AppModal
      visible={visible}
      transparent={false}
      animationType="fade"
      onRequestClose={content.onClose}
      onShow={() => setShownId(opening?.id)}
    >
      {/* Black in either theme. iOS drops a style set before it has shown. */}
      {visible && shownId === opening?.id ? (
        <StatusBar barStyle="light-content" animated />
      ) : null}
      {opening ? (
        <ItemPhotoViewerContent key={opening.id} {...content} />
      ) : null}
    </AppModal>
  );
};

interface PhotoPagerProps {
  photos: readonly ItemPhoto[];
  index: number;
  onIndexChange: (index: number) => void;
  width: number;
  height: number;
  onClose: () => void;
}

/** The photos side by side, one to a page, opening on `index`. */
const PhotoPager: React.FC<PhotoPagerProps> = ({
  photos,
  index,
  onIndexChange,
  width,
  height,
  onClose,
}) => {
  const [zoomed, setZoomed] = useState(false);

  const handleMomentumEnd = (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / width);
    if (next !== index) onIndexChange(next);
  };

  return (
    <FlatList
      data={photos}
      horizontal
      pagingEnabled
      scrollEnabled={!zoomed}
      showsHorizontalScrollIndicator={false}
      onMomentumScrollEnd={handleMomentumEnd}
      initialScrollIndex={index}
      getItemLayout={(_, i) => ({
        length: width,
        offset: width * i,
        index: i,
      })}
      keyExtractor={(_, i) => String(i)}
      renderItem={({ item, index: pageIndex }) => (
        <ZoomablePhoto
          photo={item}
          width={width}
          height={height}
          isActive={pageIndex === index}
          onZoomChange={setZoomed}
          onClose={onClose}
        />
      )}
    />
  );
};

/** One zoomable page. Owns its own transform state. */
const ZoomablePhoto: React.FC<{
  photo: ItemPhoto;
  width: number;
  height: number;
  isActive: boolean;
  onZoomChange: (zoomed: boolean) => void;
  onClose: () => void;
}> = ({ photo, width, height, isActive, onZoomChange, onClose }) => {
  const { t } = useTranslation('catalog');

  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  /**
   * Drives `pan.enabled`. Disabling is the ONLY way to stop the handler
   * stealing the drag — an `onUpdate` that early-returns still activates, and
   * activation alone cancels the enclosing pager's pan.
   */
  const panEnabled = useSharedValue(false);

  // Leaving the page drops its magnification, so returning to it later starts
  // fit-to-screen rather than wherever the last pan happened to end.
  useEffect(() => {
    if (isActive) return;
    scale.set(1);
    savedScale.set(1);
    translateX.set(0);
    translateY.set(0);
    savedX.set(0);
    savedY.set(0);
    panEnabled.set(false);
  }, [
    isActive,
    scale,
    savedScale,
    translateX,
    translateY,
    savedX,
    savedY,
    panEnabled,
  ]);

  // Pre-defined in RN scope: `scheduleOnRN` cannot serialize a closure created
  // at the worklet call site, and function references do not survive the
  // worklet boundary.
  const markZoomed = () => onZoomChange(true);
  const markUnzoomed = () => onZoomChange(false);
  const closeFromTap = () => onClose();

  const pinch = usePinchGesture({
    onUpdate: event => {
      // Allow a little overshoot below 1x so the pinch feels elastic; onDeactivate
      // settles it back to the clamped range.
      scale.set(
        Math.min(
          Math.max(savedScale.get() * event.scale, MIN_SCALE * 0.6),
          MAX_SCALE,
        ),
      );
    },
    onDeactivate: () => {
      const settled = Math.min(Math.max(scale.get(), MIN_SCALE), MAX_SCALE);
      // Snap the near-1x band to exactly 1 so every later comparison is exact.
      const next = settled <= MIN_SCALE + ZOOM_EPSILON ? MIN_SCALE : settled;
      scale.set(withTiming(next));
      savedScale.set(next);
      if (next === MIN_SCALE) {
        translateX.set(withTiming(0));
        translateY.set(withTiming(0));
        savedX.set(0);
        savedY.set(0);
        panEnabled.set(false);
        scheduleOnRN(markUnzoomed);
      } else {
        // Zooming back out can leave the photo further off-centre than the new
        // scale allows; pull it back inside before the user notices a gap.
        const x = clampPan(translateX.get(), width, next);
        const y = clampPan(translateY.get(), height, next);
        translateX.set(withTiming(x));
        translateY.set(withTiming(y));
        savedX.set(x);
        savedY.set(y);
        panEnabled.set(true);
        scheduleOnRN(markZoomed);
      }
    },
  });

  const pan = usePanGesture({
    averageTouches: true,
    // Only a magnified photo pans; at fit-to-screen the drag belongs to the
    // pager, and only a disabled handler leaves it there.
    enabled: panEnabled,
    onUpdate: event => {
      const current = savedScale.get();
      translateX.set(
        clampPan(savedX.get() + event.translationX, width, current),
      );
      translateY.set(
        clampPan(savedY.get() + event.translationY, height, current),
      );
    },
    onDeactivate: () => {
      savedX.set(translateX.get());
      savedY.set(translateY.get());
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      if (savedScale.get() > MIN_SCALE + ZOOM_EPSILON) {
        scale.set(withTiming(MIN_SCALE));
        translateX.set(withTiming(0));
        translateY.set(withTiming(0));
        savedScale.set(MIN_SCALE);
        savedX.set(0);
        savedY.set(0);
        panEnabled.set(false);
        scheduleOnRN(markUnzoomed);
      } else {
        scale.set(withTiming(DOUBLE_TAP_SCALE));
        savedScale.set(DOUBLE_TAP_SCALE);
        panEnabled.set(true);
        scheduleOnRN(markZoomed);
      }
    },
  });

  const singleTap = useTapGesture({
    numberOfTaps: 1,
    onActivate: () => {
      // Tap-to-dismiss only at fit-to-screen: while zoomed a stray tap should
      // not throw away the position the user just worked to reach.
      if (savedScale.get() <= MIN_SCALE + ZOOM_EPSILON) {
        scheduleOnRN(closeFromTap);
      }
    },
  });

  const zoomAndPan = useSimultaneousGestures(pinch, pan);
  // Order is priority: a second tap must not be consumed by singleTap first.
  const composed = useExclusiveGestures(doubleTap, zoomAndPan, singleTap);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { scale: scale.get() },
    ],
  }));

  return (
    <GestureDetector gesture={composed}>
      <View style={[styles.page, { width, height }]}>
        <Animated.View style={animatedStyle}>
          <CachedImage
            /*
             * 'xlarge' is the one PreferredSize with no rendition, so it is the
             * original upload; anything else hands the zoom the 512px variant,
             * where a nutrition panel is unreadable even at 4x.
             */
            uri={photoDisplayUrl(photo, 'xlarge')}
            style={{ width, height }}
            /*
             * TurboImage decodes at 2x displaySize, so this yields ~4x the
             * screen width in pixels — enough to stay sharp at MAX_SCALE while
             * still bounding the bitmap.
             */
            displaySize={width * (MAX_SCALE / 2)}
            resizeMode="contain"
            accessibilityLabel={
              photoCaption(photo.perspective, t) ?? t('itemPhotos.photo')
            }
          />
        </Animated.View>
      </View>
    </GestureDetector>
  );
};

/**
 * "Set as main photo", or a static badge once it is the hero. Rendered only for
 * the viewer's own private item and APPROVED photos — the server refuses to promote a PENDING
 * one, so the affordance could only produce a ValidationError.
 */
const SetPrimaryAction: React.FC<{ photo: ItemPhoto }> = ({ photo }) => {
  const { t } = useTranslation('catalog');
  const { markPrimary, loading } = useMarkPrimaryItemImage();
  if (photo.status !== 'APPROVED') return null;

  if (photo.isPrimary) {
    return (
      <View style={styles.primaryBadge}>
        <Icon name="star" size="2xsPlus" tone="rating" />
        <Text role="label" style={styles.captionText}>
          {t('itemPhotos.mainPhoto')}
        </Text>
      </View>
    );
  }

  return (
    <GesturePressable
      style={styles.captionAction}
      onPress={() => {
        void markPrimary(photo.id);
      }}
      /* Deliberately not `disabled={loading}`: this is a one-shot promote, and
         a disabled button reads as a dead tap. The re-render that follows a
         success swaps this for the badge. */
      accessibilityRole="button"
      accessibilityState={{ busy: loading }}
      accessibilityLabel={t('itemPhotos.setAsMain')}
    >
      <Icon name="star-outline" size="2xsPlus" tone="onScrim" />
      <Text role="label" style={styles.captionText}>
        {t('itemPhotos.setAsMain')}
      </Text>
    </GesturePressable>
  );
};

/**
 * "Report wrong photo" on a public item's APPROVED photo. A PENDING one is the
 * viewer's own submission, the one photo they would never be reporting.
 */
const ReportPhotoAction: React.FC<{
  photo: ItemPhoto;
  itemId: string;
}> = ({ photo, itemId }) => {
  const { t } = useTranslation('catalog');
  const { reportWrongPhoto, loading } = useReportWrongPhoto();
  if (photo.status !== 'APPROVED') return null;

  return (
    <GesturePressable
      style={styles.captionAction}
      onPress={() => reportWrongPhoto(itemId, photo.id)}
      accessibilityRole="button"
      accessibilityState={{ busy: loading }}
      accessibilityLabel={t('reportItem.wrongPhotoAction')}
      testID={catalogTestIDs.photoViewerReportButton}
    >
      <Icon name="flag-outline" size="2xsPlus" tone="onScrim" />
      <Text role="label" style={styles.captionText}>
        {t('reportItem.wrongPhotoAction')}
      </Text>
    </GesturePressable>
  );
};

/**
 * "Use this photo" for a household's entries. An APPROVED photo only: the
 * server refuses a pending one, and the current choice is already in use.
 */
const UsePhotoAction: React.FC<{
  photo: ItemPhoto;
  currentPhotoId: string | null;
  onUse: (photoId: string) => void;
}> = ({ photo, currentPhotoId, onUse }) => {
  const { t } = useTranslation('catalog');
  if (photo.status !== 'APPROVED') return null;
  if (photo.id === currentPhotoId) return null;

  return (
    <GesturePressable
      style={styles.captionAction}
      onPress={() => onUse(photo.id)}
      accessibilityRole="button"
      accessibilityLabel={t('entryPhoto.useThisPhoto')}
      testID={catalogTestIDs.photoViewerUseButton}
    >
      <Icon name="checkmark-circle-outline" size="2xsPlus" tone="onScrim" />
      <Text role="label" style={styles.captionText}>
        {t('entryPhoto.useThisPhoto')}
      </Text>
    </GesturePressable>
  );
};

/** Perspective label + pending state for the photo currently on screen. */
const PhotoCaption: React.FC<{ photo: ItemPhoto }> = ({ photo }) => {
  const { t } = useTranslation('catalog');
  const label = photoCaption(photo.perspective, t);

  if (!label && photo.status !== 'PENDING') return null;

  return (
    <View style={styles.captionRow}>
      {!!label && (
        <Text role="bodyStrong" style={styles.captionText}>
          {label}
        </Text>
      )}
      {photo.status === 'PENDING' && (
        <View style={styles.pendingBadge}>
          <Icon name="time-outline" size="2xs" tone="onScrim" />
          <Text role="label" style={styles.captionText}>
            {t('itemPhotos.pendingReview')}
          </Text>
        </View>
      )}
    </View>
  );
};

/** The licence credit of the photo on screen; its links take taps. */
const CurrentPhotoCredit: React.FC<{ photo: ItemPhoto }> = ({ photo }) => {
  if (!photo.imageCredit) return null;
  return <PhotoCredit credit={photo.imageCredit} overPhoto />;
};

const styles = StyleSheet.create(theme => ({
  root: {
    flex: 1,
    backgroundColor: theme.colors.black,
  },
  page: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  closeButton: {
    position: 'absolute',
    right: theme.spacing.md,
  },
  caption: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  captionStack: {
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  captionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radii.full,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.onScrimSubtle,
    backgroundColor: theme.colors.overlays.dark,
  },
  primaryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radii.full,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.overlays.dark,
  },
  // A photo as tall as the window lies behind the caption, and may be white.
  captionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing['2xs'],
    borderRadius: theme.radii.full,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.overlays.dark,
  },
  captionText: {
    color: theme.colors.onScrim,
  },
  pendingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
}));
