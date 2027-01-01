import React, { useState } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeaderHeightContext } from '@react-navigation/elements';
import {
  PlainScrollRefreshControl,
  ThemedActivityIndicator,
} from '#components/atoms/themedComponents';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { StyleSheet } from 'react-native-unistyles';
import { commonStyles } from '#styles/commonStyles';
import { DataStateView } from '#components/organisms/DataStateView';
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import type { DataState } from '#hooks/app/useDataState';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { usePageColumn } from '#hooks/ui/usePageColumn';
import { kitTestIDs } from '#components/testIDs';
import { ScreenHeader } from './ScreenHeader';

// Least visible hero height below the status bar; `heroHeight` grows it by the
// top inset so it fills edge-to-edge behind it.
export const HERO_IMAGE_HEIGHT = 280;
// A wide page's hero is shaped so a 4:3 photo loses little of itself, and
// leaves the window to the content.
const HERO_ASPECT = 0.6;
const HERO_WINDOW_SHARE = 0.4;

// How far the content card overlaps the hero's foot. Exported so hero
// renderers can keep interactive elements clear.
export const CONTENT_OVERLAP = 20;
// The bar fills over this stretch, opaque as the card reaches it, so content
// arrives to scroll beneath an already solid bar.
const BAR_FADE = 24;
// The bar names the screen once `DetailTitleRow` has scrolled fully under it,
// or both show at once: the title's line box plus the card/row top paddings,
// past the point the card reaches the bar.
const TITLE_AT = 12;
// Same rule for no-hero screens, whose bar is solid from the top.
const NO_HERO_TITLE_AT = 48;
// iOS keeps a pull's spinner behind the page, so a hero covers it and the page
// draws its own; Android draws its disc over the page.
const HERO_HIDES_SPINNER = Platform.OS === 'ios';

/** The bar's fill: clear over the hero until `solidAt`, or solid throughout. */
const BarFill: React.FC<{
  scrollY: SharedValue<number>;
  solidAt: number | null;
}> = ({ scrollY, solidAt }) => {
  const fadeStyle = useAnimatedStyle(() => {
    if (solidAt === null) return { opacity: 1 };
    return {
      opacity: interpolate(
        scrollY.get(),
        [solidAt - BAR_FADE, solidAt],
        [0, 1],
        Extrapolation.CLAMP,
      ),
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.barFill, fadeStyle]} />
  );
};

interface CollapsingHeroDetailProps {
  onBack: () => void;
  /** Past three, the first two show and the rest open from "more". */
  actions?: HeaderAction[];
  /** Hidden at rest; fades in as the hero collapses, or as the large title
   *  scrolls under the bar on a no-hero screen. */
  title?: string;
  /**
   * Renders the hero at the given height, already grown by the top inset. Omit for
   * a no-hero screen, whose bar is then solid from the start.
   */
  renderHero?: (heroHeight: number) => React.ReactNode;
  /** Recede the hero at half scroll speed and zoom on pull-down. */
  parallax?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  /**
   * Loading, error, offline and empty, drawn in the content card as `Screen`
   * draws them; the back chip stays, and the hero waits for the data.
   */
  state?: {
    value: DataState;
    onRetry: () => void;
    onReset?: () => void;
    empty?: EmptyStateProps;
  };
  children: React.ReactNode;
  testID?: string;
}

// An edge-to-edge hero under the platform's bar, which lies over it clear,
// fills as the content card reaches it, and names the screen once the large
// title has gone under it. It draws behind the status bar, so its
// route takes `edgeToEdgeScreenLayout`, not `topInsetScreenLayout`.
export const CollapsingHeroDetail: React.FC<CollapsingHeroDetailProps> = ({
  onBack,
  actions = [],
  title,
  renderHero,
  parallax = false,
  refreshing,
  onRefresh,
  state,
  children,
  testID,
}) => {
  const insets = useSafeAreaInsets();
  // The bar's height over the hero; outside a navigator the kit's bar sits
  // above it instead.
  const barHeight = React.use(HeaderHeightContext) ?? 0;
  const showsState = !!state && state.value !== 'ready';
  const hasHero = !!renderHero && !showsState;
  const window = useWindowDimensions();
  const { width: pageWidth } = usePageColumn();
  const imageHeight = Math.max(
    HERO_IMAGE_HEIGHT,
    Math.min(pageWidth * HERO_ASPECT, window.height * HERO_WINDOW_SHARE),
  );
  const heroHeight = imageHeight + insets.top;
  // The scroll offset at which the content card's top reaches the bar.
  const collapsePoint = heroHeight - barHeight - CONTENT_OVERLAP;
  const titleAt = hasHero ? collapsePoint + TITLE_AT : NO_HERO_TITLE_AT;

  const scrollY = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler(event => {
    scrollY.set(event.contentOffset.y);
  });
  const [titleShown, setTitleShown] = useState(false);
  useAnimatedReaction(
    () => scrollY.get() >= titleAt,
    (shown, wasShown) => {
      if (shown !== wasShown) scheduleOnRN(setTitleShown, shown);
    },
  );

  const heroParallaxStyle = useAnimatedStyle(() => {
    const y = scrollY.get();
    if (y < 0) {
      return {
        transform: [{ translateY: y }, { scale: 1 + -y / imageHeight }],
      };
    }
    return { transform: [{ translateY: y * 0.5 }] };
  });

  return (
    <View style={styles.container} testID={testID}>
      <ScreenHeader
        // A state in place of the content draws no large title, so the bar
        // names the screen from the start.
        header={{
          title: showsState || titleShown ? title : undefined,
          back: onBack,
          actions,
        }}
        background={() => (
          <BarFill scrollY={scrollY} solidAt={hasHero ? collapsePoint : null} />
        )}
      />
      <Animated.ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom: insets.bottom + 20,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          },
        ]}
        showsVerticalScrollIndicator={false}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        {...(testID ? { testID: kitTestIDs.detailScroll(testID) } : {})}
        refreshControl={
          onRefresh ? (
            <PlainScrollRefreshControl
              refreshing={refreshing ?? false}
              onRefresh={onRefresh}
              // Below the bar the page starts under. Android's disc rests one
              // disc above it, behind the bar, where it takes no tap.
              progressViewOffset={barHeight}
            />
          ) : undefined
        }
      >
        {hasHero ? (
          <Animated.View
            style={[commonStyles.pageColumn, parallax && heroParallaxStyle]}
          >
            {renderHero(heroHeight)}
          </Animated.View>
        ) : (
          <View style={{ height: barHeight }} />
        )}

        <View
          style={[
            commonStyles.pageColumn,
            styles.contentCard,
            !hasHero && styles.contentCardNoHero,
          ]}
        >
          {state && showsState ? (
            <View style={commonStyles.loadingContainer}>
              <DataStateView
                state={state.value}
                onRetry={state.onRetry}
                onReset={state.onReset}
                empty={state.empty}
              />
            </View>
          ) : (
            children
          )}
        </View>
      </Animated.ScrollView>

      {HERO_HIDES_SPINNER && hasHero && refreshing ? (
        <View
          pointerEvents="none"
          style={[styles.refreshRow, { top: barHeight }]}
        >
          <View style={commonStyles.photoChip}>
            <ThemedActivityIndicator />
          </View>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  // Opaque card that rides up over the hero as you scroll; rounded top + slight
  // overlap make the image-to-content transition. It is the page, so it owns
  // the gutter.
  contentCard: {
    flexGrow: 1,
    backgroundColor: theme.colors.background,
    borderTopLeftRadius: theme.radii.xl,
    borderTopRightRadius: theme.radii.xl,
    marginTop: -theme.spacing.mdPlus,
    // The page's lead-in and section rhythm, as `Screen` gives a page: the
    // card spaces its sections, each carrying no outer margin.
    paddingTop: theme.layout.pageTop,
    gap: theme.layout.sectionGap,
    paddingHorizontal: theme.layout.pageGutter,
  },
  contentCardNoHero: {
    marginTop: 0,
  },
  barFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.colors.background,
  },
  refreshRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: theme.zIndex.sticky,
  },
}));
