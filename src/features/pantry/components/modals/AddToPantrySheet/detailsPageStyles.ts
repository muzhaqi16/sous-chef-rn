import type { DimensionValue } from 'react-native';
import type { Theme } from '#theme/themes';

// Typed so the percentage keeps its `DimensionValue` type instead of widening
// to `string` when returned from the factory below.
const FULL_HEIGHT: DimensionValue = '100%';

// Shared by the AddToPantry detail pages. Spread into each page's
// `StyleSheet.create(theme => …)` so the values keep their ShadowTree binding.
export const detailsPageBaseStyles = (theme: Theme) => ({
  page: {
    flex: 1,
    minHeight: FULL_HEIGHT,
    flexGrow: 1,
  },
  // Each page is a stack, and its lead-in clears the page indicator above it.
  pageContent: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingTop: theme.layout.stackGap,
    paddingBottom: theme.spacing.md,
    flexGrow: 1,
    gap: theme.layout.stackGap,
  },
});
