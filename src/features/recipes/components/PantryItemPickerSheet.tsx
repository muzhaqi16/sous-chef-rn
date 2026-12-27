import React, { useState } from 'react';
import { useBottomSheetScrollableCreator } from '@gorhom/bottom-sheet';
import { FlashList } from '@shopify/flash-list';
import { MVCP_DISABLED } from '#constants/flashListDefaults';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import { ListItem } from '#components/molecules/ListItem';
import { SearchBar } from '#components/molecules/SearchBar';
import { ListWithControls } from '#components/templates/ListWithControls';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { imageUrl } from '#domain/image';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import {
  canHaveNone,
  stacksToPick,
  type CookLine,
} from '#features/recipes/domain/cookReview';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useOpening } from '#hooks/ui/useOpening';

interface PantryItemPickerSheetProps {
  /** The ingredient to pick for; null while the sheet is closed. */
  line: CookLine | null;
  stacks: readonly PantryItem[];
  /** The stack picked, or null for an ingredient the pantry has none of. */
  onPick: (stackId: string | null) => void;
  onClose: () => void;
}

/** The pantry's own items to draw an ingredient from, over the cook that asks. */
export const PantryItemPickerSheet: React.FC<PantryItemPickerSheetProps> = ({
  line,
  stacks,
  onPick,
  onClose,
}) => {
  const { t } = useTranslation('recipes');
  const opening = useOpening(line !== null, line);
  return (
    <Sheet
      mode="list"
      visible={line !== null}
      onDismiss={onClose}
      snapPoints={['90%']}
      modalOptions={{ stackBehavior: 'push' }}
      header={
        <SheetHeader title={t('cookSheet.chooseItem')} onClose={onClose} />
      }
    >
      {opening?.payload ? (
        <PantryItemPicker
          key={opening.id}
          line={opening.payload}
          stacks={stacks}
          onPick={onPick}
          onClose={onClose}
        />
      ) : null}
    </Sheet>
  );
};

// Every row is the same component, so one recycling pool is correct.
const getItemType = () => 'item';
const keyOf = ({ id }: PantryItem) => id;

const PantryItemPicker: React.FC<
  Omit<PantryItemPickerSheetProps, 'line'> & { line: CookLine }
> = ({ line, stacks, onPick, onClose }) => {
  const { t } = useTranslation('recipes');
  const system = useReadingSystem();
  const BottomSheetScrollable = useBottomSheetScrollableCreator();
  const [query, setQuery] = useState('');
  const found = useLocalSearch(stacksToPick(stacks, line), query, ['name']);
  const pickedId = line.option?.stack.id;

  const pick = (stackId: string | null) => {
    onPick(stackId);
    onClose();
  };

  return (
    <ListWithControls
      controls={
        <>
          <Text role="body" tone="secondary">
            {t('cookSheet.chooseFor', { name: line.ingredient.name })}
          </Text>
          <SearchBar
            placeholder={t('recipes.searchIngredientsPlaceholder')}
            onChangeText={setQuery}
            autoCapitalize="none"
            testID={recipesTestIDs.cookItemSearch}
          />
        </>
      }
    >
      <FlashList
        renderScrollComponent={BottomSheetScrollable}
        data={found}
        maintainVisibleContentPosition={MVCP_DISABLED}
        keyExtractor={keyOf}
        getItemType={getItemType}
        extraData={pickedId}
        renderItem={({ item }) => (
          <RowCard testID={recipesTestIDs.cookItem(item.id)}>
            <ListItem
              title={item.name}
              subtitle={formatAmountLeft(item, system)}
              leftElement={<RowThumbnail uri={imageUrl(item.image)} />}
              selected={item.id === pickedId}
              onPress={() => pick(item.id)}
              accessibilityHint=""
            />
          </RowCard>
        )}
        ListHeaderComponent={
          canHaveNone(line) && !query ? (
            <RowCard testID={recipesTestIDs.cookItemNone}>
              <ListItem
                title={t('cookSheet.notHeld')}
                subtitle={t('cookSheet.takesNothing')}
                selected={line.isNone}
                onPress={() => pick(null)}
                accessibilityHint=""
              />
            </RowCard>
          ) : null
        }
        ListEmptyComponent={
          <Text role="body" tone="secondary" align="center">
            {t('recipes.noIngredientsMatch', { query })}
          </Text>
        }
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />
    </ListWithControls>
  );
};

const styles = StyleSheet.create(theme => ({
  // The rows' inset is the list's content, so the whole width scrolls it.
  list: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: theme.spacing.xl,
  },
}));
