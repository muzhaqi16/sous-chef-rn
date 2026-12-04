import React from 'react';
import { SearchBar } from '#components/molecules/SearchBar';
import { View } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { FlashList } from '@shopify/flash-list';
import { useBottomSheetScrollableCreator } from '@gorhom/bottom-sheet';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { StyleSheet } from 'react-native-unistyles';
import { FLASHLIST_DEFAULTS } from '#constants/flashListDefaults';
import { TemplateCard } from './TemplateCard';
import {
  TemplateBrowserProvider,
  useTemplateBrowserActions,
} from './TemplateBrowserContext';
import {
  ChipScrollRow,
  type ChipOption,
} from '#components/molecules/ChipScrollRow';
import { useMealTemplates } from '#features/mealPlan/hooks/useMealTemplates';
import { TemplateCategory } from '#graphql/generated/schemaTypes';
import type { MealTemplateRow } from '#entities/mealPlan/mealTemplateRows.generated';
import { DataStateView } from '#components/organisms/DataStateView';
import { useDataState } from '#hooks/data/useDataState';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

const CATEGORY_KEYS: {
  key: TemplateCategory | undefined;
  labelKey: TranslationKey;
}[] = [
  { key: undefined, labelKey: 'templateBrowser.categoryAll' },
  { key: TemplateCategory.Weekly, labelKey: 'labels.weekly' },
  {
    key: TemplateCategory.Monthly,
    labelKey: 'labels.monthly',
  },
  {
    key: TemplateCategory.Breakfast,
    labelKey: 'labels.breakfast',
  },
  { key: TemplateCategory.Lunch, labelKey: 'labels.lunch' },
  { key: TemplateCategory.Dinner, labelKey: 'labels.dinner' },
  {
    key: TemplateCategory.Holiday,
    labelKey: 'saveAsTemplate.categoryHoliday',
  },
  {
    key: TemplateCategory.SpecialDiet,
    labelKey: 'saveAsTemplate.categorySpecialDiet',
  },
  { key: TemplateCategory.Custom, labelKey: 'saveAsTemplate.categoryCustom' },
];

const keyExtractor = (item: MealTemplateRow) => item.id;

const TemplateBrowserRenderItemComponent: React.FC<{
  item: MealTemplateRow;
}> = ({ item }) => {
  const { onSelectTemplate } = useTemplateBrowserActions();
  return <TemplateCard template={item} onPress={onSelectTemplate} />;
};

const TemplateBrowserRenderItem = TemplateBrowserRenderItemComponent;

const renderTemplate = ({ item }: { item: MealTemplateRow }) => (
  <TemplateBrowserRenderItem item={item} />
);

const getTemplateItemType = () => 'item';

interface TemplateBrowserSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelectTemplate: (template: MealTemplateRow) => void;
}

export const TemplateBrowserSheet: React.FC<TemplateBrowserSheetProps> = ({
  visible,
  onClose,
  onSelectTemplate,
}) => {
  const { t } = useTranslation();
  const categories: ChipOption<TemplateCategory | undefined>[] =
    CATEGORY_KEYS.map(o => ({ key: o.key, label: t(o.labelKey) }));
  const BottomSheetScrollable = useBottomSheetScrollableCreator();

  const {
    templates,
    loading,
    hasResult,
    searchQuery,
    selectedCategory,
    setSearchQuery,
    setSelectedCategory,
    refetch,
  } = useMealTemplates();

  const dataState = useDataState({
    loading,
    hasResult,
    isEmpty: templates.length === 0,
  });
  const noMatch = useNoMatchCopy(searchQuery.trim(), true);

  return (
    <Sheet
      mode="list"
      visible={visible}
      onDismiss={onClose}
      snapPoints={['85%']}
      header={
        <SheetHeader title={t('templateBrowser.title')} onClose={onClose} />
      }
    >
      <View style={styles.container}>
        <View style={styles.controls}>
          {/* Search bar */}
          <SearchBar
            placeholder={t('templateBrowser.searchPlaceholder')}
            testID={mealPlanTestIDs.templateBrowserSearchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            containerStyle={styles.search}
          />

          {/* Category chips */}
          <ChipScrollRow
            options={categories}
            selected={selectedCategory}
            onSelect={setSelectedCategory}
            style={styles.chipScroll}
            contentContainerStyle={styles.chipRowContent}
            edgeFadeColor="surface"
          />
        </View>

        {/* Template list */}
        {dataState !== 'ready' ? (
          <DataStateView
            state={dataState}
            onRetry={refetch}
            empty={{
              icon: 'document-text-outline',
              title: searchQuery.trim()
                ? noMatch.title
                : t('templateBrowser.noTemplates'),
            }}
          />
        ) : (
          <TemplateBrowserProvider onSelectTemplate={onSelectTemplate}>
            <FlashList
              renderScrollComponent={BottomSheetScrollable}
              data={templates}
              renderItem={renderTemplate}
              keyExtractor={keyExtractor}
              getItemType={getTemplateItemType}
              {...FLASHLIST_DEFAULTS.bottomSheet}
              style={styles.list}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
            />
          </TemplateBrowserProvider>
        )}
      </View>
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    flex: 1,
  },
  controls: {
    gap: theme.layout.stackGap,
  },
  chipScroll: {
    maxHeight: 44,
  },
  chipRowContent: {
    paddingHorizontal: theme.layout.pageGutter,
  },
  list: {
    flex: 1,
  },
  // Each template is its own card in the sheet; the rows scroll up to the
  // chips, so the lead-in is the list's content.
  listContent: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingTop: theme.layout.stackGap,
  },
  search: {
    marginHorizontal: theme.layout.pageGutter,
  },
}));
