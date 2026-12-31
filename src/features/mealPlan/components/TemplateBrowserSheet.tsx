import React from 'react';
import { SearchBar } from '#components/molecules/SearchBar';
import { View } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { FlashList } from '@shopify/flash-list';
import { BottomSheetScrollable } from '#components/atoms/BottomSheetScrollable';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { StyleSheet } from 'react-native-unistyles';
import {
  FLASHLIST_DEFAULTS,
  MVCP_DISABLED,
} from '#constants/flashListDefaults';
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
import { useReadMealTemplateUsage } from '#features/mealPlan/hooks/useMealTemplateUsage';
import type { TemplateCategory } from '#entities/mealPlan/domain/mealPlan';
import type { MealTemplate } from '#entities/mealPlan/domain/mealTemplate';
import { DataStateView } from '#components/organisms/DataStateView';
import { useDataState } from '#hooks/app/useDataState';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

const CATEGORY_KEYS: {
  key: TemplateCategory | undefined;
  labelKey: TranslationKey<'mealPlan'>;
}[] = [
  { key: undefined, labelKey: 'templateBrowser.categoryAll' },
  { key: 'WEEKLY', labelKey: 'labels.weekly' },
  {
    key: 'MONTHLY',
    labelKey: 'labels.monthly',
  },
  {
    key: 'BREAKFAST',
    labelKey: 'labels.breakfast',
  },
  { key: 'LUNCH', labelKey: 'labels.lunch' },
  { key: 'DINNER', labelKey: 'labels.dinner' },
  {
    key: 'HOLIDAY',
    labelKey: 'saveAsTemplate.categoryHoliday',
  },
  {
    key: 'SPECIAL_DIET',
    labelKey: 'saveAsTemplate.categorySpecialDiet',
  },
  { key: 'CUSTOM', labelKey: 'saveAsTemplate.categoryCustom' },
];

const keyExtractor = (item: MealTemplate) => item.id;

const TemplateBrowserRenderItemComponent: React.FC<{
  item: MealTemplate;
}> = ({ item }) => {
  const { onSelectTemplate } = useTemplateBrowserActions();
  return <TemplateCard template={item} onPress={onSelectTemplate} />;
};

const TemplateBrowserRenderItem = TemplateBrowserRenderItemComponent;

const renderTemplate = ({ item }: { item: MealTemplate }) => (
  <TemplateBrowserRenderItem item={item} />
);

const getTemplateItemType = () => 'item';

/** The cards, with how often each template was used read for all of them once. */
function TemplateList({ templates }: { templates: readonly MealTemplate[] }) {
  useReadMealTemplateUsage();
  return (
    <FlashList
      renderScrollComponent={BottomSheetScrollable}
      data={templates}
      maintainVisibleContentPosition={MVCP_DISABLED}
      renderItem={renderTemplate}
      keyExtractor={keyExtractor}
      getItemType={getTemplateItemType}
      {...FLASHLIST_DEFAULTS.bottomSheet}
      style={styles.list}
      contentContainerStyle={styles.listContent}
      showsVerticalScrollIndicator={false}
    />
  );
}

interface TemplateBrowserSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelectTemplate: (templateId: string) => void;
}

export const TemplateBrowserSheet: React.FC<TemplateBrowserSheetProps> = ({
  visible,
  onClose,
  onSelectTemplate,
}) => {
  const { t } = useTranslation('mealPlan');
  const categories: ChipOption<TemplateCategory | undefined>[] =
    CATEGORY_KEYS.map(o => ({ key: o.key, label: t(o.labelKey) }));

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
          <TemplateBrowserProvider actions={{ onSelectTemplate }}>
            <TemplateList templates={templates} />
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
