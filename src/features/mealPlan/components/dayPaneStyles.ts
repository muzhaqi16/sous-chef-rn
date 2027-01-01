import { StyleSheet } from 'react-native-unistyles';

/** A day's meals and the pane beside them, on the page and its skeleton alike. */
export const dayPaneStyles = StyleSheet.create(theme => ({
  panes: {
    flexDirection: 'row',
    gap: theme.spacing.lg,
  },
  meals: {
    gap: theme.layout.stackGap,
  },
  // By width, never `flex`: Yoga keeps a mounted view's first basis, so the
  // pane opening beside the meals would not narrow them. (react-native 0.88.2)
  mealsBesidePane: {
    width: '58%',
  },
  // A heading over its panel, spaced as a meal's is over its rows.
  sidePane: {
    flex: 1,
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
