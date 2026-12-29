import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { Text } from '#components/atoms/Text';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { useTranslation } from '#i18n';
import { requirePlatform } from '#platform/install';

// Every start of a quantity, `,` as well as `.` for a comma-locale keypad:
// "1 1/" can still become one, "1a" cannot.
const QUANTITY_START = /^(\d+([.,]\d*|\s+(\d+(\/\d*)?)?|\/\d*)?)?$/;

type QuantityTextInputProps = Omit<
  React.ComponentProps<typeof ThemedTextInput>,
  'keyboardType'
> & {
  /** Off for a field whose parser rejects `/`: no slash key is drawn. */
  takesFractions?: boolean;
};

/**
 * The field a quantity is typed in. It opens the device's quantity keypad, and
 * a keystroke no quantity starts with (a hardware key, a pasted word) is
 * dropped: TextInput puts its `value` back.
 *
 * Android has no number pad with `/`, so while focused the field draws that key
 * over the end of its host's row: inside it there is no room beside "1 1/4".
 */
export const QuantityTextInput = ({
  takesFractions = true,
  value = '',
  onChangeText,
  onFocus,
  onBlur,
  onSelectionChange,
  ...rest
}: QuantityTextInputProps) => {
  const { t } = useTranslation('common');
  const [isFocused, setIsFocused] = useState(false);
  // Where the slash key leaves the caret, until the field reports its own: a
  // selection kept over the new text would be typed over by the next digit.
  const [caret, setCaret] = useState<number | null>(null);
  const isAndroid = requirePlatform('platformInfo').os === 'android';

  const withSlash = `${value.trim()}/`;
  const slashFits = value.trim() !== '' && QUANTITY_START.test(withSlash);
  const addSlash = () => {
    onChangeText?.(withSlash);
    setCaret(withSlash.length);
  };

  return (
    <>
      <ThemedTextInput
        {...rest}
        value={value}
        selection={caret === null ? undefined : { start: caret, end: caret }}
        onSelectionChange={event => {
          setCaret(null);
          onSelectionChange?.(event);
        }}
        keyboardType={isAndroid ? 'decimal-pad' : 'numbers-and-punctuation'}
        onChangeText={text => {
          if (QUANTITY_START.test(text.trim())) onChangeText?.(text);
        }}
        onFocus={event => {
          setIsFocused(true);
          onFocus?.(event);
        }}
        onBlur={event => {
          setIsFocused(false);
          onBlur?.(event);
        }}
      />
      {isAndroid && takesFractions && isFocused ? (
        <AppPressable
          style={styles.slashTarget}
          onPress={addSlash}
          disabled={!slashFits}
          accessibilityState={{ disabled: !slashFits }}
          accessibilityLabel={t('a11y.fractionSlash')}
        >
          <View style={styles.slashKey}>
            <Text role="bodyStrong" tone={slashFits ? 'primary' : 'secondary'}>
              /
            </Text>
          </View>
        </AppPressable>
      ) : null}
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  slashTarget: {
    position: 'absolute',
    bottom: '100%',
    right: 0,
    width: theme.sizes.touchTarget.min,
    height: theme.sizes.touchTarget.min,
    justifyContent: 'center',
  },
  slashKey: {
    height: theme.sizes.iconFill.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    backgroundColor: theme.colors.surface,
  },
}));
