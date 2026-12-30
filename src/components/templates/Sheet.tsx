import React, { useLayoutEffect, useState } from 'react';
import type { ScrollViewProps, StyleProp, ViewStyle } from 'react-native';
import { View } from 'react-native';
import {
  BottomSheetHandle,
  BottomSheetScrollView,
  type BottomSheetHandleProps,
  type BottomSheetModalProps,
} from '@gorhom/bottom-sheet';
import { StyleSheet } from 'react-native-unistyles';
import { KEYBOARD_TAPS } from '#components/atoms/keyboardTaps';
import { Title } from '#components/atoms/Title';
import { BarActions, type BarAction } from '#components/molecules/BarActions';
import {
  BottomSheetModal,
  useStandardBottomSheet,
  type UseStandardBottomSheetOptions,
} from '#hooks/ui/useStandardBottomSheet';
import { useFocusedFieldInView } from '#hooks/ui/useFocusedFieldInView';
import { ScrollToViewProvider } from '#context/ScrollToViewContext';
import {
  SheetHeaderOutlet,
  SheetHeaderStoreProvider,
  useSheetHeaderStore,
  type SheetHeaderStore,
} from './SheetHeaderSlot';
import { SheetCloseGuardProvider, useSheetCloseGuard } from './SheetCloseGuard';
import { kitTestIDs } from '#components/testIDs';

export type SheetMode = 'view' | 'form' | 'list';

/** The content's own style: its sides are the sheet's, on the page gutter. */
type SheetContentStyle = ViewStyle & {
  padding?: never;
  paddingHorizontal?: never;
  paddingLeft?: never;
  paddingRight?: never;
  paddingStart?: never;
  paddingEnd?: never;
  paddingInline?: never;
  paddingInlineStart?: never;
  paddingInlineEnd?: never;
};

/**
 * The sheet's bar in gorhom's handle slot, which gorhom measures into a
 * content-sized sheet's height and holds above the content's scroll. gorhom
 * renders it as a component, so it is made once per sheet and reads the bar
 * from `bar`: a new one each render would remount the header.
 */
function createSheetBar(bar: SheetHeaderStore) {
  return function SheetBar(props: BottomSheetHandleProps) {
    return (
      <View testID={kitTestIDs.sheetBar}>
        {/* Painted, but no TalkBack stop: a sheet closes by its controls or Back. */}
        <BottomSheetHandle {...props} accessible={false} />
        <SheetHeaderOutlet store={bar} />
      </View>
    );
  };
}

/**
 * gorhom options a sheet sets beyond the standard ones: `push` to stack over
 * (and dim) a host sheet, an Android keyboard that resizes. A key left out keeps
 * the standard value. Input its content holds is guarded by `useSheetUnsavedInput`.
 */
export type SheetModalOptions = Pick<
  BottomSheetModalProps,
  | 'stackBehavior'
  | 'android_keyboardInputMode'
  | 'keyboardBlurBehavior'
  | 'enableContentPanningGesture'
>;

interface SheetFrameProps
  extends Omit<UseStandardBottomSheetOptions, 'snapPoints'> {
  children: React.ReactNode;
  /** The sheet's stops. Without them it sizes to its content. */
  snapPoints?: UseStandardBottomSheetOptions['snapPoints'];
  /**
   * `view` one scroll view, which a content-sized sheet takes its height from
   * and which scrolls once the content passes the window; `form` the same for
   * inputs, sized to its content so gorhom lifts it above the keyboard; `list`
   * the child unwrapped, for content that scrolls itself and so needs the
   * modal's height.
   */
  mode?: SheetMode;
  /**
   * Style for the content container; the standard bottom inset is appended
   * automatically. Ignored by `list`, whose child owns its own container.
   */
  contentContainerStyle?: StyleProp<SheetContentStyle>;
  /** Outer style for the scroll view. Ignored by `list`. */
  style?: StyleProp<ViewStyle>;
  /** Ignored by `list`. Default `false`. */
  showsVerticalScrollIndicator?: boolean;
  /** The sheet's bar, `SheetHeader`, held above the content in every mode. */
  header?: React.ReactNode;
  /**
   * The content renders its own bar through `SheetHeaderSlot`, held in the
   * same place as `header`: for a form whose state owns the bar's handlers.
   */
  headerFromContent?: boolean;
  /** The row above the content. Omit when the content names itself. */
  title?: string;
  /** Actions beside the title, icon or text. */
  actions?: BarAction[];
  modalOptions?: SheetModalOptions;
  /**
   * Who clears the home indicator in `list`: the container (default), or the
   * content, when each of its steps pads its own scroll content.
   */
  bottomInset?: 'container' | 'content';
}

type SnapPoint = UseStandardBottomSheetOptions['snapPoints'][number];

/**
 * A form sheet names no stops: sized to its content, gorhom lifts it whole
 * above the keyboard. One that extends for the keyboard has one stop: gorhom
 * locks the content below its top stop, so from a lower one it moves the sheet,
 * and a keyboard-aware scroll that measured the field first overshoots.
 */
type SheetStops =
  | { mode: 'form'; snapPoints?: [] }
  | {
      mode?: 'view' | 'list';
      keyboardBehavior: 'extend';
      snapPoints: [SnapPoint];
    }
  | { keyboardBehavior?: 'fillParent' | 'interactive'; snapPoints?: [] }
  | { mode?: 'view' | 'list'; keyboardBehavior?: 'fillParent' | 'interactive' };

export type SheetProps = SheetFrameProps & SheetStops;

/**
 * Structural wrapper for the common `visible`-boolean bottom sheet: runs
 * {@link useStandardBottomSheet}, holds the bar in gorhom's handle slot and
 * places `children` in the container for `mode`.
 */
export const Sheet: React.FC<SheetProps> = ({
  children,
  mode = 'view',
  contentContainerStyle,
  style,
  showsVerticalScrollIndicator = false,
  header,
  headerFromContent = false,
  title,
  actions,
  modalOptions,
  bottomInset = 'container',
  ...sheetOptions
}) => {
  const closeGuard = useSheetCloseGuard();
  const { snapPoints = [], enableDynamicSizing, ...options } = sheetOptions;
  const { stackBehavior, ...gorhomOptions } = modalOptions ?? {};
  const {
    ref,
    modalProps,
    contentContainerStyle: insetStyle,
  } = useStandardBottomSheet({
    ...options,
    snapPoints,
    enableDynamicSizing:
      snapPoints.length === 0 || enableDynamicSizing === true,
    discardGuard: closeGuard,
    stackBehavior,
  });

  const headerStore = useSheetHeaderStore();
  const barStore = useSheetHeaderStore();
  const [SheetBar] = useState(() => createSheetBar(barStore));
  // gorhom renders its handle outside the content, so the bar takes the
  // sheet's close guard itself: its close asks before dropping held input.
  const bar = (
    <SheetCloseGuardProvider value={closeGuard}>
      {headerFromContent ? <SheetHeaderOutlet store={headerStore} /> : header}
      {title || actions?.length ? (
        <View style={styles.titleRow} testID={kitTestIDs.sheetTitleRow}>
          {!!title && <Title style={styles.title}>{title}</Title>}
          <BarActions actions={actions} placement="gutter" />
        </View>
      ) : null}
    </SheetCloseGuardProvider>
  );
  // Every render: the bar closes over the owner's latest handlers.
  useLayoutEffect(() => {
    barStore.set(bar);
  });

  const {
    ref: scrollRef,
    onLayout: keepFieldInView,
    scrollTo,
  } = useFocusedFieldInView();

  // `KEYBOARD_TAPS` is stated, not inherited: neither gorhom nor
  // the keyboard-aware view supplies one, and RN's default spends the first
  // tap on dismissing the keyboard rather than on the control it landed on.
  const scrollProps: Pick<
    ScrollViewProps,
    'style' | keyof typeof KEYBOARD_TAPS | 'showsVerticalScrollIndicator'
  > = {
    style,
    ...KEYBOARD_TAPS,
    showsVerticalScrollIndicator,
  };
  // The content is a stack on the page gutter: the sheet spaces its blocks,
  // each carrying no outer margin of its own. One entry: gorhom's scroll views
  // `StyleSheet.compose` an array, which keeps two styles and drops the inset.
  // Probe: gorhomContentContainerStyle.library.test.ts.
  const containerStyle = [[styles.stack, contentContainerStyle, insetStyle]];

  // A list's child scrolls itself, in a plain flex parent: `BottomSheetView` is
  // absolutely positioned with no height, so a scrollable inside it never
  // scrolls. The inset keeps the last row clear of the home indicator.
  const content =
    mode === 'list' ? (
      <View style={[styles.fill, bottomInset === 'container' && insetStyle]}>
        {children}
      </View>
    ) : (
      <BottomSheetScrollView
        {...scrollProps}
        ref={scrollRef}
        onLayout={keepFieldInView}
        contentContainerStyle={containerStyle}
        testID={kitTestIDs.sheetScroll}
      >
        <ScrollToViewProvider value={scrollTo}>{children}</ScrollToViewProvider>
      </BottomSheetScrollView>
    );

  return (
    <BottomSheetModal
      ref={ref}
      {...modalProps}
      {...gorhomOptions}
      handleComponent={SheetBar}
    >
      <SheetCloseGuardProvider value={closeGuard}>
        {headerFromContent ? (
          <SheetHeaderStoreProvider value={headerStore}>
            {content}
          </SheetHeaderStoreProvider>
        ) : (
          content
        )}
      </SheetCloseGuardProvider>
    </BottomSheetModal>
  );
};

const styles = StyleSheet.create(theme => ({
  fill: { flex: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: theme.layout.stackGap,
  },
  title: {
    flex: 1,
  },
  stack: {
    paddingHorizontal: theme.layout.pageGutter,
    gap: theme.layout.stackGap,
  },
}));
