import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { resolveImageUrl } from '#utils/imageUtils';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { useTranslation } from '#i18n';
import type { ItemSuggestion } from '#domain/items/itemSuggestion';
import { SuggestionListItem } from '#features/catalog/components/SuggestionListItem';
import { AddManuallyOption } from '#features/catalog/ui/AddManuallyOption';
import { catalogTestIDs } from '#features/catalog/testIDs';

interface ItemSuggestionsListProps {
  /** Search query for the "Add manually" text */
  searchQuery: string;
  /** Autocomplete suggestions from the API */
  suggestions: ItemSuggestion[];
  /** Sheet's testID prefix; names the "Add manually" row for e2e. */
  testIDPrefix: string;
  /** Callback when "Add manually" is pressed */
  onAddManually: () => void;
  /** Callback when a suggestion is selected */
  onSelectSuggestion: (item: ItemSuggestion) => void;
  /** Whether to show brand names (default: true) */
  showBrands?: boolean;
  /** When false, rows show no photo even when they have one */
  showImages?: boolean;
  /** Renders a "wrong details?" footer row under the results. Omit for no footer.
   *  Only shown when there are results — with none there is nothing to report. */
  onReportItem?: () => void;
}

// Secondary tone throughout so it doesn't compete with the accent-toned
// "Add manually" call to action.
const ReportItemOption = ({ onPress }: { onPress: () => void }) => {
  const { t } = useTranslation('catalog');

  return (
    <AppPressable
      style={styles.action}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('reportItem.footer')}
    >
      <Icon name="alert-circle-outline" size="xsPlus" tone="textSecondary" />
      <Text role="caption" tone="secondary">
        {t('reportItem.footer')}
      </Text>
    </AppPressable>
  );
};

export const ItemSuggestionsList = ({
  searchQuery,
  suggestions,
  testIDPrefix,
  onAddManually,
  onSelectSuggestion,
  showBrands = true,
  showImages = true,
  onReportItem,
}: ItemSuggestionsListProps) => {
  const hasResults = suggestions.length > 0;
  // With no results there is nothing to report.
  const showReportOption = !!onReportItem && hasResults;
  const noMatch = useNoMatchCopy(searchQuery);
  const { t } = useTranslation('catalog');

  return (
    <View>
      {!hasResults && noMatch.heldOnly ? (
        <View style={styles.note}>
          <Text role="bodyStrong" tone="secondary" align="center">
            {noMatch.title}
          </Text>
          <Text role="caption" tone="secondary" align="center">
            {noMatch.description}
          </Text>
        </View>
      ) : null}
      <AddManuallyOption
        label={
          hasResults || noMatch.heldOnly
            ? t('addItemSheet.addManuallyWithTerm', { term: searchQuery })
            : t('addItemSheet.noMatchesAddManually', { term: searchQuery })
        }
        onPress={onAddManually}
        testIDPrefix={testIDPrefix}
      />
      {suggestions.map((item, index) => (
        <SuggestionListItem
          key={item.id}
          title={item.name}
          subtitle={showBrands ? item.brands[0]?.name : undefined}
          imageUrl={resolveImageUrl(item)}
          showImage={showImages}
          onQuickAdd={() => onSelectSuggestion(item)}
          quickAddTestID={catalogTestIDs.quickAddResult(testIDPrefix, index)}
        />
      ))}
      {!!showReportOption && <ReportItemOption onPress={onReportItem} />}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  note: {
    paddingVertical: theme.layout.rowInset,
    paddingHorizontal: theme.layout.rowInsetHorizontal,
  },
  // A plain action beside the cards, its content in line with theirs.
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.layout.rowSlotGap,
    paddingVertical: theme.layout.rowInset,
    paddingHorizontal: theme.layout.rowInsetHorizontal,
    minHeight: theme.sizes.touchTarget.min,
  },
}));
