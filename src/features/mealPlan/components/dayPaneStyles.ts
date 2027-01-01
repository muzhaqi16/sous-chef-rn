import { StyleSheet } from 'react-native-unistyles';

/** A day's meals and the pane beside them, on the page and its skeleton alike. */
export const dayPaneStyles = StyleSheet.create(theme => ({
  panes: {
    flexDirection: 'row',
    gap: theme.spacing.lg,
  },
  mealsPane: {
    flex: 3,
    gap: theme.layout.stackGap,
  },
  // A heading over its panel, spaced as a meal's is over its rows.
  sidePane: {
    flex: 2,
    gap: theme.spacing.sm,
  },
  place: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.sizes.touchTarget.min,
    paddingHorizontal: theme.layout.rowInsetHorizontal,
    borderRadius: theme.radii.xl,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    borderStyle: 'dashed',
  },
}));
