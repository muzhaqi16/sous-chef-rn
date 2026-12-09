import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeaderHeightContext } from '@react-navigation/elements';
import {
  PlainScrollRefreshControl,
  ThemedActivityIndicator,
} from '#components/atoms/themedComponents';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';
import { useAnimatedTheme } from '#hooks/ui/useAnimatedTheme';
import { commonStyles } from '#styles/commonStyles';
import { Text } from '#components/atoms/Text';
import { ThemeEpochSentinel } from '#components/atoms/ThemeEpochSentinel';
import { DataStateView } from '#components/organisms/DataStateView';
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import type { DataState } from '#hooks/app/useDataState';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { ScreenHeader } from './ScreenHeader';

// Visible hero height below the status bar; `heroHeight` grows it by the top
// inset so it fills edge-to-edge behind it.
export const HERO_IMAGE_HEIGHT = 280;

// How far the content card overlaps the hero's foot. Exported so hero
// renderers can keep interactive elements clear.
export const CONTENT_OVERLAP = 20;
// The bar fills over this stretch, opaque as the card reaches it, so content
// arrives to scroll beneath an already solid bar.
const BAR_FADE = 24;
// The bar title waits until `DetailTitleRow` has scrolled fully under the
// opaque bar, or both show at once: the title's line box plus the card/row
// top paddings, past the point the card reaches the bar.
const TITLE_FADE_START = 12;
const TITLE_FADE_END = 48;
// Same rule for no-hero screens, whose bar is already solid.
const NO_HERO_TITLE_FADE_START = 48;
const NO_HERO_TITLE_FADE_END = 72;

/** The bar's fill: clear over the hero until `solidAt`, or solid throughout. */
const BarFill: React.FC<{
  scrollY: SharedValue<number>;
  solidAt: number | null;
}> = ({ scrollY, solidAt }) => {
  const animatedTheme = useAnimatedTheme();
  const surfaceStyle = useAnimatedStyle(() => ({
    backgroundColor: animatedTheme.get().colors.background,
  }));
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
    <Animated.View
      pointerEvents="none"
      style={[styles.barFill, surfaceStyle, fadeStyle]}
    />
  );
};

/** The bar's copy of the large title, read once: a screen reader skips it. */
const BarTitle: React.FC<{
  title: string;
  scrollY: SharedValue<number>;
  from: number;
  to: number;
}> = ({ title, scrollY, from, to }) => {
  const fadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.get(),
      [from, to],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={fadeStyle}
    >
      <Text role="heading" numberOfLines={1}>
        {title}
      </Text>
      <ThemeEpochSentinel />
    </Animated.View>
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
  contentStyle?: StyleProp<ViewStyle>;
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

// An edge-to-edge hero under the platform's bar, which lies over it clear and
// fills as the content card reaches it. It draws behind the status bar, so its
// route takes `edgeToEdgeScreenLayout`, not `topInsetScreenLayout`.
export const CollapsingHeroDetail: React.FC<CollapsingHeroDetailProps> = ({
  onBack,
  actions = [],
  title,
  renderHero,
  parallax = false,
  refreshing,
  onRefresh,
  contentStyle,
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
  const heroHeight = HERO_IMAGE_HEIGHT + insets.top;
  // The scroll offset at which the content card's top reaches the bar.
  const collapsePoint = heroHeight - barHeight - CONTENT_OVERLAP;
  const titleFrom = hasHero
    ? collapsePoint + TITLE_FADE_START
    : NO_HERO_TITLE_FADE_START;
  const titleTo = hasHero
    ? collapsePoint + TITLE_FADE_END
    : NO_HERO_TITLE_FADE_END;

  const scrollY = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler(event => {
    scrollY.set(event.contentOffset.y);
  });

  const heroParallaxStyle = useAnimatedStyle(() => {
    const y = scrollY.get();
    if (y < 0) {
      return {
        transform: [{ translateY: y }, { scale: 1 + -y / HERO_IMAGE_HEIGHT }],
      };
    }
    return { transform: [{ translateY: y * 0.5 }] };
  });

  return (
    <View style={styles.container} testID={testID}>
      <ScreenHeader
        header={{ title, back: onBack, actions }}
        overlay={{
          title: () =>
            title ? (
              <BarTitle
                title={title}
                scrollY={scrollY}
                from={titleFrom}
                to={titleTo}
              />
            ) : null,
          background: () => (
            <BarFill
              scrollY={scrollY}
              solidAt={hasHero ? collapsePoint : null}
            />
          ),
        }}
      />
      <Animated.ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 20 },
        ]}
        showsVerticalScrollIndicator={false}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        refreshControl={
          onRefresh ? (
            <PlainScrollRefreshControl
              refreshing={refreshing ?? false}
              onRefresh={onRefresh}
            />
          ) : undefined
        }
      >
        {hasHero ? (
          <Animated.View style={parallax ? heroParallaxStyle : undefined}>
            {renderHero(heroHeight)}
            <ThemeEpochSentinel />
          </Animated.View>
        ) : (
          <View style={{ height: barHeight }} />
        )}

        <View
          style={[
            styles.contentCard(insets.left, insets.right),
            !hasHero && styles.contentCardNoHero,
            contentStyle,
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
        <ThemeEpochSentinel />
      </Animated.ScrollView>

      {/* iOS draws a pull's own spinner at the scroll view's top edge, which an
          edge-to-edge hero puts under the status bar; this one sits centred
          just below the bar, in view through the whole pull. */}
      {hasHero && refreshing ? (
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
  // the gutter, plus any side safe area.
  contentCard: (insetLeft: number, insetRight: number) => ({
    flexGrow: 1,
    backgroundColor: theme.colors.background,
    borderTopLeftRadius: theme.radii.xl,
    borderTopRightRadius: theme.radii.xl,
    marginTop: -theme.spacing.mdPlus,
    // The page's lead-in and section rhythm, as `Screen` gives a page: the
    // card spaces its sections, each carrying no outer margin.
    paddingTop: theme.layout.pageTop,
    gap: theme.layout.sectionGap,
    paddingLeft: theme.layout.pageGutter + insetLeft,
    paddingRight: theme.layout.pageGutter + insetRight,
  }),
  contentCardNoHero: {
    marginTop: 0,
  },

  // Themed values are in `BarFill`'s own animated style.
  barFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  refreshRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: theme.zIndex.sticky,
  },
}));
