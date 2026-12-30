import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  Keyboard,
  View,
  type LayoutChangeEvent,
  type ReturnKeyTypeOptions,
  type ViewInstance,
} from 'react-native';
// The dropdown must own its scroll gesture inside a draggable bottom sheet.
// RNGH's ScrollView prevents the sheet's pan handler from interrupting it.
import { ScrollView } from 'react-native-gesture-handler';
import { ThemedActivityIndicator } from '#components/atoms/themedComponents';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
// Themed wrapper, not gorhom's raw `BottomSheetTextInput`: the raw one sets no
// `placeholderTextColor` and falls back to the OS default, ignoring the theme.
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { assignRef, type FocusableInputRef } from '#components/atoms/inputRef';
import { KEYBOARD_TAPS } from '#components/atoms/keyboardTaps';
import { Label } from '#components/atoms/Label';
import { singleLineInputStyle } from '#components/atoms/singleLineInputStyle';
import { Text } from '#components/atoms/Text';
import { Divider } from '#components/atoms/Divider';
import { useScrollToView } from '#context/ScrollToViewContext';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';

/** Tallest the suggestion list is allowed to get. */
const DROPDOWN_MAX_HEIGHT = 220;
/** Shortest it is cut to where the keyboard leaves less room: two rows and a bit. */
const DROPDOWN_MIN_HEIGHT = 110;
/** The list's offset below the input; mirrored from `suggestionsContainer.marginTop`. */
const DROPDOWN_GAP = 4;

/** How the return key moves on from a field: the next field's input, or done. */
export interface FieldChaining {
  inputRef?: React.Ref<FocusableInputRef>;
  returnKeyType?: ReturnKeyTypeOptions;
  onSubmitEditing?: () => void;
}

export interface InlineAutocompleteProps<T> {
  // Core
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  /** Under the control while there is no error, which takes its place. */
  hint?: string;
  testID?: string;

  // Data
  items: T[];
  loading?: boolean;

  // Config
  minSearchLength?: number;
  maxResults?: number;

  // Rendering
  renderItem: (item: T, index: number) => React.ReactNode;
  keyExtractor: (item: T) => string;
  onSelect: (item: T) => void;

  // Footer: a row after the suggestions; pressing it closes the list as a pick does.
  footer?: { content: React.ReactNode; onPress: () => void };

  /** The device holds every option, so no match is an answer even offline. */
  holdsEverything?: boolean;

  // Input
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  /** The field itself was finished: blurred or submitted. */
  onEndEditing?: () => void;
  chaining?: FieldChaining;

  // Renders a spacer of the open list's height: the list is absolute, so an
  // `enableDynamicSizing` sheet doesn't measure it and it opens past the sheet's
  // bottom edge, into the keyboard. A fixed-height container has the room.
  reserveDropdownSpace?: boolean;
}

// The suggestion list is an absolute overlay and RN `zIndex` orders SIBLINGS
// only, so every level up to the overlap needs a descending zIndex on a
// `collapsable={false}` view: wrap stacked form rows in `DropdownStack`.
export function InlineAutocomplete<T>({
  label,
  value,
  onChangeText,
  placeholder,
  required,
  error,
  hint,
  testID,
  items,
  loading = false,
  minSearchLength = 1,
  maxResults = 6,
  renderItem,
  keyExtractor,
  onSelect,
  footer,
  holdsEverything = false,
  autoCapitalize = 'none',
  reserveDropdownSpace = false,
  onEndEditing,
  chaining,
}: InlineAutocompleteProps<T>) {
  const [searchTerm, setSearchTerm] = useState(value);
  const [showDropdown, setShowDropdown] = useState(false);
  // Starts at the list's maximum so the first frame reserves too much rather than
  // too little — settling down reads better than growing into place.
  const [dropdownHeight, setDropdownHeight] = useState(
    DROPDOWN_MAX_HEIGHT + DROPDOWN_GAP,
  );
  const [hasMeasuredDropdown, setHasMeasuredDropdown] = useState(false);
  const [maxHeight, setMaxHeight] = useState(DROPDOWN_MAX_HEIGHT);

  const slicedItems = items.slice(0, maxResults);

  const hasSearchQuery = searchTerm.length >= minSearchLength;
  const hasData = slicedItems.length > 0 || (hasSearchQuery && !loading);
  const shouldShowDropdown = showDropdown && hasSearchQuery && hasData;
  const noMatch = useNoMatchCopy(searchTerm, holdsEverything);
  // The parent has this term: until it does, `items` answer the last one.
  const saysNoHeldMatch =
    noMatch.heldOnly && slicedItems.length === 0 && searchTerm === value;
  // `shouldShowDropdown` is also true for a settled search that matched NOTHING,
  // so one condition drives both the list and its reserved space — the space can
  // never be held open for a list that isn't there.
  const isDropdownOpen =
    shouldShowDropdown &&
    (slicedItems.length > 0 || !!footer || saysNoHeldMatch);

  // The list goes momentarily empty mid-search — a debounce running, a page in
  // flight — and the reserved space is held across that. Releasing it would step
  // a sheet sized to its own content down and back up on every keystroke.
  const isReservingSpace =
    isDropdownOpen || (showDropdown && hasSearchQuery && loading);

  // Forget the height when the session ends, or reopening with fewer results
  // reserves the taller list's space until `onLayout` corrects it. Adjusted
  // during render so the reset lands in the commit that closed the dropdown.
  const [wasReservingSpace, setWasReservingSpace] = useState(isReservingSpace);
  if (isReservingSpace !== wasReservingSpace) {
    setWasReservingSpace(isReservingSpace);
    if (!isReservingSpace) {
      setDropdownHeight(DROPDOWN_MAX_HEIGHT + DROPDOWN_GAP);
      setHasMeasuredDropdown(false);
      setMaxHeight(DROPDOWN_MAX_HEIGHT);
    }
  }

  const root = useRef<ViewInstance>(null);
  const list = useRef<ViewInstance>(null);
  const scrollToView = useScrollToView();
  // The scroller keeps the field above the keyboard, not the list under it. A
  // list taller than the room is cut to it, or its last rows are out of reach.
  const showList = () => {
    if (!scrollToView || !root.current || !list.current) return;
    const excess = scrollToView(root.current, list.current);
    if (excess === 0) return;
    const { height } = list.current.getBoundingClientRect();
    setMaxHeight(Math.max(height - excess, DROPDOWN_MIN_HEIGHT));
  };
  const keyboardShown = useEffectEvent(showList);
  // A field that already names something opens its list before the keyboard.
  useEffect(() => {
    if (!isDropdownOpen) return undefined;
    const shown = Keyboard.addListener('keyboardDidShow', () =>
      keyboardShown(),
    );
    return () => shown.remove();
  }, [isDropdownOpen]);

  // Within one session the reserve only GROWS: a result set that shrinks as the
  // term narrows must not shrink the host with it. The first measurement is the
  // exception — it replaces the deliberately-too-tall placeholder outright.
  const handleDropdownLayout = (event: LayoutChangeEvent) => {
    showList();
    if (!reserveDropdownSpace) return;
    const measured = event.nativeEvent.layout.height + DROPDOWN_GAP;
    setHasMeasuredDropdown(true);
    setDropdownHeight(prev =>
      hasMeasuredDropdown ? Math.max(prev, measured) : measured,
    );
  };

  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setSearchTerm(value);
  }

  // The host hears every keystroke at once, as from any text field: a form
  // saved straight after typing holds what was typed. Searches debounce in
  // their own hooks.
  const handleTextChange = (text: string) => {
    setSearchTerm(text);
    setShowDropdown(true);
    onChangeText(text);
  };

  const closeList = () => {
    setShowDropdown(false);
  };

  const handleSelect = (item: T) => {
    closeList();
    onSelect(item);
  };

  const handleBlur = () => {
    // Delay hiding to allow tap on suggestion
    setTimeout(() => setShowDropdown(false), 200);
  };

  const handleFocus = () => {
    if (searchTerm.length >= minSearchLength && slicedItems.length > 0) {
      setShowDropdown(true);
    }
  };

  const variantStyles = styles.useVariants({ error: !!error });
  const field = useLabelledField({ label, required, error });

  return (
    <>
      {/* collapsable={false}: this view carries the dropdown's own zIndex; if
          Android view flattening pruned it, the overlay would lose its stacking. */}
      <View ref={root} style={variantStyles.container} collapsable={false}>
        <View style={variantStyles.labelled}>
          {label ? (
            <Label required={required} {...field.labelProps}>
              {label}
            </Label>
          ) : null}
          <View style={variantStyles.inputContainer}>
            <ThemedTextInput
              style={variantStyles.input}
              value={searchTerm}
              onChangeText={handleTextChange}
              placeholder={placeholder}
              onBlur={handleBlur}
              onEndEditing={onEndEditing}
              onFocus={handleFocus}
              autoCapitalize={autoCapitalize}
              // iOS commits a correction as the field is left, which rewrites a
              // unit or a brand it does not know.
              autoCorrect={false}
              testID={testID}
              {...field.inputProps}
              ref={node => assignRef(chaining?.inputRef, node)}
              returnKeyType={chaining?.returnKeyType}
              onSubmitEditing={chaining?.onSubmitEditing}
              // Hands focus on without the keyboard dropping in between.
              submitBehavior={chaining?.onSubmitEditing ? 'submit' : undefined}
            />
            {!!loading && !!hasSearchQuery && (
              <ThemedActivityIndicator
                size="small"
                style={variantStyles.loadingIndicator}
              />
            )}
          </View>
        </View>
        {error ? (
          <Text role="error" tone="error" style={variantStyles.errorText}>
            {error}
          </Text>
        ) : hint ? (
          <Text role="caption" tone="tertiary" style={variantStyles.errorText}>
            {hint}
          </Text>
        ) : null}
        {!!isDropdownOpen && (
          <View
            ref={list}
            testID={catalogTestIDs.dropdownList}
            style={[variantStyles.suggestionsContainer, { maxHeight }]}
            onLayout={handleDropdownLayout}
          >
            <ScrollView
              style={variantStyles.scrollView}
              {...KEYBOARD_TAPS}
              nestedScrollEnabled={true}
              showsVerticalScrollIndicator={true}
            >
              {slicedItems.map((item, index) => (
                <React.Fragment key={keyExtractor(item)}>
                  <AppPressable
                    onPress={() => handleSelect(item)}
                    style={variantStyles.suggestion}
                  >
                    {renderItem(item, index)}
                  </AppPressable>
                  {index < slicedItems.length - 1 && <Divider />}
                </React.Fragment>
              ))}
              {saysNoHeldMatch ? (
                <View style={variantStyles.note}>
                  <Text role="bodyStrong" tone="secondary">
                    {noMatch.title}
                  </Text>
                  <Text role="caption" tone="secondary">
                    {noMatch.description}
                  </Text>
                </View>
              ) : null}
              {footer ? (
                <AppPressable
                  onPress={() => {
                    closeList();
                    footer.onPress();
                  }}
                >
                  {footer.content}
                </AppPressable>
              ) : null}
            </ScrollView>
          </View>
        )}
      </View>
      {/* A sibling, not a child: the list is anchored at `top: '100%'`, so a
          spacer inside would push it down instead of making room. That is also
          why it needs an explicit zIndex and `collapsable={false}` — it covers
          exactly the dropdown's region, and at the default it swallows every
          suggestion tap. Android-only, invisible to typecheck/lint/jest. */}
      {!!isReservingSpace && !!reserveDropdownSpace && (
        <View
          collapsable={false}
          testID={catalogTestIDs.dropdownSpacer}
          style={[variantStyles.dropdownSpacer, { height: dropdownHeight }]}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create(theme => ({
  container: {
    position: 'relative',
    zIndex: theme.zIndex.elevated,
  },
  // A label over its input, spaced as `FormFieldWrapper` spaces its own.
  labelled: {
    gap: theme.spacing.sm,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  input: {
    ...singleLineInputStyle(theme),
    flex: 1,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    paddingRight: theme.spacing.xl, // Space for loading indicator
    backgroundColor: theme.colors.inputBackground,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    color: theme.colors.inputText,
    variants: {
      error: {
        true: { borderColor: theme.colors.error },
      },
    },
  },
  errorText: {
    marginTop: theme.spacing.xs,
  },
  loadingIndicator: {
    position: 'absolute',
    right: theme.spacing.sm,
  },
  dropdownSpacer: {
    // Below the container's own step so the dropdown paints over it, and
    // non-zero so Android's view flattening cannot prune the ordering.
    zIndex: theme.zIndex.raised,
  },
  suggestionsContainer: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    marginTop: DROPDOWN_GAP,
    zIndex: theme.zIndex.dropdown,
    overflow: 'hidden',
    ...theme.shadows.lg,
  },
  scrollView: {
    flex: 1,
  },
  suggestion: {
    minHeight: theme.sizes.touchTarget.min,
    justifyContent: 'center',
  },
  note: {
    padding: theme.spacing.md,
  },
}));
