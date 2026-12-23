import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import {
  useStorageLocationAutocomplete,
  type StorageLocationOption,
} from '#features/catalog/hooks/useStorageLocationAutocomplete';
import { StorageLocationIcon } from '#features/catalog/ui/StorageLocationIcon';
import { AutocompleteField } from '#features/catalog/components/AutocompleteField/AutocompleteField';
import { AutocompleteRow } from '#features/catalog/components/AutocompleteField/AutocompleteRow';

interface StorageLocationAutocompleteFieldProps {
  variant: 'inline' | 'modal';
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  testID?: string;
  storageLocations: readonly StorageLocationOption[];
  onStorageLocationSelected?: (
    locationId: string | null,
    location: StorageLocationOption | null,
  ) => void;
}

export const StorageLocationAutocompleteField: React.FC<
  StorageLocationAutocompleteFieldProps
> = ({
  variant,
  label,
  value,
  onChangeText,
  placeholder,
  required,
  error,
  testID,
  storageLocations = [],
  onStorageLocationSelected,
}) => {
  const { t } = useTranslation('catalog');
  const [searchTerm, setSearchTerm] = useState('');

  const { displayItems, showAddNew } = useStorageLocationAutocomplete({
    storageLocations,
    searchTerm,
  });

  // A pick can outlive this field (a paged form remounts it), so every
  // keystroke clears it, not only the first after a pick here.
  const handleTextChange = (text: string) => {
    onChangeText(text);
    setSearchTerm(text);
    onStorageLocationSelected?.(null, null);
  };

  /**
   * The text must be the location's OWN name: a keystroke clears the selection
   * and submit then sends it as `storage.storageLocationName`, which the server
   * resolves at ROOT level only — a decorated `"Freezer (Kitchen Fridge)"`
   * find-or-creates a permanent root location of that name.
   */
  const handleSelect = (item: StorageLocationOption) => {
    onChangeText(item.name);
    setSearchTerm('');
    onStorageLocationSelected?.(item.id, item);
  };

  const handleAddNew = () => {
    onChangeText(searchTerm);
    setSearchTerm('');
    onStorageLocationSelected?.(null, null);
  };

  const renderItem = (item: StorageLocationOption) => (
    <AutocompleteRow
      iconElement={<StorageLocationIcon type={item.type} />}
      title={item.name}
      subtitle={
        item.parentName
          ? t('storageLocationCard.insideParent', {
              parent: item.parentName,
            })
          : undefined
      }
      badge={item.isDefault ? t('labels.defaultBadge') : undefined}
    />
  );

  const keyExtractor = (item: StorageLocationOption) => item.id;

  if (variant === 'inline') {
    return (
      <AutocompleteField<StorageLocationOption>
        variant="inline"
        holdsEverything
        label={label}
        value={value}
        onChangeText={handleTextChange}
        placeholder={
          placeholder ?? t('autocomplete.storageLocationPlaceholder')
        }
        required={required}
        error={error}
        testID={testID}
        items={displayItems}
        loading={false}
        minSearchLength={1}
        maxResults={6}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onSelect={handleSelect}
        showAddNew={showAddNew}
        addNewLabel={t('labels.addNamed', { name: searchTerm })}
        onAddNew={handleAddNew}
      />
    );
  }

  return (
    <AutocompleteField<StorageLocationOption>
      variant="modal"
      label={label}
      value={value}
      onChangeText={handleTextChange}
      placeholder={placeholder ?? t('autocomplete.storageLocationPlaceholder')}
      required={required}
      error={error}
      title={t('autocomplete.selectStorageLocation')}
      searchPlaceholder={t('autocomplete.storageLocationSearch')}
      items={displayItems}
      loading={false}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      onSelect={handleSelect}
      emptyText={
        storageLocations.length === 0
          ? t('autocomplete.noStorageLocations')
          : t('autocomplete.noMatchingLocations')
      }
      emptySubtext={
        searchTerm.length >= 2
          ? t('autocomplete.tapAddToCreate', { term: searchTerm })
          : t('autocomplete.typeToSearch')
      }
      onSearchChange={setSearchTerm}
      showAddNew={showAddNew}
      addNewLabel={t('labels.addNamed', { name: searchTerm })}
      onAddNew={handleAddNew}
    />
  );
};
