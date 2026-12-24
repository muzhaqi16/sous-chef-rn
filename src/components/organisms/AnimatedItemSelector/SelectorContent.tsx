import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '#i18n';
import { View, type LayoutChangeEvent } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import Animated, {
  FadeIn,
  FadeInUp,
  LinearTransition,
} from 'react-native-reanimated';
import { Icon } from '#components/atoms/Icon';
import { PaginationFooter } from '#components/atoms/PaginationFooter';
import { useActionTrayScroll } from '#components/templates/ActionTray/ActionTrayScrollContext';
import { SelectorItemContainer } from './SelectorItemContainer';
import type {
  SelectorConfig,
  SelectableItem,
  SelectorPagination,
} from './types';
import { Text } from '#components/atoms/Text';
import { ThemedActivityIndicator } from '#components/atoms/themedComponents';
import { motion } from '#theme/motion';
import { EmptyState } from '#components/molecules/EmptyState';
import { useIsApiUnavailable } from '#store/useAppStore';

interface SelectorContentProps<T extends SelectableItem> {
  config: SelectorConfig<T>;
}

const LoadingState = () => {
  const { t } = useTranslation('common');
  return (
    <Animated.View entering={FadeIn} style={styles.loadingContainer}>
      <ThemedActivityIndicator size="large" />
      <Text tone="secondary" style={styles.loadingText}>
        {t('loading.loading')}
      </Text>
    </Animated.View>
  );
};

const LoadMoreRow = ({
  pagination,
  itemCount,
}: {
  pagination: SelectorPagination | undefined;
  itemCount: number;
}) => {
  const offline = useIsApiUnavailable();

  if (!pagination?.hasMore) return null;
  if (pagination.loadingMore) {
    return (
      <View style={styles.loadingMore}>
        <ThemedActivityIndicator size="small" />
      </View>
    );
  }
  if (offline) {
    return (
      <PaginationFooter
        hasMore
        isFetchingMore={false}
        itemCount={itemCount}
        networkWithheld={offline}
      />
    );
  }
  return (
    <View style={styles.row}>
      <SelectorItemContainer onPress={pagination.onLoadMore}>
        <Text
          role="label"
          tone="accent"
          align="center"
          style={styles.loadMoreText}
        >
          {pagination.loadMoreLabel}
        </Text>
      </SelectorItemContainer>
    </View>
  );
};

export const SelectorContent = <T extends SelectableItem>({
  config,
}: SelectorContentProps<T>) => {
  const {
    data,
    selectedId,
    onSelect,
    displayProperty,
    loading = false,
    emptyMessage,
    emptyContent,
    keyExtractor,
    renderCustomItem,
    listHeader,
    listHeaderLeads = false,
    pagination,
  } = config;
  const { t } = useTranslation('common');

  // This component renders only the scrollable list — the action buttons are
  // pinned by `ActionTray` via its `footer` prop. Scrolling is owned by the
  // tray's `BottomSheetScrollView`; never add another scrollable here (two
  // content-height sources break gorhom's dynamic sizing).

  // On open, scroll the selected row into the centre of the viewport. We
  // capture its Y via onLayout, then scroll once the tray's viewport height is
  // known. Short lists clamp to 0 (no scroll); reset per open since the tray
  // unmounts its content on close.
  const scroll = useActionTrayScroll();
  const [selectedLayout, setSelectedLayout] = useState<{
    y: number;
    height: number;
  } | null>(null);
  const didCenterRef = useRef(false);
  const [leadingHeaderShown, setLeadingHeaderShown] = useState(false);
  const didRevealHeaderRef = useRef(false);

  const handleSelectedLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    setSelectedLayout({ y, height });
  };

  const handleHeaderLayout = (event: LayoutChangeEvent) => {
    setLeadingHeaderShown(event.nativeEvent.layout.height > 0);
  };

  useEffect(() => {
    if (!scroll) return;
    const { viewportHeight, scrollToContentOffset, isReady } = scroll;
    // Wait until the viewport is measured AND the sheet has settled open —
    // gorhom keeps the scrollable locked during the open animation, so an
    // earlier scroll would be dropped.
    if (!isReady || viewportHeight <= 0) return;
    if (leadingHeaderShown) {
      // Once: a later scroll is the reader's.
      didCenterRef.current = true;
      if (didRevealHeaderRef.current) return;
      didRevealHeaderRef.current = true;
      scrollToContentOffset(0, true);
      return;
    }
    if (didCenterRef.current || selectedLayout == null) return;
    didCenterRef.current = true;
    // Center the selected row's midpoint in the viewport. Using the row's
    // measured height keeps this correct if the row size changes — no magic
    // constant coupled to SelectorItemContainer's layout. Scroll via gorhom's
    // documented `scrollTo` with animation so the glide runs natively on the UI
    // thread — gorhom exposes no Reanimated-driven scroll for its scrollable, so
    // a hand-rolled JS-thread slide would be the wrong layer to animate at.
    const { y, height } = selectedLayout;
    const target = Math.max(0, y + height / 2 - viewportHeight / 2);
    scrollToContentOffset(target, true);
  }, [selectedLayout, scroll, leadingHeaderShown]);

  const renderItem = (item: T) => {
    const isSelected = item.id === selectedId;
    const handlePress = () => onSelect(item.id, item);

    if (renderCustomItem) {
      return renderCustomItem(item, isSelected, handlePress);
    }

    return (
      <SelectorItemContainer
        state={isSelected ? 'selected' : 'default'}
        onPress={handlePress}
      >
        <Text
          size="md"
          weight={isSelected ? 'semibold' : 'medium'}
          tone={isSelected ? 'accent' : undefined}
          style={styles.defaultItemText}
        >
          {String(item[displayProperty])}
        </Text>
        {!!isSelected && (
          <Animated.View
            entering={FadeInUp.duration(motion.timing.STANDARD).springify()}
          >
            <Icon name="checkmark" size="xsPlus" tone="primary" />
          </Animated.View>
        )}
      </SelectorItemContainer>
    );
  };

  // Data outranks a request in flight.
  if (loading && data.length === 0) {
    return <LoadingState />;
  }

  if (!data.length) {
    return (
      <Animated.View layout={LinearTransition} style={styles.container}>
        {listHeader}
        <Animated.View entering={FadeIn}>
          {emptyContent ?? (
            <EmptyState
              size="compact"
              title={emptyMessage ?? t('empty.noItems')}
            />
          )}
        </Animated.View>
        <LoadMoreRow pagination={pagination} itemCount={data.length} />
      </Animated.View>
    );
  }

  return (
    <Animated.View
      entering={FadeIn}
      layout={LinearTransition}
      style={styles.container}
    >
      {listHeaderLeads ? (
        <View onLayout={handleHeaderLayout}>{listHeader}</View>
      ) : (
        listHeader
      )}
      {data.map(item => (
        <View
          key={keyExtractor ? keyExtractor(item) : item.id}
          style={styles.row}
          onLayout={item.id === selectedId ? handleSelectedLayout : undefined}
        >
          {renderItem(item)}
        </View>
      ))}
      <LoadMoreRow pagination={pagination} itemCount={data.length} />
    </Animated.View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    paddingTop: theme.spacing.sm,
  },
  // The inset and gap around each row, inside the height the selected row's
  // centring measures.
  row: {
    paddingHorizontal: theme.spacing.xs,
    paddingBottom: theme.layout.rowGap,
  },
  loadingContainer: {
    minHeight: 120,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
  },
  loadingText: {
    marginTop: theme.spacing.md,
  },
  defaultItemText: {
    flex: 1,
  },
  loadMoreText: {
    flex: 1,
  },
  loadingMore: {
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
  },
}));
