import React from 'react';
import { View } from 'react-native';
import { FlashList, type FlashListProps } from '@shopify/flash-list';
import { StyleSheet } from 'react-native-unistyles';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import { useScreenListInset } from '#components/templates/useScreenListInset';
import {
  FLASHLIST_DEFAULTS,
  MVCP_DISABLED,
} from '#constants/flashListDefaults';
import type { FoundOption } from '#domain/stores';
import { commonStyles } from '#styles/commonStyles';

type StoreListProps<T extends FoundOption> = Pick<
  FlashListProps<T>,
  'data' | 'renderItem' | 'ListEmptyComponent' | 'ListFooterComponent'
> & {
  /** Fixed above the rows, such as a picker's fields. */
  header?: React.ReactNode;
};

/**
 * A screen's list of stores, filling the rest of it: the page, so it insets
 * its header and rows on the page gutter.
 */
export function StoreList<T extends FoundOption>({
  header,
  ...props
}: StoreListProps<T>) {
  const listInset = useScreenListInset();
  return (
    <View style={styles.page}>
      {header ? (
        <View style={[commonStyles.pageColumn, styles.header]}>{header}</View>
      ) : null}
      <FlashList
        {...props}
        renderScrollComponent={SwipeAwareScrollComponent}
        style={styles.list}
        contentContainerStyle={[styles.content, listInset]}
        keyExtractor={option => option.key}
        maintainVisibleContentPosition={MVCP_DISABLED}
        {...FLASHLIST_DEFAULTS.fullScreen}
      />
    </View>
  );
}

const styles = StyleSheet.create(theme => ({
  page: {
    flex: 1,
  },
  header: {
    paddingHorizontal: theme.layout.pageGutter,
    gap: theme.layout.stackGap,
  },
  list: {
    flex: 1,
  },
  content: {
    paddingHorizontal: theme.layout.pageGutter,
  },
}));
