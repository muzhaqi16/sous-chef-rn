import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '#components/atoms/Text';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import type { BaseSuggestionItem } from '#features/catalog/types';
import { SuggestionList, type SuggestionEntry } from './SuggestionList';

interface SuggestionDrilldownProps<T extends BaseSuggestionItem> {
  /** Section title (e.g. "POPULAR") shown in the step's bar */
  title: string;
  /** The drilled-into source's whole list */
  entries: readonly SuggestionEntry<T>[];
  onQuickAdd: (item: T) => void;
  onDismiss?: (item: T) => void;
  showImages: boolean;
  /** Returns to the overview */
  onBack: () => void;
  /** Message shown when the list has been emptied */
  emptyLabel: string;
}

/** One source's whole list, the "More" step of the same AddItemSheet. */
export function SuggestionDrilldown<T extends BaseSuggestionItem>({
  title,
  entries,
  onQuickAdd,
  onDismiss,
  showImages,
  onBack,
  emptyLabel,
}: SuggestionDrilldownProps<T>) {
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.container}>
      <SheetHeaderSlot>
        <SheetHeader title={title} onClose={onBack} leading="back" />
      </SheetHeaderSlot>
      <SuggestionList
        entries={entries}
        onQuickAdd={onQuickAdd}
        onDismiss={onDismiss}
        showImages={showImages}
        contentContainerStyle={styles.listContent(insets.bottom)}
        ListEmptyComponent={
          <View style={styles.emptyInset}>
            <Text role="body" tone="secondary" align="center">
              {emptyLabel}
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create(theme => ({
  container: {
    flex: 1,
  },
  // Each row is a RowCard, which carries the gap below it.
  listContent: (bottomInset: number) => ({
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: bottomInset + theme.spacing.md,
  }),
  emptyInset: {
    padding: theme.spacing.xl,
    alignItems: 'center',
  },
}));
