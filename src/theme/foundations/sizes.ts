/** Touch area a small control's padding adds, given back by a matching negative margin; never a `hitSlop` prop. */
export const hitSlop = {
  sm: 4,
  md: 8,
  lg: 12,
};

export const sizes = {
  hitSlop,
  // Component sizes
  button: {
    sm: 32,
    md: 44,
    lg: 56,
  },
  avatar: {
    xs: 24,
    sm: 32,
    md: 40,
    lg: 48,
    xl: 64,
    '2xl': 80,
  },
  icon: {
    '2xs': 12,
    '2xsPlus': 14,
    xs: 16,
    xsPlus: 18,
    sm: 20,
    md: 24,
    lg: 32,
    xl: 48,
    '2xl': 64,
    '3xl': 96,
  },
  // The fill an `IconButton` draws inside its platform-floor target.
  iconFill: {
    xs: 22,
    sm: 32,
    md: 36,
    lg: 40,
    xl: 44,
  },
  chip: {
    // A member chip holds an initial or a short name; the floor keeps a row of
    // them even when one label is a single character.
    minWidth: 60,
  },
  listImage: {
    width: 60,
    height: 60,
  },
  itemCard: {
    compact: {
      image: 48, // Slightly larger for better visibility
      height: 64, // Compact row height (48 + 8px padding each side = 64)
    },
    standard: {
      image: 60, // Current listImage - for optional large variant
      height: 87, // Standard row height
    },
  },
  // Touch target sizes. `min` is the platform floor, set in `themes.ts`
  // (`touchTarget.ts`): the core can't read the platform.
  touchTarget: {
    min: 44,
    sm: 40,
    md: 44,
    lg: 56,
  },
  // FAB (Floating Action Button)
  fab: {
    sm: 48,
    md: 56,
    lg: 64,
  },
  // Modal widths
  modal: {
    sm: 280,
    md: 400,
    lg: 600,
  },
  // The widest a page's content or a sheet grows, centred in a wider window:
  // Material's sheet width. Here, not in `layout`, which density scales.
  pageMaxWidth: 640,
  // Input heights
  input: {
    sm: 36,
    md: 44,
    lg: 52,
  },
};
