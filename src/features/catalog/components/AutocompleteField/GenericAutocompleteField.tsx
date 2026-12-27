import React from 'react';
import { AutocompleteField } from '#features/catalog/components/AutocompleteField/AutocompleteField';
import type { FieldChaining } from '#features/catalog/components/InlineAutocomplete';

export interface GenericAutocompleteFieldProps<T> {
  variant: 'inline' | 'modal';
  label?: string;
  value: string;
  /**
   * Called on every keystroke. Each field wires this to its hook's
   * search-term handler and clears any previous selection.
   */
  onChangeText: (text: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  /** Under the control while there is no error, which takes its place. */
  hint?: string;
  testID?: string;
  items: T[];
  loading?: boolean;
  renderItem: (item: T) => React.ReactElement;
  keyExtractor: (item: T) => string;
  onSelect: (item: T) => void;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  /** The field itself was finished: blurred or submitted. */
  onEndEditing?: () => void;
  showAddNew?: boolean;
  addNewLabel?: string;
  onAddNew?: () => void;
  // Inline-variant tuning.
  inlineMinSearchLength?: number;
  maxResults?: number;
  /** See `InlineAutocomplete`: for hosts sized to their own content. */
  reserveDropdownSpace?: boolean;
  /** See `InlineAutocomplete`: a set the device holds whole. */
  holdsEverything?: boolean;
  /** Inline only: where the return key moves on to. */
  chaining?: FieldChaining;
  // Modal-variant copy + tuning.
  modalTitle: string;
  modalSearchPlaceholder: string;
  modalEmptyText: string;
  modalEmptySubtext?: string;
  modalMinSearchLength?: number;
  /** Modal only. See `BottomSheetAutocompleteInput`. */
  opensOnFocus?: boolean;
  onSearchChange?: (text: string) => void;
}

/**
 * Owns the inline/modal variant branch for every `*AutocompleteField` wrapper: a
 * wrapper supplies only its hook's items plus field-specific handlers and copy,
 * and this picks the matching discriminated-union shape for `AutocompleteField`.
 */
export function GenericAutocompleteField<T>({
  variant,
  label,
  value,
  onChangeText,
  placeholder,
  required,
  error,
  hint,
  testID,
  items,
  loading,
  renderItem,
  keyExtractor,
  onSelect,
  autoCapitalize,
  showAddNew,
  addNewLabel,
  onAddNew,
  inlineMinSearchLength,
  maxResults,
  reserveDropdownSpace,
  holdsEverything,
  chaining,
  modalTitle,
  modalSearchPlaceholder,
  modalEmptyText,
  modalEmptySubtext,
  modalMinSearchLength,
  opensOnFocus,
  onSearchChange,
  onEndEditing,
}: GenericAutocompleteFieldProps<T>) {
  if (variant === 'inline') {
    return (
      <AutocompleteField<T>
        variant="inline"
        label={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        required={required}
        error={error}
        hint={hint}
        testID={testID}
        items={items}
        loading={loading}
        minSearchLength={inlineMinSearchLength}
        maxResults={maxResults}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onSelect={onSelect}
        autoCapitalize={autoCapitalize}
        showAddNew={showAddNew}
        addNewLabel={addNewLabel}
        onAddNew={onAddNew}
        reserveDropdownSpace={reserveDropdownSpace}
        holdsEverything={holdsEverything}
        onEndEditing={onEndEditing}
        chaining={chaining}
      />
    );
  }

  return (
    <AutocompleteField<T>
      variant="modal"
      label={label}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      required={required}
      error={error}
      hint={hint}
      testID={testID}
      title={modalTitle}
      searchPlaceholder={modalSearchPlaceholder}
      items={items}
      loading={loading}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      onSelect={onSelect}
      emptyText={modalEmptyText}
      emptySubtext={modalEmptySubtext}
      onSearchChange={onSearchChange}
      onEndEditing={onEndEditing}
      minSearchLength={modalMinSearchLength}
      opensOnFocus={opensOnFocus}
      autoCapitalize={autoCapitalize}
      showAddNew={showAddNew}
      addNewLabel={addNewLabel}
      onAddNew={onAddNew}
    />
  );
}
