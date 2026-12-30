import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { Pressable } from '#components/atoms/themedComponents';
import { BottomSheetScrollable } from '#components/atoms/BottomSheetScrollable';
import { NeedsAccountState } from '#components/organisms/NeedsAccountState';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { FlashList } from '@shopify/flash-list';
import { MVCP_DISABLED } from '#constants/flashListDefaults';
import { StyleSheet } from 'react-native-unistyles';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { FormFieldWrapper } from '#components/atoms/FormFieldWrapper';
import { singleLineInputStyle } from '#components/atoms/singleLineInputStyle';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import { useUnavailableReason } from '#store/useAppStore';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { Divider } from '#components/atoms/Divider';
import { catalogTestIDs } from '#features/catalog/testIDs';

const AutocompleteSeparator = () => <Divider style={styles.rowDividerInset} />;
// Every row is the same component, so one recycling pool is correct.
const getItemType = () => 'item';

interface BottomSheetAutocompleteInputProps<T> {
  // Input field props
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  /** Under the control while there is no error, which takes its place. */
  hint?: string;
  testID?: string;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';

  // Modal configuration
  title: string;
  searchPlaceholder: string;
  minSearchLength?: number;
  /**
   * Focusing the field opens the picker on what it lists before a term is
   * typed. Not for a field that is cleared in place, which it would cover.
   */
  opensOnFocus?: boolean;
  snapPoint?: string;

  // Data and rendering
  data: T[];
  loading?: boolean;
  renderItem: (item: T) => React.ReactElement;
  keyExtractor: (item: T) => string;
  onSelectItem: (item: T) => void;

  // Empty state
  emptyText: string;
  emptySubtext?: string;
  renderEmptyComponent?: () => React.ReactElement;
  renderLoadingComponent?: () => React.ReactElement;

  // Footer: a row after the suggestions; pressing it closes the picker as a pick does.
  footer?: { content: React.ReactNode; onPress: () => void };

  // Optional callbacks
  onSearchChange?: (searchTerm: string) => void;
  onModalOpen?: () => void;
  onModalClose?: () => void;
  /** The field itself was finished: blurred or submitted. */
  onEndEditing?: () => void;
}

export function BottomSheetAutocompleteInput<T>({
  // Input props
  label,
  value,
  onChangeText,
  placeholder,
  required,
  error,
  hint,
  testID,
  autoCapitalize,

  // Modal props
  title,
  searchPlaceholder,
  minSearchLength = 2,
  opensOnFocus = false,
  // Taller than the ~70% hosts this is usually pushed over, so it reads as a
  // separate stacked surface. It cannot clear every host (several reach 85-95%),
  // hence the prop: override `snapPoint` at those call sites.
  snapPoint = '85%',

  // Data props
  data,
  loading = false,
  renderItem,
  keyExtractor,
  onSelectItem,

  // Empty state
  emptyText,
  emptySubtext,
  renderEmptyComponent,
  renderLoadingComponent,

  footer,

  // Callbacks
  onSearchChange,
  onModalOpen,
  onModalClose,
  onEndEditing,
}: BottomSheetAutocompleteInputProps<T>) {
  const { t } = useTranslation('catalog');
  const field = useLabelledField({ label, required, error });
  const [userDismissed, setUserDismissed] = useState(false);
  /** What the field asked its rows for: a list to look through, or a term. */
  const [asked, setAsked] = useState<'none' | 'focused' | 'typed'>('none');
  const [showAutocomplete, setShowAutocomplete] = useState(false);
  const [searchTerm, setSearchTerm] = useState(value || '');

  const handleDismiss = () => {
    setUserDismissed(true);
    setAsked('none');
    setShowAutocomplete(false);
    onModalClose?.();
  };

  const unavailable = useUnavailableReason();

  // While the modal is open `searchTerm` is the source of truth, or the cursor jumps.
  const [prevValue, setPrevValue] = useState(value);
  const [prevShowAutocomplete, setPrevShowAutocomplete] =
    useState(showAutocomplete);
  if (value !== prevValue || showAutocomplete !== prevShowAutocomplete) {
    setPrevValue(value);
    setPrevShowAutocomplete(showAutocomplete);
    if (!showAutocomplete && value !== searchTerm) {
      setSearchTerm(value || '');
    }
  }

  // Rows or a footer are the whole condition: the hooks answer from the warmed
  // local sets when offline, so gating on connectivity hid suggestions the device
  // already had. Connectivity gates the network leg, inside the search hook.
  const shouldAutoOpen =
    (data.length > 0 || !!footer) &&
    (opensOnFocus || searchTerm.length >= minSearchLength) &&
    !userDismissed &&
    asked !== 'none';
  if (shouldAutoOpen && !showAutocomplete) {
    setShowAutocomplete(true);
  }

  const [prevShowAutoForCallback, setPrevShowAutoForCallback] = useState(false);
  if (showAutocomplete && !prevShowAutoForCallback) {
    onModalOpen?.();
  }
  if (showAutocomplete !== prevShowAutoForCallback) {
    setPrevShowAutoForCallback(showAutocomplete);
  }

  // The modal closes only on explicit user action: select, backdrop tap, or return.

  const startSearch = (by: 'focused' | 'typed') => {
    setAsked(by);
    setUserDismissed(false);
  };

  // The search opens empty, as its rows do: the value held is no term typed.
  const handleFocus = () => {
    startSearch('focused');
    setSearchTerm('');
    onSearchChange?.('');
  };

  const handleTextChange = (text: string) => {
    startSearch('typed');
    onChangeText(text);
    setSearchTerm(text);
  };

  /** Left with nothing typed, it wants no rows; a typed term is still to pick. */
  const handleEndEditing = () => {
    if (asked === 'focused') setAsked('none');
    onEndEditing?.();
  };

  const handleBottomSheetTextChange = (text: string) => {
    setSearchTerm(text);
    onChangeText(text);
    onSearchChange?.(text);
  };

  // Every exit closes the picker the same way; only what happens BEFORE differs.
  const dismissPicker = () => {
    setUserDismissed(true);
    setAsked('none');
    setShowAutocomplete(false);
    onModalClose?.();
  };

  const handleSelectItem = (item: T) => {
    onSelectItem(item);
    dismissPicker();
  };

  const handleSubmitCustomValue = () => {
    if (searchTerm.trim()) {
      onChangeText(searchTerm.trim());
    }
    dismissPicker();
  };

  // Nothing to commit — every keystroke already went back through `onChangeText`.
  // Content panning is off here, so without this button the only ways out are the
  // backdrop and the return key.
  const handleClose = dismissPicker;

  const defaultEmptyComponent = () => {
    if (unavailable === 'needsAccount') {
      return (
        <NeedsAccountState
          title={t('autocomplete.needsAccountTitle')}
          description={t('autocomplete.offlineSubtitle')}
          size="compact"
        />
      );
    }
    if (unavailable === 'offline') {
      return (
        <View style={styles.messageContainer}>
          <Icon name="cloud-offline-outline" size="xl" />
          <Text
            role="bodyStrong"
            tone="secondary"
            style={styles.emptyMessageInset}
          >
            {t('autocomplete.offlineTitle')}
          </Text>
          <Text role="caption" tone="secondary" align="center">
            {t('autocomplete.offlineSubtitle')}
          </Text>
        </View>
      );
    }

    return (
      <View style={styles.messageContainer}>
        <Text
          role="bodyStrong"
          tone="secondary"
          style={styles.emptyMessageInset}
        >
          {emptyText}
        </Text>
        {emptySubtext ? (
          <Text role="caption" tone="secondary" align="center">
            {emptySubtext}
          </Text>
        ) : null}
      </View>
    );
  };

  const renderAutocompleteItem = ({
    item,
    index,
  }: {
    item: T;
    index: number;
  }) => (
    <Pressable
      // Index-keyed off the field's testID: row content is per-field and often
      // translated. Selecting a suggestion hands back the ENTITY, where committing
      // the same text via return only calls `onChangeText` — different paths.
      testID={testID ? catalogTestIDs.suggestion(testID, index) : undefined}
      onPress={() => handleSelectItem(item)}
      style={({ pressed }) => pressed && styles.pressed}
    >
      {renderItem(item)}
    </Pressable>
  );

  const defaultLoadingComponent = () => (
    <View style={styles.messageContainer}>
      <Text role="body" tone="secondary">
        {t('loading.loading')}
      </Text>
    </View>
  );

  return (
    <FormFieldWrapper
      label={label ?? ''}
      error={error}
      hint={hint}
      required={required}
      labelProps={field.labelProps}
    >
      <ThemedTextInput
        style={[styles.fieldInput, error && styles.fieldInputError]}
        value={value}
        onChangeText={handleTextChange}
        onFocus={opensOnFocus ? handleFocus : undefined}
        onEndEditing={handleEndEditing}
        placeholder={placeholder}
        testID={testID}
        autoCapitalize={autoCapitalize}
        // The picker takes focus as its rows arrive, and iOS commits a
        // correction then: "gra" would search for "he's".
        autoCorrect={false}
        {...field.inputProps}
      />

      <Sheet
        mode="list"
        visible={showAutocomplete}
        onDismiss={handleDismiss}
        snapPoints={[snapPoint]}
        // 'push' stacks over a host sheet; the default 'switch' minimizes the
        // host, so the whole flow appears to dismiss.
        modalOptions={{
          stackBehavior: 'push',
          keyboardBlurBehavior: 'none',
          enableContentPanningGesture: false,
        }}
        header={<SheetHeader title={title} onClose={handleClose} borderless />}
      >
        <View style={styles.sheetBody}>
          <View style={styles.headerSection}>
            <ThemedTextInput
              style={styles.bottomSheetInput}
              defaultValue={searchTerm}
              onChangeText={handleBottomSheetTextChange}
              placeholder={searchPlaceholder}
              autoFocus={showAutocomplete}
              returnKeyType="done"
              onSubmitEditing={handleSubmitCustomValue}
              testID={
                testID ? catalogTestIDs.autocompleteSearch(testID) : undefined
              }
              autoCapitalize={autoCapitalize}
              // iOS commits a correction as the keyboard closes on a pick,
              // overwriting the value just picked.
              autoCorrect={false}
            />
          </View>
          <FlashList
            renderScrollComponent={BottomSheetScrollable}
            data={data}
            maintainVisibleContentPosition={MVCP_DISABLED}
            keyExtractor={keyExtractor}
            getItemType={getItemType}
            renderItem={renderAutocompleteItem}
            ItemSeparatorComponent={AutocompleteSeparator}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            ListFooterComponent={
              footer ? (
                <Pressable
                  onPress={() => {
                    footer.onPress();
                    dismissPicker();
                  }}
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  {footer.content}
                </Pressable>
              ) : null
            }
            ListEmptyComponent={
              loading
                ? renderLoadingComponent?.() ?? defaultLoadingComponent()
                : renderEmptyComponent?.() ?? defaultEmptyComponent()
            }
          />
        </View>
      </Sheet>
    </FormFieldWrapper>
  );
}

const styles = StyleSheet.create(theme => ({
  fieldInput: {
    ...singleLineInputStyle(theme),
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surface,
    color: theme.colors.textPrimary,
  },
  fieldInputError: {
    borderColor: theme.colors.error,
  },
  sheetBody: {
    flex: 1,
    gap: theme.layout.stackGap,
  },
  headerSection: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingTop: theme.spacing.sm,
  },
  listContent: {
    paddingBottom: theme.spacing.lg,
  },
  bottomSheetInput: {
    ...singleLineInputStyle(theme),
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.inputBackground,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    color: theme.colors.inputText,
  },
  // Under the rows' text, which sits on the gutter (`AutocompleteRow`).
  rowDividerInset: {
    marginHorizontal: theme.layout.pageGutter,
  },
  messageContainer: {
    flex: 1,
    paddingVertical: theme.spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.md,
  },
  emptyMessageInset: {
    marginBottom: theme.spacing.sm,
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
}));
