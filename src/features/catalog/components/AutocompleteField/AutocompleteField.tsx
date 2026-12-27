import React from 'react';
import { View } from 'react-native';

import { StyleSheet } from 'react-native-unistyles';
import {
  InlineAutocomplete,
  type FieldChaining,
} from '#features/catalog/components/InlineAutocomplete';
import { BottomSheetAutocompleteInput } from '#features/catalog/components/BottomSheetAutocompleteInput';
import { Text } from '#components/atoms/Text';

interface SharedProps<TItem> {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  /** Under the control while there is no error, which takes its place. */
  hint?: string;
  testID?: string;
  items: TItem[];
  loading?: boolean;
  renderItem: (item: TItem, index: number) => React.ReactNode;
  keyExtractor: (item: TItem) => string;
  onSelect: (item: TItem) => void;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  showAddNew?: boolean;
  addNewLabel?: string;
  onAddNew?: () => void;
  /** The field itself was finished: blurred or submitted. */
  onEndEditing?: () => void;
}

interface InlineVariantProps<TItem> extends SharedProps<TItem> {
  variant: 'inline';
  minSearchLength?: number;
  maxResults?: number;
  /** See `InlineAutocomplete`: for hosts sized to their own content. */
  reserveDropdownSpace?: boolean;
  holdsEverything?: boolean;
  chaining?: FieldChaining;
}

interface ModalVariantProps<TItem> extends SharedProps<TItem> {
  variant: 'modal';
  title: string;
  searchPlaceholder: string;
  emptyText: string;
  emptySubtext?: string;
  snapPoint?: string;
  minSearchLength?: number;
  /** See `BottomSheetAutocompleteInput`. */
  opensOnFocus?: boolean;
  onSearchChange?: (text: string) => void;
  onModalOpen?: () => void;
  onModalClose?: () => void;
}

export type AutocompleteFieldProps<TItem> =
  | InlineVariantProps<TItem>
  | ModalVariantProps<TItem>;

function AddNewRow({ label }: { label: string }) {
  return (
    <View style={footerStyles.container}>
      <Text
        role="subheading"
        tone="accent"
        align="center"
        style={footerStyles.icon}
      >
        +
      </Text>
      <Text role="bodyStrong" tone="accent">
        {label}
      </Text>
    </View>
  );
}

const footerStyles = StyleSheet.create(theme => ({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.layout.pageGutter,
    backgroundColor: theme.colors.surface,
  },
  icon: {
    width: 32,
  },
}));

export function AutocompleteField<TItem>(props: AutocompleteFieldProps<TItem>) {
  const addNew =
    props.showAddNew && props.onAddNew && props.addNewLabel
      ? {
          content: <AddNewRow label={props.addNewLabel} />,
          onPress: props.onAddNew,
        }
      : undefined;

  if (props.variant === 'inline') {
    return (
      <InlineAutocomplete<TItem>
        label={props.label}
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        required={props.required}
        error={props.error}
        hint={props.hint}
        testID={props.testID}
        items={props.items}
        loading={props.loading}
        minSearchLength={props.minSearchLength}
        maxResults={props.maxResults}
        renderItem={props.renderItem}
        keyExtractor={props.keyExtractor}
        onSelect={props.onSelect}
        autoCapitalize={props.autoCapitalize}
        footer={addNew}
        holdsEverything={props.holdsEverything}
        reserveDropdownSpace={props.reserveDropdownSpace}
        onEndEditing={props.onEndEditing}
        chaining={props.chaining}
      />
    );
  }

  // Modal variant - adapt renderItem to match BottomSheetAutocompleteInput's expected signature
  const modalRenderItem = (item: TItem) =>
    props.renderItem(item, 0) as React.ReactElement;

  return (
    <BottomSheetAutocompleteInput<TItem>
      label={props.label}
      value={props.value}
      onChangeText={props.onChangeText}
      placeholder={props.placeholder}
      required={props.required}
      error={props.error}
      hint={props.hint}
      testID={props.testID}
      title={props.title}
      searchPlaceholder={props.searchPlaceholder}
      minSearchLength={props.minSearchLength}
      opensOnFocus={props.opensOnFocus}
      snapPoint={props.snapPoint}
      data={props.items}
      loading={props.loading}
      renderItem={modalRenderItem}
      keyExtractor={props.keyExtractor}
      onSelectItem={props.onSelect}
      emptyText={props.emptyText}
      emptySubtext={props.emptySubtext}
      onSearchChange={props.onSearchChange}
      onModalOpen={props.onModalOpen}
      onModalClose={props.onModalClose}
      onEndEditing={props.onEndEditing}
      autoCapitalize={props.autoCapitalize}
      footer={addNew}
    />
  );
}
