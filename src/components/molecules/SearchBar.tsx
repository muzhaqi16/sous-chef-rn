import React, {
  type FC,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useState,
} from 'react';
import type { StyleProp, ViewStyle, TextInputProps } from 'react-native';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { BaseInput } from '#components/molecules/BaseInput/BaseInput';
import { CountBadge } from '#components/atoms/CountBadge';
import { Pressable } from '#components/atoms/themedComponents';
import { gutterTargetGeometry } from '#components/molecules/BarActions';
import { commonStyles } from '#styles/commonStyles';
import { Icon, type IconName } from '#components/atoms/Icon';

export interface SearchBarAction {
  icon: IconName;
  onPress: () => void;
  /** A count over the icon, such as active filters; hidden at zero. */
  badge?: number;
  /** What the control does; its icon's name is no label. */
  accessibilityLabel: string;
  testID?: string;
}

export interface SearchBarRef {
  /** What the field shows, which a debounce may not have reported yet. */
  getValue: () => string;
}

type SearchBarProps = Omit<
  TextInputProps,
  'style' | 'value' | 'defaultValue'
> & {
  ref?: Ref<SearchBarRef>;
  /**
   * The text to show: read when the field mounts, and again whenever it
   * changes to something the field did not report, as a reset from outside,
   * which drops a change not reported yet. An echo of what was typed changes
   * nothing.
   */
  value?: string;
  /** What was typed, after `debounceMs` of quiet; a clear reports at once. */
  onChangeText: (text: string) => void;
  /** Milliseconds of quiet before a change is reported; 0 reports each one. */
  debounceMs?: number;
  /** Shows a spinner in the field while a search is in flight. */
  isLoading?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<ViewStyle>;
  listName?: string;
  itemCount?: number;
  completedCount?: number;
  /**
   * The one control beside the field, which sorts or filters the list below.
   * Nothing else sits beside or inside a search field.
   */
  accessory?: SearchBarAction;
  /**
   * Makes the field a button that opens a picker, `value` showing what was
   * picked; its label and testID go to the button, the accessory beside it.
   */
  onPress?: () => void;
  /** Extra handler invoked when the clear (✕) button is tapped, in addition to
   * emptying the field. Use to also reset dependent state (e.g. cancel a search
   * and return to the default list). */
  onClear?: () => void;
};

/** The one control beside the field: a plain icon, its count badge over it. */
const SearchAccessory: FC<{ action: SearchBarAction }> = ({ action }) => (
  <Pressable
    onPress={action.onPress}
    accessibilityRole="button"
    accessibilityLabel={action.accessibilityLabel}
    testID={action.testID}
    style={styles.accessory}
  >
    <View>
      <Icon name={action.icon} size="md" tone="primary" />
      <CountBadge count={action.badge} />
    </View>
  </Pressable>
);

export const SearchBar = ({
  ref,
  value,
  onChangeText,
  debounceMs = 0,
  isLoading = false,
  placeholder,
  containerStyle,
  inputStyle,
  accessory,
  onPress,
  onClear,
  accessibilityLabel,
  testID,
  ...textInputProps
}: SearchBarProps) => {
  const { t } = useTranslation('common');
  const resolvedPlaceholder = placeholder ?? t('searchBar.placeholder');

  const [text, setText] = useState(value ?? '');
  // What the caller was last told, so its echo is not read as a reset.
  const [reported, setReported] = useState(value ?? '');
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    if (value !== undefined && value !== reported) {
      setText(value);
      setReported(value);
    }
  }

  const report = (next: string) => {
    setReported(next);
    onChangeText(next);
  };

  const reportTyped = useEffectEvent(() => report(text));
  useEffect(() => {
    if (text === reported) return;
    const timer = setTimeout(() => reportTyped(), debounceMs);
    return () => clearTimeout(timer);
  }, [text, reported, debounceMs]);

  const handleChangeText = (next: string) => {
    setText(next);
    if (debounceMs <= 0) report(next);
  };

  // Empties the field and the filter it drives, at once.
  const handleClear = () => {
    setText('');
    report('');
    onClear?.();
  };

  useImperativeHandle(ref, () => ({ getValue: () => text }));

  const field = (
    <BaseInput
      value={text}
      onChangeText={handleChangeText}
      placeholder={resolvedPlaceholder}
      style={inputStyle}
      containerStyle={[styles.inputContainer, commonStyles.shadow]}
      // A picker's field takes no press of its own: the picker clears it.
      showClearIcon={!onPress && text.length > 0}
      isLoading={isLoading}
      onClear={handleClear}
      // Every search field shows it, so every one reads as the same field.
      leftIcon={<Icon name="search" size="xs" tone="textTertiary" />}
      // A search names stores, brands and dishes no dictionary knows: iOS
      // turned "aldi" into "Adi". A caller may turn it back on.
      autoCorrect={false}
      {...textInputProps}
      {...(onPress ? { editable: false } : { accessibilityLabel, testID })}
    />
  );

  return (
    <View style={[styles.container(!!accessory), containerStyle]}>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          testID={testID}
          style={styles.picker}
        >
          <View pointerEvents="none" style={styles.pickerField}>
            {field}
          </View>
        </Pressable>
      ) : (
        field
      )}
      {accessory ? <SearchAccessory action={accessory} /> : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => {
  // The accessory is a whole target, its glyph on the gutter: the bar reaches
  // into the gutter by the glyph's slack, so the target lies inside the bar.
  const { box, pull } = gutterTargetGeometry(theme);
  return {
    container: (withAccessory: boolean) => ({
      flexDirection: 'row',
      alignItems: 'center',
      ...(withAccessory && { marginRight: -pull }),
    }),
    accessory: {
      marginLeft: theme.spacing.sm - pull,
      minWidth: box,
      minHeight: box,
      alignItems: 'center',
      justifyContent: 'center',
    },
    picker: {
      flex: 1,
    },
    pickerField: {
      flexDirection: 'row',
    },
    inputContainer: {
      flex: 1,
      borderRadius: theme.radii.md,
      borderCurve: 'continuous',
    },
  };
});
