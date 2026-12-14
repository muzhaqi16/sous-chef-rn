import { StyleSheet } from 'react-native-unistyles';

export default StyleSheet.create(theme => ({
  container: {
    gap: theme.spacing.xs,
  },

  label: {
    fontSize: {
      xs: theme.fonts.size.sm,
      md: theme.fonts.size.md,
    },
    fontWeight: theme.fonts.weight.medium,
    color: theme.colors.textSecondary,
    marginBottom: {
      xs: theme.spacing.xs,
      md: theme.spacing.sm,
    },
  },

  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.inputBackground,
    minHeight: {
      xs: 44,
      sm: 48,
      md: 52,
    },
    // Groups merge in the order written, so `error` after `focused` keeps a
    // field in error red while it has focus.
    variants: {
      focused: {
        true: { borderColor: theme.colors.primary },
      },
      error: {
        true: { borderColor: theme.colors.error },
      },
    },
  },

  input: {
    flex: 1,
    alignSelf: 'stretch',
    textAlignVertical: 'center',
    fontSize: {
      xs: theme.fonts.size.sm,
      md: theme.fonts.size.md,
    },
    color: theme.colors.textPrimary,
    backgroundColor: 'transparent',
    borderWidth: theme.borderWidth.none,
    paddingHorizontal: {
      xs: theme.spacing.sm,
      md: theme.spacing.md,
    },
    paddingVertical: 0,
  },

  // iOS draws a multiline input from its top whatever textAlignVertical says,
  // so it sizes to its lines and the row centres it: one line sits where a
  // single-line input's does, and more lines grow the row.
  inputMultiline: {
    alignSelf: 'auto',
    textAlignVertical: 'top',
    paddingVertical: theme.spacing.sm,
  },

  inputWithRightIcon: {
    paddingRight: {
      xs: 44,
      md: 48,
    },
  },

  leftIconWrapper: {
    marginLeft: {
      xs: theme.spacing.sm,
      md: theme.spacing.md,
    },
    marginRight: {
      xs: theme.spacing.sm,
      md: theme.spacing.md,
    },
    justifyContent: 'center',
    alignItems: 'center',
  },

  rightIconWrapper: {
    justifyContent: 'center',
    alignItems: 'center',
    variants: {
      rightIcon: {
        true: {
          position: 'absolute',
          right: 0,
          top: 0,
          bottom: 0,
          zIndex: theme.zIndex.raised,
          marginLeft: 0,
          // No inset of its own: an icon button's slack insets its glyph.
        },
      },
    },
  },

  // Inside the Reveal, so the space slides with the message.
  errorText: {
    paddingTop: theme.spacing.sm,
  },

  pressed: {
    opacity: theme.opacity.pressed,
  },
}));
