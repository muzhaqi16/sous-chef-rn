import React, { useRef } from 'react';
import { View, type ViewStyle } from 'react-native';
import { useBottomSheetScrollableCreator } from '@gorhom/bottom-sheet';
import {
  FlashList,
  type FlashListRef,
  type ListRenderItemInfo,
} from '@shopify/flash-list';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { PresenceRow } from '#components/atoms/PresenceRow';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { TextLink } from '#components/atoms/TextLink';
import {
  FLASHLIST_DEFAULTS,
  MVCP_DISABLED,
} from '#constants/flashListDefaults';
import { RowReflowContext, useRowReflow } from '#hooks/animations/useRowReflow';
import {
  RowPresenceContext,
  useRowPresence,
} from '#hooks/animations/useRowPresence';
import { createActionsContext } from '#hooks/utils/createActionsContext';
import { PlainAnimatedCellRenderer } from '#hooks/performance/mountedCellRenderer';
import { SuggestionListItem } from '#features/catalog/components/SuggestionListItem';
import type { BaseSuggestionItem } from '#features/catalog/types';

/** A line of a suggestion list: a section's heading, or one suggestion. */
export type SuggestionEntry<T extends BaseSuggestionItem> =
  | { kind: 'header'; key: string; title: string; onMore?: () => void }
  | { kind: 'row'; key: string; item: T; dismissible: boolean };

const keyOfEntry = (entry: SuggestionEntry<BaseSuggestionItem>) => entry.key;
const getItemType = (entry: SuggestionEntry<BaseSuggestionItem>) => entry.kind;

/** What a line's presses do, one set per list, called with the line's key. */
interface SuggestionLineActions {
  onAdd: (key: string) => void;
  onDismiss?: (key: string) => void;
  onMore: (key: string) => void;
}

const SuggestionActions = createActionsContext<SuggestionLineActions>(
  'SuggestionListActions',
);

interface SuggestionLineProps {
  rowKey: string;
  name: string;
  subtitle: string | null | undefined;
  imageUrl: string | null | undefined;
  dismissible: boolean;
  showImage: boolean;
}

function SuggestionLine({
  rowKey,
  name,
  subtitle,
  imageUrl,
  dismissible,
  showImage,
}: SuggestionLineProps) {
  const { onAdd, onDismiss } = SuggestionActions.useActions();
  return (
    <PresenceRow rowKey={rowKey}>
      <SuggestionListItem
        imageUrl={imageUrl}
        title={name}
        subtitle={subtitle}
        onQuickAdd={() => onAdd(rowKey)}
        onDismiss={
          dismissible && onDismiss ? () => onDismiss(rowKey) : undefined
        }
        showImage={showImage}
      />
    </PresenceRow>
  );
}

interface SuggestionHeadingProps {
  rowKey: string;
  title: string;
  hasMore: boolean;
  afterSection: boolean;
}

function SuggestionHeading({
  rowKey,
  title,
  hasMore,
  afterSection,
}: SuggestionHeadingProps) {
  const { t } = useTranslation('catalog');
  const { onMore } = SuggestionActions.useActions();
  return (
    <PresenceRow rowKey={rowKey}>
      <View style={styles.header(afterSection)}>
        <SectionHeader variant="overline">{title}</SectionHeader>
        {hasMore ? (
          <TextLink
            label={t('labels.more')}
            onPress={() => onMore(rowKey)}
            accessibilityLabel={`${t('labels.more')} ${title}`}
          />
        ) : null}
      </View>
    </PresenceRow>
  );
}

// FlashList v2 can pass an undefined item while it recycles cells through a
// data swap; `extraData` is the list's `showImages`.
type EntryRenderInfo = Omit<
  ListRenderItemInfo<SuggestionEntry<BaseSuggestionItem>>,
  'item' | 'extraData'
> & {
  item: SuggestionEntry<BaseSuggestionItem> | undefined;
  extraData?: boolean;
};

const renderEntry = ({
  item: entry,
  index,
  extraData: showImages = true,
}: EntryRenderInfo) => {
  if (!entry) return null;
  return entry.kind === 'header' ? (
    <SuggestionHeading
      rowKey={entry.key}
      title={entry.title}
      hasMore={!!entry.onMore}
      afterSection={index > 0}
    />
  ) : (
    <SuggestionLine
      rowKey={entry.key}
      name={entry.item.name}
      subtitle={entry.item.subtitle ?? entry.item.category}
      imageUrl={entry.item.imageUrl}
      dismissible={entry.dismissible}
      showImage={showImages}
    />
  );
};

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
  const BottomSheetScrollable = useBottomSheetScrollableCreator();
  const listRef = useRef<FlashListRef<SuggestionEntry<T>>>(null);
  const reflow = useRowReflow(listRef);
  const { rows, presence, slideOut, onScrollBeginDrag } = useRowPresence(
    entries,
    keyOfEntry,
    reflow,
  );

  const entryOf = (key: string) => entries.find(entry => entry.key === key);
  // The ✕ and the + both take the row away; it slides as it goes.
  const takeAway = (key: string, act: (item: T) => void) => {
    const entry = entryOf(key);
    if (entry?.kind !== 'row') return;
    slideOut(key);
    act(entry.item);
  };
  const actions: SuggestionLineActions = {
    onAdd: key => takeAway(key, onQuickAdd),
    onMore: key => {
      const entry = entryOf(key);
      if (entry?.kind === 'header') entry.onMore?.();
    },
    ...(onDismiss && { onDismiss: key => takeAway(key, onDismiss) }),
  };

  return (
    <SuggestionActions.Provider actions={actions}>
      <RowReflowContext.Provider value={reflow.reflowing}>
        <RowPresenceContext.Provider value={presence}>
          <FlashList
            ref={listRef}
            data={rows}
            maintainVisibleContentPosition={MVCP_DISABLED}
            keyExtractor={keyOfEntry}
            getItemType={getItemType}
            renderItem={renderEntry}
            extraData={showImages}
            CellRendererComponent={PlainAnimatedCellRenderer}
            renderScrollComponent={BottomSheetScrollable}
            onScrollBeginDrag={onScrollBeginDrag}
            contentContainerStyle={contentContainerStyle}
            drawDistance={FLASHLIST_DEFAULTS.bottomSheet.drawDistance}
            maxItemsInRecyclePool={
              FLASHLIST_DEFAULTS.bottomSheet.maxItemsInRecyclePool
            }
            ListEmptyComponent={ListEmptyComponent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          />
        </RowPresenceContext.Provider>
      </RowReflowContext.Provider>
    </SuggestionActions.Provider>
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
