import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { RowCard } from '#components/atoms/RowCard';
import { BaseInput } from '#components/molecules/BaseInput/BaseInput';
import { ListItem } from '#components/molecules/ListItem';
import { SearchBar } from '#components/molecules/SearchBar';
import { Sheet } from '#components/templates/Sheet';
import { useOpening } from '#hooks/ui/useOpening';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { useBrandAutocomplete } from '#features/catalog/hooks/useBrandAutocomplete';
import { profileTestIDs } from '#features/profile/testIDs';
import { commonStyles } from '#styles/commonStyles';
import { RowGroup } from '#components/atoms/RowGroup';

/** The pause in typing before the field reports its term. */
export const BRAND_FIELD_QUIET_MS = 250;

interface AddBrandSheetProps {
  visible: boolean;
  listName: string;
  /** Brands the list already holds, left out of the results. */
  heldBrandIds: ReadonlySet<string>;
  onDismiss: () => void;
  /** Resolves whether the brand was added; the sheet closes only when it was. */
  onPick: (
    brand: { id: string; name: string },
    reason: string | null,
  ) => Promise<boolean>;
}

/** Picks a catalog brand for a list, with an optional note on why. */
export const AddBrandSheet: React.FC<AddBrandSheetProps> = ({
  visible,
  listName,
  heldBrandIds,
  onDismiss,
  onPick,
}) => {
  const { t } = useTranslation('profile');
  const opening = useOpening(visible);

  return (
    <Sheet
      mode="form"
      visible={visible}
      onDismiss={onDismiss}
      title={t('brandLists.addBrandTitle', { name: listName })}
      contentContainerStyle={commonStyles.bottomSheetContent}
    >
      {opening ? (
        <AddBrandContent
          key={opening.id}
          heldBrandIds={heldBrandIds}
          onDismiss={onDismiss}
          onPick={onPick}
        />
      ) : null}
    </Sheet>
  );
};

/** One opening: its note and its search start empty. */
const AddBrandContent: React.FC<
  Pick<AddBrandSheetProps, 'heldBrandIds' | 'onDismiss' | 'onPick'>
> = ({ heldBrandIds, onDismiss, onPick }) => {
  const { t } = useTranslation('profile');
  const autocomplete = useBrandAutocomplete();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  // Brands show once the user searches: unprompted, the catalog's first page
  // is just its alphabetical start.
  const searching = autocomplete.searchTerm.length >= 2;
  const results = searching
    ? autocomplete.displayItems.filter(brand => !heldBrandIds.has(brand.id))
    : [];
  const searched = searching && !autocomplete.isLoading;
  const noMatch = useNoMatchCopy(autocomplete.searchTerm);

  const handlePick = async (brand: { id: string; name: string }) => {
    if (saving) return;
    setSaving(true);
    const added = await onPick(brand, note.trim() || null);
    setSaving(false);
    if (added) onDismiss();
  };

  return (
    <View testID={profileTestIDs.addBrandSheet} style={styles.content}>
      <BaseInput
        label={t('brandLists.noteLabel')}
        defaultValue={note}
        onChangeText={setNote}
        placeholder={t('brandLists.notePlaceholder')}
        maxLength={500}
        testID={profileTestIDs.addBrandNoteInput}
      />
      <SearchBar
        testID={profileTestIDs.addBrandSearchInput}
        placeholder={t('brandLists.searchBrands')}
        onChangeText={autocomplete.handleSearchTermChange}
        debounceMs={BRAND_FIELD_QUIET_MS}
        autoCapitalize="words"
        returnKeyType="search"
        isLoading={!!autocomplete.isLoading}
      />
      {results.length > 0 && (
        <RowGroup>
          {results.map(brand => (
            <RowCard
              key={brand.id}
              testID={profileTestIDs.addBrandCandidate(brand.id)}
            >
              <ListItem
                title={brand.name}
                onPress={() => {
                  void handlePick(brand);
                }}
                accessibilityLabel={t('labels.addNamed', {
                  name: brand.name,
                })}
              />
            </RowCard>
          ))}
        </RowGroup>
      )}
      {!!searched && results.length === 0 && (
        <View>
          <Text role="body" tone="secondary" align="center">
            {noMatch.title}
          </Text>
          {noMatch.description ? (
            <Text role="caption" tone="secondary" align="center">
              {noMatch.description}
            </Text>
          ) : null}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  // The note, the search and what it finds; the rows space themselves.
  content: {
    gap: theme.layout.stackGap,
  },
}));
