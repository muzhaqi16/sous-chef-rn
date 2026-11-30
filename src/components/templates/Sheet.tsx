import React, { useLayoutEffect, useState } from 'react';
import type { ScrollViewProps, StyleProp, ViewStyle } from 'react-native';
import { View, useWindowDimensions } from 'react-native';
import {
  BottomSheetHandle,
  BottomSheetScrollView,
  type BottomSheetHandleProps,
  type BottomSheetModalProps,
} from '@gorhom/bottom-sheet';
import { StyleSheet } from 'react-native-unistyles';
import { Title } from '#components/atoms/Title';
import { BarActions, type BarAction } from '#components/molecules/BarActions';
import {
  BottomSheetModal,
  useStandardBottomSheet,
  type UseStandardBottomSheetOptions,
} from '#hooks/ui/useStandardBottomSheet';
import { BottomSheetFormScrollView } from '#components/atoms/BottomSheetFormScrollView';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  SheetHeaderOutlet,
  SheetHeaderStoreProvider,
  useSheetHeaderStore,
  type SheetHeaderStore,
} from './SheetHeaderSlot';
import { SheetCloseGuardProvider, useSheetCloseGuard } from './SheetCloseGuard';

export type SheetMode = 'view' | 'form' | 'list';

/**
 * A phone keyboard takes under 40% of the screen, so gorhom's `interactive`
 * lift raises a sheet up to this share of it whole above the keyboard.
 */
const LIFTED_WHOLE = 0.6;

/** The tallest a sheet's snap points make it, as a share of the window. */
function tallestShare(
  snapPoints: readonly (string | number)[],
  windowHeight: number,
): number {
  return Math.max(
    0,
    ...snapPoints.map(point =>
      typeof point === 'number'
        ? point / windowHeight
        : parseDecimalInput(point.replace('%', '')) / 100,
    ),
  );
}

/**
 * The sheet's bar in gorhom's handle slot, which gorhom measures into a
 * content-sized sheet's height and holds above the content's scroll. gorhom
 * renders it as a component, so it is made once per sheet and reads the bar
 * from `bar`: a new one each render would remount the header.
 */
function createSheetBar(bar: SheetHeaderStore) {
  return function SheetBar(props: BottomSheetHandleProps) {
    return (
      <View>
        {/* Painted, but no TalkBack stop: a sheet closes by its controls or Back. */}
        <BottomSheetHandle {...props} accessible={false} />
        <SheetHeaderOutlet store={bar} />
      </View>
    );
  };
}

/**
 * gorhom options a sheet sets beyond the standard ones: `push` to stack over a
 * host sheet, an Android keyboard that resizes. A key left out keeps the
 * standard value. Input its content holds is guarded by `useSheetUnsavedInput`.
 */
export type SheetModalOptions = Pick<
  BottomSheetModalProps,
  | 'stackBehavior'
  | 'android_keyboardInputMode'
  | 'keyboardBlurBehavior'
  | 'enableContentPanningGesture'
>;

export interface SheetProps extends UseStandardBottomSheetOptions {
  children: React.ReactNode;
  /**
   * `view` one scroll view, which a content-sized sheet takes its height from
   * and which scrolls once the content passes the window; `form` the same for
   * inputs, keyboard-aware past `LIFTED_WHOLE`; `list` the child unwrapped, for
   * content that scrolls itself and so needs the modal's height.
   */
  mode?: SheetMode;
  /**
   * Style for the content container; the standard bottom inset is appended
   * automatically. Ignored by `list`, whose child owns its own container.
   */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** Outer style for the scroll view. Ignored by `list`. */
  style?: StyleProp<ViewStyle>;
  /** Ignored by `list`. Default `false`. */
  showsVerticalScrollIndicator?: boolean;
  /** Keyboard bottom offset override for `form`. Defaults to the
   *  density-scaled `theme.spacing.md` inside the scroll view. */
  bottomOffset?: number;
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
  bottomOffset,
  header,
  headerFromContent = false,
  title,
  actions,
  modalOptions,
  bottomInset = 'container',
  ...sheetOptions
}) => {
  const closeGuard = useSheetCloseGuard();
  // gorhom lifts a short sheet whole above the keyboard, so a keyboard-aware
  // scroll would make that room a second time and push the field out of view.
  // A taller form keeps its one stop and its scroll alone makes the room.
  const { height: windowHeight } = useWindowDimensions();
  const keyboardAware =
    mode === 'form' &&
    tallestShare(sheetOptions.snapPoints, windowHeight) > LIFTED_WHOLE;
  const {
    ref,
    modalProps,
    contentContainerStyle: insetStyle,
  } = useStandardBottomSheet({
    ...sheetOptions,
    ...(keyboardAware && { keyboardBehavior: 'extend' }),
    discardGuard: closeGuard,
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
        <View style={styles.titleRow}>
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

  // `keyboardShouldPersistTaps` is stated, not inherited: neither gorhom nor
  // the keyboard-aware view supplies one, and RN's default spends the first
  // tap on dismissing the keyboard rather than on the control it landed on.
  const scrollProps: Pick<
    ScrollViewProps,
    'style' | 'keyboardShouldPersistTaps' | 'showsVerticalScrollIndicator'
  > = {
    style,
    keyboardShouldPersistTaps: 'handled',
    showsVerticalScrollIndicator,
  };
  // The content is a stack on the page gutter: the sheet spaces its blocks,
  // each carrying no outer margin of its own. One entry: gorhom's scroll views
  // `StyleSheet.compose` an array, which keeps two styles and drops the inset.
  // Probe: gorhomContentContainerStyle.library.test.ts.
  const containerStyle = [[styles.stack, contentContainerStyle, insetStyle]];

  const content = (() => {
    if (mode === 'list') {
      // A plain flex parent: `BottomSheetView` is absolutely positioned with no
      // height, so a scrollable inside it never scrolls. The inset keeps the
      // last row clear of the home indicator.
      return (
        <View style={[styles.fill, bottomInset === 'container' && insetStyle]}>
          {children}
        </View>
      );
    }
    if (keyboardAware) {
      return (
        <BottomSheetFormScrollView
          {...scrollProps}
          contentContainerStyle={containerStyle}
          // Forwarded only when set: spreading `bottomOffset: undefined` would
          // override the scroll view's theme-mapped default.
          {...(bottomOffset !== undefined ? { bottomOffset } : {})}
        >
          {children}
        </BottomSheetFormScrollView>
      );
    }
    return (
      <BottomSheetScrollView
        {...scrollProps}
        contentContainerStyle={containerStyle}
      >
        {children}
      </BottomSheetScrollView>
    );
  })();

  return (
    <BottomSheetModal
      ref={ref}
      {...modalProps}
      {...modalOptions}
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
