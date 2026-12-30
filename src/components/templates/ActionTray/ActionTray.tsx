import React, {
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import {
  Keyboard,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { kitTestIDs } from '#components/testIDs';
import {
  BottomSheetScrollView,
  BottomSheetFooter,
  type BottomSheetFooterProps,
  type BottomSheetScrollViewMethods,
} from '@gorhom/bottom-sheet';
import { GesturePressable } from '#components/atoms/GesturePressable';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet as UnistylesStyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { Icon } from '#components/atoms/Icon';
import { createHostScrim } from '#components/atoms/HostScrim';
import {
  BarActions,
  gutterTargetGeometry,
} from '#components/molecules/BarActions';
import { useBackdropClaim } from '#components/providers/OverlayBackdropProvider';
import { useBottomSheetBackHandler } from '#hooks/ui/useBottomSheetBackHandler';
import {
  BottomSheetModal,
  type BottomSheetModalRef,
} from '#hooks/ui/useStandardBottomSheet';
import { useSheetBackdropOpacity } from '#hooks/ui/useSheetBackdropOpacity';
import { ActionTrayScrollContext } from './ActionTrayScrollContext';
import type { ActionTrayProps } from './types';
import type { Theme } from '#theme/themes';
import { useTranslation } from '#i18n';

// Detached sheets float this far above the screen bottom. The pinned footer takes
// NO `bottomInset` of its own — the detached container already lifts the whole
// sheet, and passing it twice leaves an empty band below the footer.
const BOTTOM_INSET = 30;

// GlobalBackdrop paints the dim instead; a `push` tray adds only its host's.
const NullBackdrop = () => null;

/** The close chip's drawn size; its target is the platform floor. */
const CLOSE_CHIP = 32;

/**
 * How far the close's target reaches past its chip: the start takes what the
 * last action's pulled target leaves of the header gap, the page gutter the rest.
 */
const closeTargetPull = (theme: Theme) => {
  const slack = theme.sizes.touchTarget.min - CLOSE_CHIP;
  const start = Math.min(
    theme.spacing.md - gutterTargetGeometry(theme).pull,
    slack,
  );
  return { start, end: slack - start, vertical: slack / 2 };
};

export const ActionTray: React.FC<ActionTrayProps> = ({
  visible,
  children,
  style,
  onDismiss,
  onOpen,
  title,
  headerActions,
  footer,
  showCloseButton = true,
  enableBackdrop = true,
  stackBehavior,
}) => {
  const { t } = useTranslation('common');
  const bottomSheetRef = useRef<BottomSheetModalRef>(null);
  const scrollRef = useRef<BottomSheetScrollViewMethods>(null);
  const [mounted, setMounted] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [isSettledOpen, setIsSettledOpen] = useState(false);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  // Driven by the sheet's own `animatedIndex`, so the dim moves in lockstep on
  // the UI thread. The claim's LIFECYCLE is tied to `mounted`, a React state
  // transition, so effect cleanup releases it deterministically — releasing off
  // gorhom's close events is racy, since navigation can interrupt the close and
  // those events never fire, leaking the dim and the tab bar reading it.
  const { animatedIndex, backdropOpacity } = useSheetBackdropOpacity();
  const [handleDismiss] = useState<() => void>(
    () => () => bottomSheetRef.current?.dismiss(),
  );
  const overHost = useSharedValue(false);
  useBackdropClaim(mounted && enableBackdrop, {
    opacity: backdropOpacity,
    onPress: handleDismiss,
    overHost,
  });
  const [hostScrim] = useState(() =>
    createHostScrim(backdropOpacity, overHost, handleDismiss),
  );

  // gorhom has no built-in back handling, so hardware back is wired explicitly —
  // navigating away with the tray mounted strands its backdrop and the tab bar.
  useBottomSheetBackHandler(bottomSheetRef, mounted);

  // Two gorhom signals, each of which can fire without the other: `onChange(-1)`
  // is skipped when a close interrupts an open animation that never settled, and
  // `onDismiss` never fires on a minimize (stackBehavior 'switch').
  // `dismissHandledRef` dedupes them so cleanup runs exactly once.
  const dismissHandledRef = useRef(false);
  const handleClosed = () => {
    if (dismissHandledRef.current) return;
    dismissHandledRef.current = true;
    setMounted(false);
    onDismiss();
  };

  useEffect(() => {
    if (mounted) {
      dismissHandledRef.current = false;
      // A field focused on the screen beneath keeps its keyboard over the tray.
      Keyboard.dismiss();
      bottomSheetRef.current?.present();
    }
  }, [mounted]);

  // Covers navigation that doesn't go through a close, which would otherwise
  // strand the sheet and its backdrop. `NavigationContext` is read directly, not
  // via `useNavigation`, so ActionTray stays usable outside a navigator.
  const navigation = useContext(NavigationContext);
  const closeOnBlur = useEffectEvent(handleClosed);
  useEffect(() => {
    if (!navigation || !mounted) return;
    return navigation.addListener('blur', () => {
      closeOnBlur();
    });
  }, [navigation, mounted]);

  const handleSheetChanges = (index: number) => {
    if (index < 0) {
      handleClosed();
    } else {
      setIsSettledOpen(true);
    }
  };

  // `visible` presents the tray and takes it away. It is held mounted from
  // the opening until gorhom reports it closed, so the close animates.
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible && !mounted) {
      setIsSettledOpen(false);
      setMounted(true);
    }
  }
  const reportOpen = useEffectEvent(() => onOpen?.());
  useEffect(() => {
    if (mounted) reportOpen();
  }, [mounted]);
  useEffect(() => {
    if (!visible && mounted) bottomSheetRef.current?.dismiss();
  }, [visible, mounted]);

  // Rendered through gorhom's `handleComponent` slot so it stays pinned; its
  // measured height feeds the sheet's dynamic size. Returning null suppresses
  // gorhom's default grab handle rather than drawing an empty band.
  const hasHeader = !!title || !!headerActions?.length || showCloseButton;
  const renderHandle = () =>
    hasHeader ? (
      <View style={styles.header}>
        {title ? (
          <Text role="heading" accessibilityRole="header" tone="primary">
            {title}
          </Text>
        ) : null}
        <View style={styles.fill} />
        <BarActions actions={headerActions} placement="gutter" />
        {showCloseButton ? (
          // RNGH's `Pressable`, as `ActionMenuRow`: the handle is gorhom's
          // drag surface, which wins a touch from RN's on Android.
          <GesturePressable
            onPress={handleDismiss}
            style={styles.closeTarget}
            accessibilityRole="button"
            accessibilityLabel={t('labels.close')}
          >
            {({ pressed }) => (
              <View style={[styles.closeButton, pressed && styles.pressed]}>
                <Icon name="close" size="xs" tone="textSecondary" />
              </View>
            )}
          </GesturePressable>
        ) : null}
      </View>
    ) : null;

  // gorhom's `footerComponent` slot; `enableFooterMarginAdjustment` on the
  // scrollview reserves matching space so the last row never hides behind it.
  const renderFooter =
    footer != null
      ? (props: BottomSheetFooterProps) => (
          <BottomSheetFooter {...props}>
            <View style={styles.footer}>{footer}</View>
          </BottomSheetFooter>
        )
      : undefined;

  const handleScrollLayout = (event: LayoutChangeEvent) => {
    setViewportHeight(event.nativeEvent.layout.height);
  };
  const scrollToContentOffset = (y: number, animated = false) => {
    scrollRef.current?.scrollTo({ y, animated });
  };
  const scrollContextValue = {
    scrollToContentOffset,
    viewportHeight,
    isReady: isSettledOpen,
  };

  if (!mounted) return null;

  return (
    <BottomSheetModal
      ref={bottomSheetRef}
      detached={true}
      topInset={insets.top}
      bottomInset={BOTTOM_INSET}
      enableDynamicSizing={true}
      maxDynamicContentSize={height * 0.7}
      enablePanDownToClose={true}
      keyboardBlurBehavior="restore"
      stackBehavior={stackBehavior}
      backdropComponent={stackBehavior === 'push' ? hostScrim : NullBackdrop}
      handleComponent={renderHandle}
      footerComponent={renderFooter}
      animatedIndex={animatedIndex}
      onChange={handleSheetChanges}
      onDismiss={handleClosed}
      style={[styles.modal, style]}
      backgroundStyle={styles.background}
    >
      {/* `BottomSheetScrollView` is the single content-height source for
            dynamic sizing: short content hugs its height (no scroll), long
            content scrolls within `maxDynamicContentSize`. Never nest another
            scrollable in `children` — two content-height sources break dynamic
            sizing (the nested scroll view reports its full, unbounded content
            height and the sheet overflows). */}
      <BottomSheetScrollView
        ref={scrollRef}
        testID={kitTestIDs.actionTrayScroll}
        onLayout={handleScrollLayout}
        contentContainerStyle={
          footer != null ? styles.contentWithFooter : styles.content
        }
        showsVerticalScrollIndicator={false}
        enableFooterMarginAdjustment={footer != null}
      >
        <ActionTrayScrollContext.Provider value={scrollContextValue}>
          {children}
        </ActionTrayScrollContext.Provider>
        {/* Consistent gap between the content and the pinned footer (a real
              element, so it doesn't depend on gorhom reading the content
              container's padding). */}
        {footer != null ? <View style={styles.footerGap} /> : null}
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
};

const styles = UnistylesStyleSheet.create(theme => ({
  modal: {
    marginHorizontal: '2.5%', // Creates 95% width centered
    borderRadius: theme.radii.xl,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.borderLight,
    ...theme.shadows.trayTop,
  },
  background: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.xl,
    borderCurve: 'continuous',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    // Holds the last action's pulled target and the close's, side by side.
    gap: theme.spacing.md,
    paddingTop: theme.spacing.lg,
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: theme.spacing.md,
  },
  fill: {
    flex: 1,
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
  // Laid out at the chip's size, so the header spaces what is drawn.
  closeTarget: {
    minWidth: theme.sizes.touchTarget.min,
    minHeight: theme.sizes.touchTarget.min,
    justifyContent: 'center',
    paddingStart: closeTargetPull(theme).start,
    marginStart: -closeTargetPull(theme).start,
    marginEnd: -closeTargetPull(theme).end,
    marginVertical: -closeTargetPull(theme).vertical,
  },
  closeButton: {
    width: CLOSE_CHIP,
    height: CLOSE_CHIP,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    paddingTop: 0,
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: theme.spacing.lg,
  },
  // With a pinned footer the bottom gap is `footerGap` plus gorhom's height
  // reserve, so the content container adds no bottom pad of its own.
  contentWithFooter: {
    paddingTop: 0,
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: 0,
  },
  footerGap: {
    height: theme.spacing.md,
  },
  footer: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.borderLight,
    borderBottomLeftRadius: theme.radii.xl,
    borderBottomRightRadius: theme.radii.xl,
  },
}));
