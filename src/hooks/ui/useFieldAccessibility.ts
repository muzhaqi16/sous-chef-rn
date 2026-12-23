import { useId } from 'react';
import { Platform } from 'react-native';
import { useTranslation } from '#i18n';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

interface FieldAccessibilityInput {
  /** The label shown above the field. */
  label?: string;
  required?: boolean;
  error?: string;
  /** A caller's own name for the field, used in place of `label`. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

/**
 * A text field's accessible name and hint. The name is the visible label, never
 * the placeholder TalkBack falls back to; "required" and the current error join
 * the name, since a screen reader user can turn hints off.
 */
export function useFieldAccessibility({
  label,
  required = false,
  error,
  accessibilityLabel,
  accessibilityHint,
}: FieldAccessibilityInput) {
  const { t } = useTranslation('common');
  const name = accessibilityLabel ?? label;
  const fullName =
    required && name ? t('a11y.requiredField', { label: name }) : name;

  return {
    accessibilityLabel: error
      ? accessibilityLabelOf(fullName, t('a11y.fieldError', { error }))
      : fullName,
    accessibilityHint,
  };
}

/**
 * `useFieldAccessibility` for a field with a visible label. TalkBack speaks an
 * edit field's text or placeholder in place of its name, and names it only
 * through the view that labels it, so on Android that view speaks "required"
 * and the error too. VoiceOver reads them on the field, and the label beside it.
 */
export function useLabelledField(input: FieldAccessibilityInput) {
  const { label, required, error } = input;
  const labelId = useId();
  const { accessibilityLabel } = useFieldAccessibility({
    label,
    required,
    error,
  });

  return {
    labelProps: {
      nativeID: labelId,
      accessibilityLabel:
        Platform.OS === 'android' && (required || error)
          ? accessibilityLabel
          : undefined,
    },
    inputProps: {
      ...useFieldAccessibility(input),
      accessibilityLabelledBy: label ? labelId : undefined,
    },
  };
}
