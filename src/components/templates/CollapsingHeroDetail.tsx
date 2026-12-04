import { kitTestIDs } from '#components/testIDs';
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '#i18n';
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
} from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';
import { useAnimatedTheme } from '#hooks/ui/useAnimatedTheme';
import { commonStyles } from '#styles/commonStyles';
import { sizes } from '#theme/foundations/sizes';
import type { Theme } from '#theme/themes';
import { spacing } from '#theme/foundations/spacing';
import { AppPressable } from '#components/atoms/AppPressable';
import { Text } from '#components/atoms/Text';
import { ThemeEpochSentinel } from '#components/atoms/ThemeEpochSentinel';
import { OfflineStatusPill } from '#components/molecules/OfflineStatusPill';
import { DataStateView } from '#components/organisms/DataStateView';
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import type { DataState } from '#hooks/data/useDataState';
import {
  HeaderActionIcon,
  type HeaderAction,
} from '#components/molecules/HeaderActionIcon';
import { StatusMark } from '#components/atoms/StatusMark';
import {
  HeaderActionMenu,
  useHeaderOverflow,
} from '#components/organisms/HeaderActionMenu';

// Visible hero height below the status bar; `heroHeight` grows it by the top
// inset so it fills edge-to-edge behind it.
export const HERO_IMAGE_HEIGHT = 280;

const HEADER_TOP_GAP = spacing.sm;
// The same target and glyph as `Header`'s actions, so both bars put the back
// arrow on the page gutter through `commonStyles.barInset`.
const BUTTON_SIZE = sizes.touchTarget.md;
// How far a chip's target reaches past the chip, to the platform floor.
const chipSlack = (theme: Theme) =>
  (theme.sizes.touchTarget.min - BUTTON_SIZE) / 2;
// Action-button band below the status-bar inset; also reserved above the title
// when there is no hero.
export const HEADER_BAND_HEIGHT = HEADER_TOP_GAP + BUTTON_SIZE + HEADER_TOP_GAP;

const COLLAPSE_DISTANCE = HERO_IMAGE_HEIGHT - HEADER_BAND_HEIGHT;
// The scroll offset at which the content card's top reaches the bar. The bar
// turns opaque just before it, so content arrives to scroll beneath an already
// solid bar. Exported so hero renderers can keep interactive elements clear.
export const CONTENT_OVERLAP = 20;
const COLLAPSE_POINT = COLLAPSE_DISTANCE - CONTENT_OVERLAP;
const BAR_FADE_END = COLLAPSE_POINT;
const BAR_FADE_START = COLLAPSE_POINT - 24;

// The bar title waits until `DetailTitleRow` has scrolled fully under the
// opaque bar, or both show at once. The distance is inset-independent: the
// title's line box plus the card/row top paddings.
const TITLE_FADE_START = COLLAPSE_POINT + 12;
const TITLE_FADE_END = COLLAPSE_POINT + 48;

// Same rule for no-hero screens, whose bar is already solid: the large title
// clears after roughly its line box plus the card/row top paddings.
const NO_HERO_TITLE_FADE_START = 48;
const NO_HERO_TITLE_FADE_END = 72;

/** Circular icon button, legible floating over a photo. Its color/loading/disabled
 *  rules come from `HeaderActionIcon`, shared with the `Header` bars. */
const HeroChip: React.FC<{ action: HeaderAction }> = ({ action }) => (
  <AppPressable
    onPress={action.onPress}
    disabled={!!action.disabled || !!action.loading}
    style={styles.chipTarget}
    testID={action.testID}
    accessibilityRole="button"
    accessibilityLabel={action.accessibilityLabel}
  >
    <View style={styles.chip}>
      <HeaderActionIcon action={action} defaultSize="md" />
      <StatusMark icon={action.mark} />
    </View>
  </AppPressable>
);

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

// An edge-to-edge hero collapsing into a pinned bar. It draws behind the status
// bar and insets itself, so its screen must NOT apply a top inset (omit
// `topInsetScreenLayout` in its stack registration).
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
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { barActions, menu, overflow } = useHeaderOverflow(actions);
  const showsState = !!state && state.value !== 'ready';
  const hasHero = !!renderHero && !showsState;
  const heroHeight = HERO_IMAGE_HEIGHT + insets.top;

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

  const animatedTheme = useAnimatedTheme();
  const barSurfaceStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    return {
      backgroundColor: theme.colors.background,
      borderBottomWidth: theme.borderWidth.hairline,
      borderBottomColor: theme.colors.border,
    };
  });
  const titleLayoutStyle = useAnimatedStyle(() => ({
    marginHorizontal: animatedTheme.get().spacing.sm,
  }));

  // Transparent over the hero, opaque exactly as the content card reaches the
  // bar. Image-less screens are solid from the start.
  const barBgStyle = useAnimatedStyle(() => {
    if (!hasHero) return { opacity: 1 };
    return {
      opacity: interpolate(
        scrollY.get(),
        [BAR_FADE_START, BAR_FADE_END],
        [0, 1],
        Extrapolation.CLAMP,
      ),
    };
  });

  const titleStyle = useAnimatedStyle(() => {
    if (!title) return { opacity: 0 };
    if (!hasHero) {
      return {
        opacity: interpolate(
          scrollY.get(),
          [NO_HERO_TITLE_FADE_START, NO_HERO_TITLE_FADE_END],
          [0, 1],
          Extrapolation.CLAMP,
        ),
      };
    }
    return {
      opacity: interpolate(
        scrollY.get(),
        [TITLE_FADE_START, TITLE_FADE_END],
        [0, 1],
        Extrapolation.CLAMP,
      ),
    };
  });

  return (
    <View style={styles.container} testID={testID}>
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
          <View style={{ height: insets.top + HEADER_BAND_HEIGHT }} />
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

      <View
        pointerEvents="box-none"
        style={[styles.bar, { height: insets.top + HEADER_BAND_HEIGHT }]}
      >
        <Animated.View
          pointerEvents="none"
          style={[styles.barSolid, barSurfaceStyle, barBgStyle]}
        />
        <View
          style={[
            styles.barRow,
            commonStyles.barInset,
            // In landscape a cutout sits at a side; the hero still reaches it.
            {
              top: insets.top + HEADER_TOP_GAP,
              left: insets.left,
              right: insets.right,
            },
          ]}
        >
          <HeroChip
            action={{
              icon: 'arrow-back',
              onPress: onBack,
              tone: 'textPrimary',
              accessibilityLabel: t('labels.goBack'),
              // The screen's one back control, as the standard header's is.
              testID: kitTestIDs.headerBackButton,
            }}
          />
          {/* Always mounted; the interpolated opacity (and pointerEvents
              "none") keeps it invisible and inert while the hero is
              expanded, with no UI↔JS mount round-trips during scroll. */}
          {/* A copy of the large title in the content: one is read, not two. */}
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.titleWrap, titleLayoutStyle, titleStyle]}
          >
            {title ? (
              <Text role="bodyStrong" numberOfLines={1}>
                {title}
              </Text>
            ) : null}
          </Animated.View>
          <View style={styles.actionsRow}>
            {/* Leads the chips so a pushed detail screen carries the offline
                signal too, not just the tab headers. Renders null when online,
                leaving the chip row untouched. */}
            <OfflineStatusPill />
            {barActions.map((action, index) => (
              <HeroChip
                key={action.testID ?? `${action.icon}-${index}`}
                action={action}
              />
            ))}
          </View>
        </View>
      </View>
      <HeaderActionMenu menu={menu} actions={overflow} />

      {/* iOS draws a pull's own spinner at the scroll view's top edge, which an
          edge-to-edge hero puts under the status bar; this one sits centred
          just below the chips, in view through the whole pull. */}
      {hasHero && refreshing ? (
        <View
          pointerEvents="none"
          style={[styles.refreshRow, { top: insets.top + HEADER_BAND_HEIGHT }]}
        >
          <View style={styles.chip}>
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
  // the gutter the bar's back glyph sits on, plus any side safe area.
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

  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: theme.zIndex.sticky,
  },
  // Themed values are in `barSurfaceStyle`.
  barSolid: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  barRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    // The targets' row, centred on the chips' band.
    height: theme.sizes.touchTarget.min,
    marginTop: -chipSlack(theme),
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  refreshRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: theme.zIndex.sticky,
  },
  // The chip is drawn at its own size inside a target at the platform floor,
  // which reaches past it by the difference, so the bar lays out the chip.
  chipTarget: {
    width: theme.sizes.touchTarget.min,
    height: theme.sizes.touchTarget.min,
    margin: -chipSlack(theme),
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.background,
    ...theme.shadows.sm,
  },
}));
