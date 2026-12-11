import { StyleSheet } from 'react-native-unistyles';

export const commonStyles = StyleSheet.create(theme => ({
  cardWithShadow: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    padding: theme.spacing.md,
    boxShadow: [
      {
        offsetX: 0,
        offsetY: 2,
        blurRadius: 4,
        spreadDistance: 0,
        color: `${theme.colors.primaryDark}1A`,
      },
    ],
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowSpaceBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
    paddingVertical: theme.spacing.sm,
  },

  // A bar's first and last GLYPH sit on the page gutter, the touch target's
  // slack subtracted. Computed, as the gutter scales with density and the
  // touch target does not.
  // A bar button's own round surface, so it reads over a photo where the
  // platform sets no glass behind it.
  photoChip: {
    width: theme.sizes.touchTarget.md,
    height: theme.sizes.touchTarget.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.background,
    ...theme.shadows.sm,
  },
  barInset: {
    paddingHorizontal:
      theme.layout.pageGutter -
      (theme.sizes.touchTarget.md - theme.sizes.icon.md) / 2,
  },

  settingsSectionTitle: {
    ...theme.type.bodyStrong,
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.md,
  },
  settingsLabel: {
    ...theme.type.label,
    color: theme.colors.textSecondary,
    marginBottom: theme.spacing.sm,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.base,
  },
  settingsRowInfo: {
    flex: 1,
    marginRight: theme.spacing.base,
  },
  settingsRowDescription: {
    ...theme.type.caption,
    color: theme.colors.textSecondary,
    marginTop: theme.spacing.xs,
  },

  // The row's own `gap` spaces this from the text, so it carries no margin.
  listItemImageContainerCompact: {
    width: theme.sizes.itemCard.compact.image,
    height: theme.sizes.itemCard.compact.image,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    // Hairline border + tinted fill, so an empty placeholder tile reads as a
    // deliberate thumbnail rather than a gap.
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.borderLight,
    backgroundColor: theme.colors.surfaceVariant,
    ...theme.shadows.sm,
  },
  listItemImageCompact: {
    width: theme.sizes.itemCard.compact.image,
    height: theme.sizes.itemCard.compact.image,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    resizeMode: 'cover',
  },
  // The list row: `RowCard` its card, `rowSurface` its fill, `rowContent` its
  // slots. No gap, radius or shadow of its own: the card owns those. No
  // horizontal inset: the list that renders the row owns the page gutter.
  rowSurface: {
    backgroundColor: theme.colors.surface,
    // Keeps the row's slots inside this view. A background-only view lends its
    // children to the nearest ancestor that holds its own, and Fabric can
    // re-insert them there under this fill: the checkbox and badge vanish.
    isolation: 'isolate',
  },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.layout.rowSlotGap,
    paddingVertical: theme.layout.rowInset,
    paddingHorizontal: theme.layout.rowInsetHorizontal,
    // `minHeight`, not a height: a two-line title grows rather than clips. A
    // photo row's height at every density, so a row without one matches it.
    minHeight: theme.sizes.itemCard.compact.image + theme.layout.rowInset * 2,
  },
  rowTextGap: {
    marginTop: theme.layout.rowTextGap,
  },

  shadow: theme.shadows.card,

  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.background,
  },
  loadingText: {
    marginTop: theme.spacing.md,
    ...theme.type.body,
    color: theme.colors.textSecondary,
  },

  bottomSheetScrollView: {
    flex: 1,
  },
  // A sheet's own gutter insets the sides.
  bottomSheetContent: {
    paddingVertical: theme.spacing.md,
  },
  // A block in the sheet's stack: the sheet spaces it, so no margin here.
  bottomSheetItemInfo: {
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
    backgroundColor: theme.colors.surfaceVariant,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  bottomSheetItemName: {
    ...theme.type.heading,
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.xs,
  },
  bottomSheetItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bottomSheetSectionLabel: {
    ...theme.type.label,
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.sm,
  },
  bottomSheetInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: theme.spacing.xs,
  },
  bottomSheetHelperText: {
    ...theme.type.caption,
    color: theme.colors.textSecondary,
    marginTop: theme.spacing.xs,
  },
  // Chips that wrap onto further lines, as a sheet's choices do.
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },

  caption: {
    ...theme.type.caption,
    color: theme.colors.textSecondary,
  },
}));
