import React, { Fragment, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { Sheet } from '#components/templates/Sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native-unistyles';
import { BottomSheetScrollable } from '#components/atoms/BottomSheetScrollable';
import { ThemedActivityIndicator } from '#components/atoms/themedComponents';
import type { ItemSuggestion } from '#domain/items/itemSuggestion';
import { AddManuallyOption } from '#features/catalog/ui/AddManuallyOption';
import { ItemSuggestionsList } from '#features/catalog/ui/ItemSuggestionsList';
import { ReportItemForm } from '#features/catalog/ui/ReportItemForm/ReportItemForm';
import { SearchBar, type SearchBarRef } from '#components/molecules/SearchBar';
import { useItemAutocomplete } from '#features/catalog/hooks/useItemAutocomplete';
import { SuggestionDrilldown } from './SuggestionDrilldown';
import { SuggestionList, type SuggestionEntry } from './SuggestionList';
import { useEnclosingSheetCloseGuard } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { ListWithControls } from '#components/templates/ListWithControls';
import { Text } from '#components/atoms/Text';
import { DataStateView } from '#components/organisms/DataStateView';
import { catalogTestIDs } from '#features/catalog/testIDs';
import type {
  BaseSuggestionItem,
  SuggestionGroupConfig,
  SuggestionsHookResult,
} from '#features/catalog/types';
import { useOpening } from '#hooks/ui/useOpening';
import { useUsesWithoutAccount } from '#store/useAppStore';

export interface AddDetailsConfig {
  /** Shows the "Add Manually" affordance. */
  enabled: boolean;
}

export interface AddItemSheetConfig<
  T extends BaseSuggestionItem = BaseSuggestionItem,
> {
  /**
   * Every user-facing string on this config is an i18n KEY, resolved by
   * `AddItemSheet` at render: these configs are module-level constants, so a
   * `t()` here would freeze the copy in the bootstrap language.
   */
  titleKey: TranslationKey<'catalog'>;
  testIDPrefix: string;
  searchPlaceholderKey: TranslationKey<'catalog'>;
  suggestionGroups: SuggestionGroupConfig<T>[];
  addDetails: AddDetailsConfig;
  /** Defer the query past the sheet's open animation (a frame, then idle). */
  deferFetch: boolean;
  barcodeSource: 'pantry' | 'shoppingList';
  emptyStateMessageKey: TranslationKey<'catalog'>;
  emptyStateSubtextKey: TranslationKey<'catalog'>;
}

export interface AddItemSheetProps {
  visible: boolean;
  /** pantryId or shoppingListId. */
  contextId: string | undefined;
  onClose: () => void;
  /**
   * One opening: an `AddItemSheetContent` under the component that reads the
   * owner's data, so what that data changes re-renders the content in place.
   */
  children: React.ReactNode;
}

export interface AddItemSheetContentProps<
  T extends BaseSuggestionItem = BaseSuggestionItem,
> {
  onClose: () => void;
  config: AddItemSheetConfig<T>;
  suggestions: SuggestionsHookResult<T>;
  onQuickAddSearchSuggestion: (item: ItemSuggestion) => void;
  onQuickAddSuggestion: (item: T) => void;
  /** Hides the suggestion from this surface. */
  onDismissSuggestion?: (item: T) => void;
  /** Readies what the details step reads besides the name, as it opens. */
  onAddManually?: (searchValue: string) => void;
  /**
   * The step the sheet opens on. `details` is the + menu's "Add manually": the
   * sheet opens on the form, after asking `onAddManually('')` to prep it.
   */
  startStep?: 'search' | 'details';
  initialSearchQuery?: string;
  /** Defaults to true. */
  showImages?: boolean;
  /** Rendered above the action buttons. */
  tutorialHint?: React.ReactNode;
  /**
   * The details step, rendered IN PLACE in this sheet: one BottomSheetModal,
   * one backdrop, no stacking. Its form asks the sheet before input is lost.
   * `itemName` is what the search held: gorhom renders a sheet's content a
   * render behind its owner, so a name the owner stores reaches a form that
   * has already read its defaults.
   */
  renderDetails?: (step: {
    /** Leaves the step: back to the search, or closed if it opened here. */
    goBack: () => void;
    /** The header's leading button, which `goBack` answers. */
    leading: 'back' | 'close';
    itemName: string;
  }) => React.ReactNode;
}

/**
 * How many rows each section shows in the overview before a "More" affordance
 * drills into that source's full list. Keeps any single source (e.g. a polluted
 * recently-deleted list) from taking over the sheet.
 */
const PREVIEW_COUNT = 5;

/**
 * One opening, on the step asked for, the overview and an empty search. The
 * suggestions render once the open animation has settled.
 */
export function AddItemSheetContent<T extends BaseSuggestionItem>({
  onClose,
  config,
  suggestions,
  onQuickAddSearchSuggestion,
  onQuickAddSuggestion,
  onDismissSuggestion,
  onAddManually,
  startStep = 'search',
  initialSearchQuery = '',
  showImages = true,
  tutorialHint,
  renderDetails,
}: AddItemSheetContentProps<T>) {
  const { t } = useTranslation('catalog');
  const withoutAccount = useUsesWithoutAccount();
  const insets = useSafeAreaInsets();
  const searchBarRef = useRef<SearchBarRef>(null);

  // ONE sheet morphs between search, details and report: a second
  // BottomSheetModal races the global backdrop, and gorhom's default
  // `stackBehavior: 'switch'` minimizes this sheet rather than stacking on it.
  const openingStep =
    startStep === 'details' && renderDetails ? 'details' : 'search';
  const [step, setStep] = useState<'search' | 'details' | 'report'>(
    openingStep,
  );
  const goBackToSearch = () => {
    setStep('search');
  };
  const closeGuard = useEnclosingSheetCloseGuard();
  // A header's Back does not ask by itself, and this one drops the form.
  const leaveDetailsToSearch = () => {
    if (closeGuard) closeGuard.requestClose(goBackToSearch);
    else goBackToSearch();
  };
  const [manualName, setManualName] = useState('');
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const deferRender = config.deferFetch;
  const [shouldRenderSuggestions, setShouldRenderSuggestions] = useState(
    !deferRender,
  );
  useEffect(() => {
    if (!deferRender) return;
    const idleId = requestIdleCallback(() => setShouldRenderSuggestions(true));
    return () => cancelIdleCallback(idleId);
  }, [deferRender]);

  // Autocomplete search — debounceMs: 0 because the search bar already debounces
  const autocomplete = useItemAutocomplete({ debounceMs: 0 });
  const { handleSearchTermChange, reset: resetAutocomplete } = autocomplete;
  // Opened on a search, it runs as a typed one does; the field only shows it.
  useEffect(() => {
    if (initialSearchQuery) handleSearchTermChange(initialSearchQuery);
  }, [initialSearchQuery, handleSearchTermChange]);

  // Drill-down view state: when set, the sheet shows one source's full list
  // instead of the multi-section overview.
  const [activeSourceKey, setActiveSourceKey] = useState<string | null>(null);

  // The overview stands until the search answers.
  const hasSearchQuery = autocomplete.searchTerm.length >= 2;
  const hasSearchData =
    autocomplete.displayItems.length > 0 ||
    (hasSearchQuery && !autocomplete.isLoading);
  const showSearchResults = hasSearchQuery && hasSearchData;
  const showSuggestions = !showSearchResults;

  // Resolve the drilled-into section (if any) and its full item list. The
  // drill-down is shown only while its source still has items, so emptying the
  // list (adding everything) falls back to the overview without extra state.
  const activeGroup = activeSourceKey
    ? config.suggestionGroups.find(g => g.key === activeSourceKey)
    : undefined;
  const activeItems = activeGroup
    ? activeGroup.accessor(suggestions.grouped)
    : [];
  const inDrilldown =
    !!activeGroup && activeItems.length > 0 && showSuggestions;

  // Search handler - called after the search bar debounce
  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    handleSearchTermChange(text);
    // Searching always returns to the overview/results, never the drill-down.
    if (text.length >= 2) {
      setActiveSourceKey(null);
    }
  };

  // Opened on the form: the owner preps its inputs, as "Add manually" does.
  useEffect(() => {
    if (startStep === 'details') onAddManually?.('');
  }, [startStep, onAddManually]);

  // With `renderDetails` this same sheet morphs to the details step, keeping
  // its search snap height; the user can drag it up to the 95% max.
  const handleAddManually = () => {
    const searchValue = searchBarRef.current?.getValue() ?? '';
    onAddManually?.(searchValue);
    if (renderDetails) {
      // The bar unmounts with its debounce, taking text it has yet to report.
      if (searchValue !== searchQuery) handleSearchChange(searchValue);
      setManualName(searchValue);
      setStep('details');
    }
  };

  // Handle selecting a search suggestion
  const handleSelectSearchSuggestion = (item: ItemSuggestion) => {
    onQuickAddSearchSuggestion(item);
    // The field shows `searchQuery`, so this empties it too.
    setSearchQuery('');
    resetAutocomplete();
  };

  // The overview: each source's heading, then its first rows, with a "More"
  // that drills into the source's whole list.
  const overviewEntries = [...config.suggestionGroups]
    .sort((a, b) => a.priority - b.priority)
    .flatMap((group): SuggestionEntry<T>[] => {
      const items = group.accessor(suggestions.grouped);
      if (items.length === 0) return [];
      return [
        {
          kind: 'header',
          key: `header:${group.key}`,
          title: t(group.titleKey),
          onMore:
            items.length > PREVIEW_COUNT
              ? () => setActiveSourceKey(group.key)
              : undefined,
        },
        ...items.slice(0, PREVIEW_COUNT).map(
          (item): SuggestionEntry<T> => ({
            kind: 'row',
            key: `${group.key}:${item.id}`,
            item,
            dismissible: !!group.dismissible,
          }),
        ),
      ];
    });

  // The server makes them, so without an account there are none to miss.
  const leavesSuggestionsOut =
    withoutAccount && suggestions.state === 'offline';
  const suggestionsView =
    suggestions.state === 'loading' ? (
      <View style={styles.centeredSpinner}>
        <ThemedActivityIndicator size="small" />
      </View>
    ) : suggestions.state === 'error' || suggestions.state === 'offline' ? (
      <DataStateView state={suggestions.state} onRetry={suggestions.refetch} />
    ) : suggestions.state === 'empty' ? (
      <View style={styles.emptyInset}>
        <Text role="bodyStrong" tone="secondary" style={styles.emptyMessage}>
          {t(config.emptyStateMessageKey)}
        </Text>
        <Text role="caption" tone="tertiary" align="center">
          {t(config.emptyStateSubtextKey)}
        </Text>
      </View>
    ) : (
      <SuggestionList
        entries={overviewEntries}
        onQuickAdd={onQuickAddSuggestion}
        onDismiss={onDismissSuggestion}
        showImages={showImages}
        contentContainerStyle={styles.listContent(insets.bottom)}
      />
    );

  return (
    <View
      style={styles.sheetBody}
      testID={catalogTestIDs.addItemSheetModal(config.testIDPrefix)}
    >
      {step === 'report' ? (
        <ReportItemForm
          candidates={autocomplete.displayItems.map(item => ({
            id: item.id,
            name: item.name,
            imageUrl: item.imageUrl,
            brandName: item.brands[0]?.name,
          }))}
          onClose={goBackToSearch}
        />
      ) : step === 'details' && renderDetails ? (
        // Opened on the form, there is no search to go back to: it closes.
        renderDetails({
          ...(openingStep === 'details'
            ? { leading: 'close', goBack: onClose }
            : { leading: 'back', goBack: leaveDetailsToSearch }),
          itemName: manualName,
        })
      ) : inDrilldown ? (
        <SuggestionDrilldown
          title={t(activeGroup.titleKey)}
          entries={activeItems.map(
            (item): SuggestionEntry<T> => ({
              kind: 'row',
              key: item.id,
              item,
              dismissible: !!activeGroup.dismissible,
            }),
          )}
          onQuickAdd={onQuickAddSuggestion}
          onDismiss={onDismissSuggestion}
          showImages={showImages}
          onBack={() => setActiveSourceKey(null)}
          emptyLabel={t('addItemSheet.allAdded')}
        />
      ) : (
        <>
          <SheetHeaderSlot>
            <SheetHeader title={t(config.titleKey)} onClose={onClose} />
          </SheetHeaderSlot>
          <ListWithControls
            controls={
              <>
                <SearchBar
                  ref={searchBarRef}
                  testID={catalogTestIDs.addItemSheetSearchInput(
                    config.testIDPrefix,
                  )}
                  placeholder={t(config.searchPlaceholderKey)}
                  onChangeText={handleSearchChange}
                  onClear={() => setSearchQuery('')}
                  // Remounted on the way back from a step, it shows the search
                  // the results below still answer.
                  value={searchQuery}
                  debounceMs={250}
                  autoCapitalize="words"
                  returnKeyType="search"
                  isLoading={autocomplete.isLoading}
                />
                {showSearchResults ? null : (
                  <AddManuallyOption
                    label={t('labels.addManually')}
                    onPress={handleAddManually}
                    testIDPrefix={config.testIDPrefix}
                  />
                )}
                {/* The guide's hint, e.g. "Tap + next to an item to add it" */}
                {!!tutorialHint && !showSearchResults && tutorialHint}
              </>
            }
          >
            {showSearchResults ? (
              <BottomSheetScrollable
                style={styles.scrollView}
                contentContainerStyle={styles.listContent(insets.bottom)}
                showsVerticalScrollIndicator={false}
              >
                <ItemSuggestionsList
                  searchQuery={searchQuery}
                  suggestions={autocomplete.displayItems}
                  testIDPrefix={config.testIDPrefix}
                  onAddManually={handleAddManually}
                  onSelectSuggestion={handleSelectSearchSuggestion}
                  showBrands={false}
                  showImages={showImages}
                  onReportItem={
                    withoutAccount ? undefined : () => setStep('report')
                  }
                />
              </BottomSheetScrollable>
            ) : shouldRenderSuggestions && !leavesSuggestionsOut ? (
              suggestionsView
            ) : null}
          </ListWithControls>
        </>
      )}
    </View>
  );
}

/**
 * The add-item sheet, fresh each opening. gorhom's portal re-sends the whole
 * sheet in a second commit whenever its owner re-renders, so the owner reads
 * the data an add changes inside `children`, under the portal.
 */
export function AddItemSheet({
  visible,
  contextId,
  onClose,
  children,
}: AddItemSheetProps) {
  const open = visible && !!contextId;
  const opening = useOpening(open);

  return (
    <Sheet
      mode="list"
      // Each step sets its own bar.
      headerFromContent
      visible={open}
      onDismiss={onClose}
      snapPoints={['95%']}
      keyboardBehavior="extend"
      // Every step scrolls itself and pads its own end.
      bottomInset="content"
    >
      {opening ? <Fragment key={opening.id}>{children}</Fragment> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create(theme => ({
  // A plain flex parent, not BottomSheetView: a scrollable inside that one is
  // never height-bounded.
  sheetBody: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  listContent: (bottomInset: number) => ({
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: bottomInset + theme.spacing.md,
  }),
  centeredSpinner: {
    padding: theme.spacing.xl,
    alignItems: 'center',
  },
  emptyInset: {
    padding: theme.spacing.xl,
    alignItems: 'center',
  },
  emptyMessage: {
    marginBottom: theme.spacing.xs,
  },
}));
