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
  const { t } = useTranslation();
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
