import { StyleSheet } from 'react-native-unistyles';

/**
 * Shared by the screen and its sections, so a row in one looks like a row in
 * the next — splitting the sheet per section is how that stops being true.
 */
export const listSettingsStyles = StyleSheet.create(theme => ({
  stack: {
    gap: theme.layout.stackGap,
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
  // A read value among the pressed rows of a settings card, on their inset.
  infoRow: {
    paddingHorizontal: theme.spacing.md,
  },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    paddingHorizontal: theme.spacing.base,
    paddingVertical: theme.spacing.smPlus,
    backgroundColor: theme.colors.surface,
  },
  sectionTitle: {
    marginBottom: theme.spacing.sm,
  },
  fieldNote: {
    marginTop: theme.spacing.sm,
  },
}));
