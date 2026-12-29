import React, { useRef } from 'react';
import {
  FlashList,
  type FlashListRef,
  type ListRenderItemInfo,
} from '@shopify/flash-list';
import { StyleSheet } from 'react-native-unistyles';
import { PresenceRow } from '#components/atoms/PresenceRow';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import { ThemedRefreshControl } from '#components/atoms/themedComponents';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';
import { useScreenListInset } from '#components/templates/useScreenListInset';
import {
  FLASHLIST_DEFAULTS,
  MVCP_DISABLED,
} from '#constants/flashListDefaults';
import {
  RowPresenceContext,
  useRowPresence,
} from '#hooks/animations/useRowPresence';
import { RowReflowContext, useRowReflow } from '#hooks/animations/useRowReflow';
import { useDataReferenceTracker } from '#hooks/performance/useDataReferenceTracker';
import { useFlashListPerformance } from '#hooks/performance/useFlashListPerformance';
import { useSwipeableCoordinator } from '#hooks/ui/useSwipeableCoordinator';

// Every row is the same component, so one recycling pool is correct.
const getItemType = () => 'item';

/** What the list gives each of its rows. */
export interface ListedRow {
  /** Runs `write` at once, as the row slides out in its place. */
  onRemove: (write: () => void) => void;
  /** Closes the row swiped open before. */
  onSwipeableWillOpen: (ref: SwipeableRef) => void;
}

interface SwipeRowListProps<Row> {
  /** Names the list in the performance records. */
  name: string;
  rows: readonly Row[];
  /** At module scope: it is read in state updates. */
  keyOf: (row: Row) => string;
  renderRow: (row: Row, listed: ListedRow) => React.ReactElement;
  refreshing: boolean;
  onRefresh: () => void;
  footer?: React.ReactElement;
  testID?: string;
}

/**
 * The rows of things a person keeps, each with its actions under the pull, below
 * the fixed controls of a `ListWithControls`. It is the page, so it holds the
 * gutter.
 */
export function SwipeRowList<Row>({
  name,
  rows,
  keyOf,
  renderRow,
  refreshing,
  onRefresh,
  footer,
  testID,
}: SwipeRowListProps<Row>) {
  const listInset = useScreenListInset({ belowControls: true });
  const flashListRef = useRef<FlashListRef<Row>>(null);
  const reflow = useRowReflow(flashListRef);
  const presence = useRowPresence(rows, keyOf, reflow);
  const { handleSwipeableWillOpen } = useSwipeableCoordinator();
  const perfCallbacks = useFlashListPerformance(flashListRef, {
    componentName: name,
    hasRealContent: rows.length > 0,
    rowCount: rows.length,
  });
  useDataReferenceTracker(
    rows,
    `${name}.items`,
    perfCallbacks.onDataReferenceChange,
  );

  const renderItem = ({ item }: ListRenderItemInfo<Row>) => {
    const key = keyOf(item);
    return (
      <PresenceRow rowKey={key}>
        {renderRow(item, {
          onRemove: write => {
            presence.slideOut(key);
            write();
          },
          onSwipeableWillOpen: handleSwipeableWillOpen,
        })}
      </PresenceRow>
    );
  };

  return (
    <RowReflowContext.Provider value={reflow.reflowing}>
      <RowPresenceContext.Provider value={presence.presence}>
        <FlashList
          ref={flashListRef}
          testID={testID}
          renderScrollComponent={SwipeAwareScrollComponent}
          CellRendererComponent={perfCallbacks.CellRendererComponent}
          onLoad={perfCallbacks.onLoad}
          onViewableItemsChanged={perfCallbacks.onViewableItemsChanged}
          onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect}
          onScrollBeginDrag={presence.onScrollBeginDrag}
          data={presence.rows}
          maintainVisibleContentPosition={MVCP_DISABLED}
          keyExtractor={keyOf}
          getItemType={getItemType}
          renderItem={renderItem}
          ListFooterComponent={footer}
          refreshControl={
            <ThemedRefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
            />
          }
          contentContainerStyle={[styles.content, listInset]}
          {...FLASHLIST_DEFAULTS.fullScreen}
        />
      </RowPresenceContext.Provider>
    </RowReflowContext.Provider>
  );
}

const styles = StyleSheet.create(theme => ({
  content: {
    paddingHorizontal: theme.layout.pageGutter,
  },
}));
