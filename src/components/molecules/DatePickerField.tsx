import React, { useState } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { Keyboard, View } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { InfoRow } from '#components/atoms/InfoRow';
import { MonthCalendar } from '#components/molecules/MonthCalendar';
import { Reveal } from '#components/atoms/Reveal';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { Label } from '#components/atoms/Label';
import { Text } from '#components/atoms/Text';
import { formatMonthDayYear } from '#utils/formatters/date';
import { useTranslation } from '#i18n';
import { kitTestIDs } from '#components/testIDs';

interface DatePickerFieldProps {
  label?: string;
  value: Date | null;
  onChange: (date: Date | null) => void;
  placeholder?: string;
  minimumDate?: Date;
  maximumDate?: Date;
  required?: boolean;
  /** A set date can be cleared back to none. */
  clearable?: boolean;
  error?: string;
  /**
   * `'row'` shows a date already known as text, tapped to change it, rather
   * than as an input waiting for one.
   */
  presentation?: 'field' | 'row';
  /** The field's; the calendar's is `kitTestIDs.datePickerCalendar(testID)`. */
  testID?: string;
}

/**
 * A date as a field that slides the app's month calendar open under it, the
 * same on both platforms. Picking a day closes it.
 */
export const DatePickerField: React.FC<DatePickerFieldProps> = ({
  label,
  value,
  onChange,
  placeholder,
  minimumDate,
  maximumDate,
  required,
  clearable,
  error,
  presentation = 'field',
  testID,
}) => {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);

  const toggle = () => {
    // A keyboard left up by another field would cover the calendar.
    if (!open) Keyboard.dismiss();
    setOpen(!open);
  };

  const clear =
    clearable && value ? (
      <IconButton
        name="close"
        size="sm"
        tone="textSecondary"
        onPress={() => onChange(null)}
        accessibilityLabel={t('a11y.clearField', {
          label: label ?? t('labels.selectDate'),
        })}
        // Its start stays whole beside the field.
        pulled="end"
      />
    ) : null;

  const calendar = (
    <Reveal open={open}>
      <MonthCalendar
        selectedDate={value}
        onSelectDate={date => {
          onChange(date);
          setOpen(false);
        }}
        {...(minimumDate ? { minDate: minimumDate } : {})}
        {...(maximumDate ? { maxDate: maximumDate } : {})}
        {...(testID ? { testID: kitTestIDs.datePickerCalendar(testID) } : {})}
      />
    </Reveal>
  );

  if (presentation === 'row') {
    return (
      <View testID={testID}>
        <View style={styles.row}>
          <AppPressable
            style={styles.known}
            onPress={toggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
          >
            <InfoRow
              label={label ?? t('labels.selectDate')}
              value={null}
              icon="calendar-outline"
              showColon={false}
              showBorder={false}
            >
              <View style={styles.rowValue}>
                <Text role="bodyStrong">
                  {value
                    ? formatMonthDayYear(value)
                    : placeholder ?? t('labels.selectDate')}
                </Text>
                <ExpandChevron expanded={open} />
              </View>
            </InfoRow>
          </AppPressable>
          {clear}
        </View>
        {calendar}
      </View>
    );
  }

  return (
    <View testID={testID}>
      <View style={styles.labelled}>
        {label ? <Label required={required}>{label}</Label> : null}
        <View style={styles.row}>
          <AppPressable
            style={[styles.input, error && styles.inputError]}
            onPress={toggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
          >
            <Icon name="calendar-outline" size="sm" tone="textSecondary" />
            <Text style={[styles.dateText, !value && styles.placeholder]}>
              {value
                ? formatMonthDayYear(value)
                : placeholder ?? t('labels.selectDate')}
            </Text>
          </AppPressable>
          {clear}
        </View>
      </View>
      {error ? (
        <Text role="error" tone="error" style={styles.errorText}>
          {error}
        </Text>
      ) : null}
      {calendar}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  // A label over its control: the field spaces them, the label carries no margin.
  labelled: {
    gap: theme.spacing.sm,
  },
  input: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: theme.sizes.input.md,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.inputBackground,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    gap: theme.spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  known: {
    flex: 1,
  },
  inputError: {
    borderColor: theme.colors.error,
  },
  dateText: {
    flex: 1,
    color: theme.colors.inputText,
  },
  placeholder: {
    color: theme.colors.textSecondary,
  },
  errorText: {
    marginTop: theme.spacing.xs,
  },
  rowValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
}));
