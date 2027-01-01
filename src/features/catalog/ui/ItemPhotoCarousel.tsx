import React, { useState } from 'react';
import {
  View,
  FlatList,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewStyle,
} from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Pressable } from '#components/atoms/themedComponents';
import { Icon } from '#components/atoms/Icon';
import { IconButton } from '#components/atoms/IconButton';
import { CachedImage } from '#components/atoms/CachedImage';
import { galleryPhotos } from '#domain/image';
import { photoDisplayUrl } from '#utils/imageUtils';
import type { ItemPhoto } from '#domain/image';
import { PhotoCredit } from '#features/catalog/ui/PhotoCredit';
import { photoCaption } from '#features/catalog/utils/photoCaption';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { usePageColumn } from '#hooks/ui/usePageColumn';
import { useTextScale } from '#hooks/ui/useTextEnlarged';

// The current page's dot; the credit clears the pill it sets the height of.
const ACTIVE_DOT_SIZE = 10;

// The largest text scale at which a credit fits one line across a phone; past
// it the written credit would cover the photo.
const CREDIT_LINE_MAX_SCALE = 1.3;

interface ItemPhotoCarouselProps {
  /** `Item.photos`, in the server's gallery order. Capped at 6 for display. */
  photos: readonly ItemPhoto[] | null | undefined;
  /** Shown when the item has no photos yet (the single-asset `imageUrl`). */
  fallbackImageUrl?: string | null;
  /** A household's own photo, leading the item's: no viewer, no credit. */
  leadImageUrl?: string | null;
  /** Container style */
  style?: ViewStyle;
  /** Image height (default: 200) */
  imageHeight?: number;
  /** How the image fills its band (default: 'contain') */
  resizeMode?: 'cover' | 'contain';
  /**
   * Float the page dots over the photo, keeping the total height at
   * `imageHeight`, for a parent that overlaps the hero's bottom edge (e.g.
   * CollapsingHeroDetail's content card).
   */
  overlayDots?: boolean;
  /** Bottom offset of the floated dots (overlayDots only, default 8). */
  dotsBottomOffset?: number;
  /** The page now on screen, as a swipe settles on it (lead page included). */
  onPageChange?: (page: number) => void;
  /** Opens the fullscreen viewer at the tapped page. */
  onPhotoPress?: (index: number) => void;
  /**
   * Fired when the gallery has nothing left to show (a lone failed photo or a
   * failing `fallbackImageUrl`), so a host can collapse its hero band; never for
   * one bad photo among several, since the rest still render.
   */
  onUnrenderable?: () => void;
}

/**
 * Horizontally paged gallery — one page per REAL photo, since `Item.photos`
 * groups size renditions under their source. The hero band crops, so label
 * photos are only readable in the zoomable viewer `onPhotoPress` opens.
 */
export const ItemPhotoCarousel: React.FC<ItemPhotoCarouselProps> = ({
  photos,
  fallbackImageUrl,
  leadImageUrl,
  style,
  imageHeight = 200,
  resizeMode = 'contain',
  overlayDots = false,
  dotsBottomOffset = 8,
  onPageChange,
  onPhotoPress,
  onUnrenderable,
}) => {
  const { t } = useTranslation('catalog');
  const column = usePageColumn();
  const [pageWidth, setPageWidth] = useState(column.width);
  const [index, setIndex] = useState(0);

  const leadPages: CarouselPage[] = leadImageUrl
    ? [{ kind: 'lead', uri: leadImageUrl }]
    : [];
  // `photoIndex` stays the photo's own index, so the viewer it opens lines up.
  const photoPages = galleryPhotos(photos).map(
    (photo, photoIndex): CarouselPage => ({ kind: 'photo', photo, photoIndex }),
  );
  const pages = [...leadPages, ...photoPages];

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    if (width > 0 && width !== pageWidth) setPageWidth(width);
  };

  const handleMomentumEnd = (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    if (pageWidth <= 0) return;
    const next = Math.round(event.nativeEvent.contentOffset.x / pageWidth);
    if (next === index) return;
    setIndex(next);
    onPageChange?.(next);
  };

  // No gallery yet: render the item's single resolved asset, so an item whose
  // photos have not been migrated still shows its picture.
  if (pages.length === 0) {
    return (
      <View style={[styles.container, style]} onLayout={handleLayout}>
        {fallbackImageUrl ? (
          <PhotoFrame
            uri={fallbackImageUrl}
            width={pageWidth}
            height={imageHeight}
            resizeMode={resizeMode}
            onFailed={onUnrenderable}
          />
        ) : (
          <View style={[styles.placeholder, { height: imageHeight }]}>
            <Icon name="image-outline" size="xl" tone="textTertiary" />
          </View>
        )}
      </View>
    );
  }

  const showDots = pages.length > 1;
  // Floated dots lift a credit above them; dots below the photo leave it on the edge.
  const creditDotsOffset = overlayDots ? dotsBottomOffset : null;

  return (
    <View style={[styles.container, style]} onLayout={handleLayout}>
      <FlatList
        // Scrolled by page widths: another width starts it again on its page.
        key={pageWidth}
        initialScrollIndex={index}
        testID={catalogTestIDs.photoCarouselPages}
        data={pages}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleMomentumEnd}
        // Six full-width decodes held at once is real memory on low-end
        // Android; keep only the neighbours of the visible page realized.
        initialNumToRender={1}
        windowSize={3}
        maxToRenderPerBatch={2}
        getItemLayout={(_, i) => ({
          length: pageWidth,
          offset: pageWidth * i,
          index: i,
        })}
        keyExtractor={(_, i) => String(i)}
        renderItem={({ item: page }) =>
          page.kind === 'lead' ? (
            <PhotoFrame
              uri={page.uri}
              width={pageWidth}
              height={imageHeight}
              resizeMode={resizeMode}
              accessibilityLabel={t('itemPhotos.householdPhoto')}
              onFailed={pages.length === 1 ? onUnrenderable : undefined}
            />
          ) : (
            <PhotoPage
              photo={page.photo}
              width={pageWidth}
              height={imageHeight}
              resizeMode={resizeMode}
              creditDotsOffset={creditDotsOffset}
              showDots={showDots}
              onPress={
                onPhotoPress ? () => onPhotoPress(page.photoIndex) : undefined
              }
              onFailed={pages.length === 1 ? onUnrenderable : undefined}
            />
          )
        }
      />

      {/* Page dots: in-flow strip below the photo, or floated over its bottom
          edge (overlayDots) so the component stays imageHeight tall. */}
      {!!showDots &&
        (overlayDots ? (
          <View
            style={[styles.dotsOverlay, { bottom: dotsBottomOffset }]}
            pointerEvents="none"
          >
            <View style={styles.dotsPill}>
              {pages.map((_, i) => (
                <Dot key={i} isActive={i === index} />
              ))}
            </View>
          </View>
        ) : (
          <View style={styles.dotsContainer}>
            {pages.map((_, i) => (
              <Dot key={i} isActive={i === index} />
            ))}
          </View>
        ))}
    </View>
  );
};

type CarouselPage =
  | { kind: 'lead'; uri: string }
  | { kind: 'photo'; photo: ItemPhoto; photoIndex: number };

/** One photo's page, with its credit. */
const PhotoPage: React.FC<{
  photo: ItemPhoto;
  width: number;
  height: number;
  resizeMode: 'cover' | 'contain';
  creditDotsOffset: number | null;
  showDots: boolean;
  onPress?: () => void;
  onFailed?: () => void;
}> = ({
  photo,
  width,
  height,
  resizeMode,
  creditDotsOffset,
  showDots,
  onPress,
  onFailed,
}) => {
  const { t } = useTranslation('catalog');
  const label = photoCaption(photo.perspective, t) ?? undefined;
  const credit = photo.imageCredit;
  // The viewer writes the credit out in full, with its links.
  const creditOpensViewer = useTextScale() > CREDIT_LINE_MAX_SCALE && !!onPress;

  const frame = (
    <PhotoFrame
      // The band spans the screen, and a rendition (512px at most) is soft at
      // that width on a 3x phone, so it shows the original.
      uri={photoDisplayUrl(photo, 'xlarge')}
      width={width}
      height={height}
      resizeMode={resizeMode}
      // Inside the button that opens the viewer, the button names it.
      accessibilityLabel={onPress ? undefined : label}
      onFailed={onFailed}
    />
  );

  return (
    <View style={{ width, height }}>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="imagebutton"
          accessibilityLabel={
            label
              ? t('itemPhotos.viewPhotoLabeled', { perspective: label })
              : t('itemPhotos.viewPhoto')
          }
        >
          {frame}
        </Pressable>
      ) : (
        frame
      )}

      {/* box-none: a tap beside the credit still opens the viewer. */}
      {credit ? (
        <View
          style={styles.credit(creditDotsOffset, showDots)}
          pointerEvents="box-none"
        >
          {creditOpensViewer ? (
            <IconButton
              name="information-circle-outline"
              tone="onScrim"
              filled={{ size: 'md', tone: 'scrim' }}
              pulled
              onPress={onPress}
              accessibilityLabel={`${t('itemPhotos.credit', {
                source: credit.text,
              })} · ${credit.license}`}
              testID={catalogTestIDs.photoCreditButton}
            />
          ) : (
            <PhotoCredit credit={credit} overPhoto />
          )}
        </View>
      ) : null}
    </View>
  );
};

/** The image band itself, with its own load/error states. */
const PhotoFrame: React.FC<{
  uri: string;
  width: number;
  height: number;
  resizeMode: 'cover' | 'contain';
  accessibilityLabel?: string;
  onFailed?: () => void;
}> = ({ uri, width, height, resizeMode, accessibilityLabel, onFailed }) => {
  const [failed, setFailed] = useState(false);

  // Render-time reset: a new uri gets a fresh error state.
  const [prevUri, setPrevUri] = useState(uri);
  if (uri !== prevUri) {
    setPrevUri(uri);
    setFailed(false);
  }

  if (failed) {
    return (
      <View style={[styles.errorContainer, { width, height }]}>
        <Icon name="image-outline" size="xl" tone="textTertiary" />
      </View>
    );
  }

  return (
    <CachedImage
      uri={uri}
      style={{ width, height }}
      // The decode WIDTH: a band is wider than it is tall.
      displaySize={width}
      resizeMode={resizeMode}
      accessibilityLabel={accessibilityLabel}
      onError={() => {
        setFailed(true);
        onFailed?.();
      }}
    />
  );
};

const Dot: React.FC<{ isActive: boolean }> = ({ isActive }) => {
  const variantStyles = styles.useVariants({ active: isActive });
  return <View style={variantStyles.dot} />;
};

const styles = StyleSheet.create(theme => ({
  container: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    overflow: 'hidden',
    alignSelf: 'stretch',
  },
  placeholder: {
    width: '100%',
    backgroundColor: theme.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.background,
  },
  // On the photo's bottom edge, or above the floated dot pill: its active dot
  // and its padding above and below.
  credit: (dotsOffset: number | null, showDots: boolean) => ({
    position: 'absolute',
    left: theme.spacing.sm,
    right: theme.spacing.sm,
    alignItems: 'flex-end',
    bottom:
      dotsOffset === null
        ? theme.spacing.sm
        : dotsOffset +
          (showDots
            ? ACTIVE_DOT_SIZE + theme.spacing['2xs'] * 2 + theme.spacing.xs
            : 0),
  }),
  dotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    gap: theme.spacing.xs,
  },
  dotsOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  // Translucent backdrop keeps the dots legible over arbitrary photos.
  dotsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing['2xs'],
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.overlays.medium,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.border,
    variants: {
      active: {
        true: {
          backgroundColor: theme.colors.primary,
          width: ACTIVE_DOT_SIZE,
          height: ACTIVE_DOT_SIZE,
          borderRadius: theme.radii.full,
          borderCurve: 'continuous',
        },
      },
    },
  },
}));
