import { useTranslation } from '#i18n';
import React from 'react';
import type { ItemSuggestion } from '#domain/items/itemSuggestion';
import { useItemAutocomplete } from '#features/catalog/hooks/useItemAutocomplete';
import { resolveImageUrl } from '#utils/imageUtils';
import { GenericAutocompleteField } from '#features/catalog/components/AutocompleteField/GenericAutocompleteField';
import { AutocompleteRow } from '#features/catalog/components/AutocompleteField/AutocompleteRow';
import type { FieldChaining } from '#features/catalog/components/InlineAutocomplete';

interface ItemAutocompleteFieldProps {
  variant: 'inline' | 'modal';
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  testID?: string;
  onSelectItem?: (item: ItemSuggestion) => void;
  showBrand?: boolean;
  /** Inline only: the input's ref, and where the return key moves on to. */
  chaining?: FieldChaining;
}

export const ItemAutocompleteField: React.FC<ItemAutocompleteFieldProps> = ({
  variant,
  label,
  value,
  onChangeText,
  placeholder,
  required,
  error,
  testID,
  onSelectItem,
  showBrand = false,
  chaining,
}) => {
  const { t } = useTranslation('catalog');
  const item = useItemAutocomplete();

  return (
    <GenericAutocompleteField<ItemSuggestion>
      variant={variant}
      chaining={chaining}
      label={label}
      value={value}
      placeholder={placeholder}
      required={required}
      error={error}
      testID={testID}
      onChangeText={text => {
        onChangeText(text);
        item.handleSearchTermChange(text);
      }}
      items={item.displayItems}
      loading={item.isLoading}
      renderItem={i => (
        <AutocompleteRow
          image={resolveImageUrl(i) ?? null}
          title={i.name}
          subtitle={
            showBrand && i.brands.length === 1 ? i.brands[0]?.name : undefined
          }
        />
      )}
      keyExtractor={i => i.id}
      onSelect={selected => {
        onChangeText(selected.name.trim());
        onSelectItem?.(selected);
        item.setSearchTerm('');
      }}
      inlineMinSearchLength={2}
      maxResults={5}
      modalTitle={t('autocomplete.selectItem')}
      modalSearchPlaceholder={t('autocomplete.itemSearch')}
      modalEmptyText={t('autocomplete.noItems')}
      modalEmptySubtext={
        item.shouldSearch
          ? t('autocomplete.typeMoreToAdd', { term: item.searchTerm })
          : t('autocomplete.typeAtLeastTwo')
      }
      modalMinSearchLength={2}
      onSearchChange={item.handleSearchTermChange}
    />
  );
};
