import React, { useRef } from 'react';
import {
  FlashList,
  type FlashListRef,
  type ListRenderItemInfo,
} from '@shopify/flash-list';
import { StyleSheet } from 'react-native-unistyles';
import { PresenceRow } from '#components/atoms/PresenceRow';
import { SectionHeader } from '#components/atoms/SectionHeader';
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
  /** The heading over a row: the first row of each section carries its section's. */
  headingOf?: (row: Row) => string | undefined;
  /** The pull in progress, from `usePullToRefresh` with `onRefresh`. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Scrolls with the rows, above and under them. */
  header?: React.ReactElement;
  footer?: React.ReactElement;
  /** False where the list starts the page, with no `ListWithControls` over it. */
  belowControls?: boolean;
  /** Its rows hold fields, not swipes: a focused one stays above the keyboard. */
  takesInput?: boolean;
  testID?: string;
}

/**
 * The rows of things a person keeps, each with its actions under the pull, below
 * the fixed controls of a `ListWithControls`; or the rows of a list still being
 * filled in, each with its close. It is the page, so it holds the gutter.
 */
export function SwipeRowList<Row>({
  name,
  rows,
  keyOf,
  renderRow,
  headingOf,
  refreshing = false,
  onRefresh,
  header,
  footer,
  belowControls = true,
  takesInput = false,
  testID,
}: SwipeRowListProps<Row>) {
  const listInset = useScreenListInset({ belowControls });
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
    const heading = headingOf?.(item);
    return (
      <PresenceRow rowKey={key}>
        {heading ? (
          <SectionHeader variant="overline" style={styles.heading}>
            {heading}
          </SectionHeader>
        ) : null}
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
          overrideProps={{ clearsKeyboard: takesInput }}
          CellRendererComponent={perfCallbacks.CellRendererComponent}
          onLoad={perfCallbacks.onLoad}
          onViewableItemsChanged={perfCallbacks.onViewableItemsChanged}
          onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect}
          onScrollBeginDrag={presence.onScrollBeginDrag}
          data={presence.rows}
          maintainVisibleContentPosition={MVCP_DISABLED}
          keyExtractor={keyOf}
          // A row under a heading recycles apart from the rest.
          getItemType={row => (headingOf?.(row) ? 'sectionStart' : 'item')}
          renderItem={renderItem}
          // The default "never" spends a control's first tap dismissing the
          // keyboard; a tap on empty space still dismisses it.
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={header}
          ListFooterComponent={footer}
          refreshControl={
            onRefresh ? (
              <ThemedRefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
              />
            ) : undefined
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
  heading: {
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.sm,
  },
}));
