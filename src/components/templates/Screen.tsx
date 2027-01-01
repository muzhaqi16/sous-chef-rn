import React, { useRef, useState } from 'react';
import {
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { ScrollHandlerProcessed } from 'react-native-reanimated';
import {
  KeyboardStickyView,
  type KeyboardAwareScrollViewRef,
} from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet, UnistylesRuntime } from 'react-native-unistyles';
import {
  PlainScrollRefreshControl,
  ThemedKeyboardAwareScrollView,
} from '#components/atoms/themedComponents';
import {
  TabScreenHeader,
  type TitleSwitch,
} from '#components/molecules/TabScreenHeader';
import { DataStateView } from '#components/organisms/DataStateView';
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import type { BarAction } from '#components/molecules/BarActions';
import type { DataState } from '#hooks/app/useDataState';
import { PAGE_KEYBOARD_TAPS } from '#components/atoms/keyboardTaps';
import { useScrollClearance } from '#hooks/ui/useScrollClearance';
import {
  ScrollToViewProvider,
  type ScrollToView,
} from '#context/ScrollToViewContext';
import { bringIntoView } from '#hooks/ui/useFocusedFieldInView';
import { focusedFieldClearance } from '#theme/focusedFieldClearance';
import { kitTestIDs } from '#components/testIDs';
import { commonStyles } from '#styles/commonStyles';
import { ScreenHeader } from './ScreenHeader';

const NO_AUTOMATIC_INSET: ScrollViewProps['contentInsetAdjustmentBehavior'] =
  'never';

export interface ScreenHeaderConfig {
  /**
   * `standard` is the titled bar with a back control; `tab` is a root tab's
   * bar; `none` is a screen with no chrome. A hero screen is
   * `CollapsingHeroDetail`, not a variant.
   */
  variant?: 'standard' | 'tab' | 'none';
  title?: string;
  /**
   * The title names one of several things the user can switch between: it
   * shows a chevron, and pressing it opens the picker. No other control opens
   * the same picker.
   */
  switchable?: TitleSwitch;
  /** The trailing actions on either variant, icon or text — never a bare node. */
  actions?: BarAction[];
  /** A handler shows the back control; omit it for a root screen. */
  back?: () => void;
  /** A handler shows a close control instead of back — for a presented screen. */
  close?: () => void;
}

export interface ScreenRefresh {
  refreshing: boolean;
  onRefresh: () => void;
}

interface ScreenBaseProps {
  children: React.ReactNode;
  header?: ScreenHeaderConfig;
  /** Horizontal page inset. `none` is for a screen that bleeds to the edges. */
  gutter?: 'page' | 'none';
  /**
   * `window` lets the page run the window's whole width, its header and footer
   * with it, where a page otherwise keeps its column. A `list` child takes the
   * same width itself.
   */
  width?: 'page' | 'window';
  /**
   * The page's lead-in (`layout.pageTop`): on by default below any header, and
   * on a headerless screen that asks for it. False when the first child brings
   * its own: a tab strip, or a list whose content takes it from
   * `useScreenListInset` so its rows scroll up to the header.
   */
  leadIn?: boolean;
  /**
   * Loading, error, offline and empty all come from here, so a screen cannot
   * implement three of the four and leave a failed fetch reading "nothing yet".
   */
  state?: {
    value: DataState;
    onRetry: () => void | Promise<unknown>;
    onReset?: () => void;
    empty?: EmptyStateProps;
  };
  /**
   * Fixed below the scroll host; it takes the bottom inset instead of the
   * content. Under a scrolling page it rides above the keyboard.
   */
  footer?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * `list` means THE CHILD IS THE SCROLLABLE, so it takes `refresh?: never`: only
 * a `createNativeWrapper` control takes RNGH's gesture, so the list must own
 * it, and a dropped `refresh` is otherwise silent.
 */
export type ScreenProps = ScreenBaseProps &
  (
    | {
        scroll?: 'scroll';
        refresh?: ScreenRefresh;
        /** Drives scroll-linked chrome; the host becomes an Animated.ScrollView. */
        onScroll?: ScrollHandlerProcessed<Record<string, unknown>>;
        scrollTestID?: string;
      }
    | { scroll: 'none'; refresh?: ScreenRefresh }
    | { scroll: 'list'; refresh?: never }
  );

/**
 * NEVER applies the top inset: the navigator's `screenLayout` does. The bottom
 * inset is padding in every mode, so the `scroll` host turns off iOS's automatic
 * inset, which would reserve it twice.
 */
export const Screen: React.FC<ScreenProps> = props => {
  const {
    children,
    header,
    scroll = 'scroll',
    gutter = 'page',
    width = 'page',
    leadIn,
    refresh,
    state,
    footer,
    style,
    testID,
  } = props;
  const onScroll =
    props.scroll === undefined || props.scroll === 'scroll'
      ? props.onScroll
      : undefined;
  const scrollTestID =
    props.scroll === undefined || props.scroll === 'scroll'
      ? props.scrollTestID
      : undefined;
  const insets = useSafeAreaInsets();
  const scrollClearance = useScrollClearance();
  // The footer rides above the keyboard, so a focused field must clear it.
  const [footerHeight, setFooterHeight] = useState(0);
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  // Open, the keyboard covers the footer's bottom inset.
  const footerOverKeyboard = footer
    ? Math.max(footerHeight - insets.bottom, 0)
    : 0;
  const scrollToView: ScrollToView = (view, list) => {
    const page = scrollRef.current;
    if (!page) return 0;
    const { layout, spacing } = UnistylesRuntime.getTheme();
    if (list) {
      return bringIntoView(page, {
        from: view,
        through: list,
        gap: spacing.md + footerOverKeyboard,
        animated: true,
      });
    }
    const { pageTop } = layout;
    const { top } = view.getBoundingClientRect();
    const y = page.scrollTop + top - page.getBoundingClientRect().top - pageTop;
    page.scrollTo({ y: Math.max(y, 0), animated: true });
    return 0;
  };
  const variant = header?.variant ?? (header ? 'standard' : 'none');
  // With a footer the footer clears the home indicator, so the content only
  // needs its own trailing space. A tab root's content scrolls out from under
  // the floating tab bar and its +, which overlay it.
  const contentBottom = footer
    ? 0
    : variant === 'tab'
    ? scrollClearance
    : insets.bottom;
  const column = width === 'page' && commonStyles.pageColumn;
  const variantStyles = styles.useVariants({
    gutter,
    chrome: variant === 'tab' ? 'tab' : 'other',
    leadIn: leadIn ?? variant !== 'none',
  });

  const chrome =
    variant === 'standard' && header ? (
      <ScreenHeader header={header} />
    ) : variant === 'tab' ? (
      <TabScreenHeader
        title={header?.title ?? ''}
        actions={header?.actions}
        switchable={header?.switchable}
      />
    ) : null;

  const stateView = state ? (
    <DataStateView
      state={state.value}
      onRetry={state.onRetry}
      onReset={state.onReset}
      empty={state.empty}
    />
  ) : null;
  const showsState = Boolean(state && state.value !== 'ready');

  const body = showsState ? stateView : children;

  const plainRefresh = refresh ? (
    <PlainScrollRefreshControl
      refreshing={refresh.refreshing}
      onRefresh={refresh.onRefresh}
    />
  ) : undefined;

  const content = (() => {
    if (scroll === 'list') {
      // The list is the child; it takes the RNGH control because an RNGH
      // scrollable only routes its scroll gesture into a control from
      // `createNativeWrapper`.
      return <View style={variantStyles.listBody}>{body}</View>;
    }
    if (scroll === 'scroll') {
      // Every scrolling page keeps a focused field above the keyboard: a page
      // that gains an input needs no mode of its own to stay usable.
      return (
        <ThemedKeyboardAwareScrollView
          ref={scrollRef}
          style={variantStyles.body}
          contentContainerStyle={[
            column,
            variantStyles.scrollContent,
            variantStyles.contentBottom(contentBottom),
          ]}
          contentInsetAdjustmentBehavior={NO_AUTOMATIC_INSET}
          showsVerticalScrollIndicator={false}
          // Stated, not inherited: KeyboardAwareScrollView supplies no default
          // and RN's is `never`, which spends the first tap on dismissing the
          // keyboard instead of on the control the person aimed at.
          {...PAGE_KEYBOARD_TAPS}
          refreshControl={plainRefresh}
          onScroll={onScroll}
          testID={scrollTestID}
          // A focused field keeps its clearance above the footer that shows.
          uniProps={(theme, rt) => ({
            bottomOffset: focusedFieldClearance(theme, rt) + footerOverKeyboard,
          })}
        >
          <ScrollToViewProvider value={scrollToView}>
            {body}
          </ScrollToViewProvider>
        </ThemedKeyboardAwareScrollView>
      );
    }
    return (
      <View
        style={[
          column,
          variantStyles.fixed,
          variantStyles.contentBottom(contentBottom),
        ]}
      >
        {body}
      </View>
    );
  })();

  return (
    <View style={[variantStyles.container, style]} testID={testID}>
      <View style={[variant === 'tab' && column, variantStyles.chromeInset]}>
        {chrome}
      </View>
      {content}
      {footer && scroll === 'scroll' ? (
        // Open, the keyboard covers the home indicator, so its inset drops.
        <KeyboardStickyView
          offset={{ closed: 0, opened: insets.bottom }}
          testID={kitTestIDs.screenStickyFooter}
        >
          <View
            style={[
              column,
              variantStyles.footer,
              variantStyles.footerBottom(insets.bottom),
            ]}
            onLayout={event => setFooterHeight(event.nativeEvent.layout.height)}
            testID={kitTestIDs.screenFooter}
          >
            {footer}
          </View>
        </KeyboardStickyView>
      ) : footer ? (
        <View
          style={[
            column,
            variantStyles.footer,
            variantStyles.footerBottom(insets.bottom),
          ]}
          testID={kitTestIDs.screenFooter}
        >
          {footer}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
    variants: {
      // The tab root sits below the status bar with its own small lead-in; a
      // pushed screen's header supplies its own.
      chrome: {
        tab: { paddingTop: theme.spacing.sm },
        other: {},
      },
    },
  },
  body: {
    flex: 1,
  },
  // In `list` the body spans the window, so the list scrolls from the margins
  // and its content takes the column. The lead-in sits above the child, so a
  // list that starts the page opts out and takes it in its own content.
  listBody: {
    flex: 1,
    variants: {
      leadIn: {
        true: { paddingTop: theme.layout.pageTop },
        false: {},
      },
    },
  },
  // Chrome sits outside the body, so the body's gutter never reaches it. A tab
  // header is page content and takes one; a pushed screen's header insets itself.
  chromeInset: {
    variants: {
      chrome: {
        tab: { paddingHorizontal: theme.layout.pageGutter },
        other: {},
      },
    },
  },
  // `scroll="none"`: the page's sections, stacked under its header.
  fixed: {
    flex: 1,
    gap: theme.layout.sectionGap,
    variants: {
      gutter: {
        page: { paddingHorizontal: theme.layout.pageGutter },
        none: {},
      },
      leadIn: {
        true: { paddingTop: theme.layout.pageTop },
        false: {},
      },
    },
  },
  contentBottom: (bottomInset: number) => ({
    paddingBottom: bottomInset + theme.layout.pageBottom,
  }),
  // Fixed chrome, not content: it takes the gutter whatever the body does.
  // Opaque: a form's footer rides over the scrolled content above the keyboard.
  footer: {
    paddingTop: theme.spacing.sm,
    paddingHorizontal: theme.layout.pageGutter,
    backgroundColor: theme.colors.background,
  },
  footerBottom: (bottomInset: number) => ({
    paddingBottom: bottomInset + theme.spacing.sm,
  }),
  // The page is a stack of sections: the scaffold spaces its children, and a
  // child carries no outer margin of its own.
  scrollContent: {
    flexGrow: 1,
    gap: theme.layout.sectionGap,
    variants: {
      gutter: {
        page: { paddingHorizontal: theme.layout.pageGutter },
        none: {},
      },
      leadIn: {
        true: { paddingTop: theme.layout.pageTop },
        false: {},
      },
    },
  },
}));
