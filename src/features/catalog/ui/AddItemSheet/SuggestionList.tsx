import React, { useRef } from 'react';
import { View, type ViewStyle } from 'react-native';
import { useBottomSheetScrollableCreator } from '@gorhom/bottom-sheet';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { PresenceRow } from '#components/atoms/PresenceRow';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { TextLink } from '#components/atoms/TextLink';
import { FLASHLIST_DEFAULTS } from '#constants/flashListDefaults';
import { RowReflowContext, useRowReflow } from '#hooks/animations/useRowReflow';
import {
  useRowPresence,
  type PresentRow,
} from '#hooks/animations/useRowPresence';
import { PlainAnimatedCellRenderer } from '#hooks/performance/mountedCellRenderer';
import { SuggestionListItem } from '#features/catalog/components/SuggestionListItem';
import type { BaseSuggestionItem } from '#features/catalog/types';

/** A line of a suggestion list: a section's heading, or one suggestion. */
export type SuggestionEntry<T extends BaseSuggestionItem> =
  | { kind: 'header'; key: string; title: string; onMore?: () => void }
  | { kind: 'row'; key: string; item: T; dismissible: boolean };

const keyOfEntry = (entry: SuggestionEntry<BaseSuggestionItem>) => entry.key;
const keyExtractor = (row: PresentRow<SuggestionEntry<BaseSuggestionItem>>) =>
  row.key;
const getItemType = (row: PresentRow<SuggestionEntry<BaseSuggestionItem>>) =>
  row.row.kind;

interface SuggestionListProps<T extends BaseSuggestionItem> {
  entries: readonly SuggestionEntry<T>[];
  onQuickAdd: (item: T) => void;
  onDismiss?: (item: T) => void;
  showImages: boolean;
  /** The rows' inset, gutter and end, from the sheet that owns the edge. */
  contentContainerStyle: ViewStyle;
  ListEmptyComponent?: React.ReactElement;
}

/**
 * The add sheet's suggestions. A row added or dismissed slides out in its
 * place, then the rows below glide up and a row that takes the freed preview
 * slot fades in, the order Android's RecyclerView animates a change in.
 */
export function SuggestionList<T extends BaseSuggestionItem>({
  entries,
  onQuickAdd,
  onDismiss,
  showImages,
  contentContainerStyle,
  ListEmptyComponent,
}: SuggestionListProps<T>) {
  const { t } = useTranslation();
  const BottomSheetScrollable = useBottomSheetScrollableCreator();
  const listRef = useRef<FlashListRef<PresentRow<SuggestionEntry<T>>>>(null);
  const reflow = useRowReflow(listRef);
  const presence = useRowPresence(entries, keyOfEntry, reflow);

  const renderEntry = ({
    item: { key, row: entry, leaving, hidden },
    index,
  }: {
    item: PresentRow<SuggestionEntry<T>>;
    index: number;
  }) => {
    // The ✕ and the + both take the row away; it slides as it goes.
    const takeAway = (act: (item: T) => void, item: T) => () => {
      presence.slideOut(key);
      act(item);
    };
    return (
      <PresenceRow
        rowKey={key}
        leaving={leaving}
        hidden={hidden}
        onLeft={presence.onLeft}
      >
        {entry.kind === 'header' ? (
          <View style={styles.header(index > 0)}>
            <SectionHeader variant="overline">{entry.title}</SectionHeader>
            {entry.onMore ? (
              <TextLink
                label={t('labels.more')}
                onPress={entry.onMore}
                accessibilityLabel={`${t('labels.more')} ${entry.title}`}
              />
            ) : null}
          </View>
        ) : (
          <SuggestionListItem
            imageUrl={entry.item.imageUrl}
            title={entry.item.name}
            subtitle={entry.item.subtitle ?? entry.item.category}
            onQuickAdd={takeAway(onQuickAdd, entry.item)}
            onDismiss={
              entry.dismissible && onDismiss
                ? takeAway(onDismiss, entry.item)
                : undefined
            }
            showImage={showImages}
          />
        )}
      </PresenceRow>
    );
  };

  return (
    <RowReflowContext.Provider value={reflow.reflowing}>
      <FlashList
        ref={listRef}
        data={presence.rows}
        keyExtractor={keyExtractor}
        getItemType={getItemType}
        renderItem={renderEntry}
        CellRendererComponent={PlainAnimatedCellRenderer}
        renderScrollComponent={BottomSheetScrollable}
        onScrollBeginDrag={presence.onScrollBeginDrag}
        contentContainerStyle={contentContainerStyle}
        drawDistance={FLASHLIST_DEFAULTS.bottomSheet.drawDistance}
        maxItemsInRecyclePool={
          FLASHLIST_DEFAULTS.bottomSheet.maxItemsInRecyclePool
        }
        ListEmptyComponent={ListEmptyComponent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      />
    </RowReflowContext.Provider>
  );
}

const styles = StyleSheet.create(theme => ({
  // Every heading is as tall as the "More" target some hold, so all sections
  // keep one rhythm; a section after another starts a section gap below it.
  header: (afterSection: boolean) => ({
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: theme.sizes.touchTarget.min,
    paddingBottom: theme.spacing.xs,
    paddingTop: afterSection ? theme.layout.sectionGap : 0,
  }),
}));
