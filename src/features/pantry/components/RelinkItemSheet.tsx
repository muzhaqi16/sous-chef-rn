import React, { useEffect } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ListItem } from '#components/molecules/ListItem';
import { Loading } from '#components/molecules/Loading';
import { SearchBar } from '#components/molecules/SearchBar';
import { Sheet } from '#components/templates/Sheet';
import { useOpening } from '#hooks/ui/useOpening';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { useItemAutocomplete } from '#features/catalog/hooks/useItemAutocomplete';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { resolveImageUrl } from '#utils/imageUtils';
import { commonStyles } from '#styles/commonStyles';
import { RowGroup } from '#components/atoms/RowGroup';
import { useRelinkItem } from '#features/pantry/components/useRelinkItem';

interface RelinkItemSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** The stack being moved, as the detail last read it. */
  stack: { id: string; itemId: string; itemName: string };
  /** Re-reads the stack after a version conflict. */
  onConflictRefresh: () => void;
}

/**
 * "Not this item?": moves a pantry entry onto the catalog item it really is,
 * keeping its stock and history. Opens searching the entry's own name, the one
 * it was matched from.
 */
export const RelinkItemSheet: React.FC<RelinkItemSheetProps> = ({
  visible,
  onDismiss,
  stack,
  onConflictRefresh,
}) => {
  const { t } = useTranslation('pantry');
  // Read here: the sheet's content renders in gorhom's portal, outside the navigator.
  const { toPantryItemDetail } = useAppNavigation();
  // Each opening searches for the stack as it stood when it opened.
  const opening = useOpening(visible, stack);

  return (
    <Sheet
      mode="form"
      visible={visible}
      onDismiss={onDismiss}
      title={t('relinkItem.title')}
      contentContainerStyle={commonStyles.bottomSheetContent}
    >
      {opening?.payload ? (
        <RelinkContent
          key={opening.id}
          stack={opening.payload}
          onDismiss={onDismiss}
          onConflictRefresh={onConflictRefresh}
          onOpenExisting={itemId => toPantryItemDetail({ itemId })}
        />
      ) : null}
    </Sheet>
  );
};

/** One opening: a fresh search, started on the entry's own name. */
const RelinkContent: React.FC<
  Omit<RelinkItemSheetProps, 'visible'> & {
    onOpenExisting: (pantryItemId: string) => void;
  }
> = ({ onDismiss, stack, onConflictRefresh, onOpenExisting }) => {
  const { t } = useTranslation('pantry');
  const autocomplete = useItemAutocomplete({ debounceMs: 0 });
  const { handleSearchTermChange } = autocomplete;
  const { pick, moving } = useRelinkItem({
    stackId: stack.id,
    onDismiss,
    onConflictRefresh,
    onOpenExisting,
  });

  useEffect(() => {
    handleSearchTermChange(stack.itemName);
  }, [stack.itemName, handleSearchTermChange]);

  const candidates = autocomplete.displayItems.filter(
    item => item.id !== stack.itemId,
  );
  const searched =
    autocomplete.searchTerm.length >= 2 && !autocomplete.isLoading;
  const noMatch = useNoMatchCopy(autocomplete.searchTerm);

  return (
    <View testID={pantryTestIDs.relinkSheet} style={styles.content}>
      <Text role="body" tone="secondary">
        {t('relinkItem.hint')}
      </Text>
      <SearchBar
        testID={pantryTestIDs.relinkSearchInput}
        placeholder={t('relinkItem.searchPlaceholder')}
        value={stack.itemName}
        onChangeText={handleSearchTermChange}
        debounceMs={250}
        autoCapitalize="words"
        returnKeyType="search"
        isLoading={!!autocomplete.isLoading}
      />
      {moving ? (
        <Loading size="small" message={t('relinkItem.moving')} />
      ) : candidates.length > 0 ? (
        // Rows space themselves, so they sit outside the stack's gap.
        <RowGroup>
          {candidates.map(item => (
            <RowCard
              key={item.id}
              testID={pantryTestIDs.relinkCandidate(item.id)}
            >
              <ListItem
                title={item.name}
                subtitle={item.category?.name ?? undefined}
                leftElement={<RowThumbnail uri={resolveImageUrl(item)} />}
                onPress={() => {
                  void pick(item);
                }}
                accessibilityLabel={t('relinkItem.moveTo', {
                  name: item.name,
                })}
              />
            </RowCard>
          ))}
        </RowGroup>
      ) : null}
      {!moving && !!searched && candidates.length === 0 && (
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
  content: {
    gap: theme.layout.stackGap,
  },
}));
