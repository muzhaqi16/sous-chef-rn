import React from 'react';
import { View } from 'react-native';
import type { StyleProp, ViewInstance, ViewStyle } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';
import { Button } from '#components/molecules/Button';
import type { IconName, IconSizeName } from '#components/atoms/Icon';
import { Icon } from '#components/atoms/Icon';
import { PageCentre } from '#components/atoms/PageCentre';
import { Text } from '#components/atoms/Text';
import { motion } from '#theme/motion';

export interface EmptyStateProps {
  /** Icon to display (can be IconName, emoji string, or React node) */
  icon?: IconName | string | React.ReactNode;

  /** Title text */
  title: string;

  /** Description/subtitle text */
  description?: string;

  /** Optional hint text (smaller, tertiary) */
  hint?: string;

  /** Primary action button */
  action?: {
    label: string;
    onPress: () => void;
    variant?: 'primary' | 'secondary' | 'outline';
    /** Optional leading icon on the action button (e.g. "add" for a CTA) */
    icon?: IconName;
    /** Shown but not tappable; the `hint` says why. */
    disabled?: boolean;
    /** Why it can't run: it dims, and a tap says it. */
    disabledReason?: string;
    /** Measures the button for a spotlight: `useMeasuredRect`'s ref and `measure`. */
    measure?: { ref: React.Ref<ViewInstance>; onLayout: () => void };
    testID?: string;
  };

  /** Secondary action button */
  secondaryAction?: {
    label: string;
    onPress: () => void;
    /** Optional leading icon, mirroring `action`. */
    icon?: IconName;
    /** As `action`'s. */
    disabledReason?: string;
    testID?: string;
  };

  /** A third way on, drawn as text. */
  tertiaryAction?: EmptyStateProps['secondaryAction'];

  /** Icon size */
  iconSize?: IconSizeName;

  /** Icon color override */
  iconColor?: string;

  /** Icon library (default: uses Icon component default) */
  iconLibrary?: string;

  /**
   * `full` fills the screen a list would have occupied; `compact` sits inside
   * a card or a section, with the badge and the vertical rhythm scaled down.
   */
  size?: 'full' | 'compact';

  /** Additional container styles */
  style?: StyleProp<ViewStyle>;

  /** Test ID for E2E testing */
  testID?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  hint,
  action,
  secondaryAction,
  tertiaryAction,
  iconSize,
  iconColor,
  iconLibrary,
  size = 'full',
  style,
  testID,
}) => {
  const glyphSize: IconSizeName =
    iconSize ?? (size === 'compact' ? 'lg' : '2xl');
  const variantStyles = styles.useVariants({ size });
  // An entering animation is safe here: an empty state mounts once, never in a
  // recycled cell that would re-fire it on scroll.
  const containerEntering = FadeIn.duration(motion.timing.MODERATE);
  const badgeEntering = ZoomIn.duration(motion.timing.SLOW);

  const renderIcon = () => {
    if (!icon) return null;

    // Custom React node (e.g. a full illustration) renders as-is — it owns its
    // own visual treatment and shouldn't get the badge.
    if (React.isValidElement(icon)) {
      return icon;
    }

    // Check if icon is an emoji (single character or emoji sequence)
    const isEmoji =
      typeof icon === 'string' && icon.length <= 4 && !/^[a-z-]+$/.test(icon);

    // Name/emoji icons sit inside a soft tinted circular badge so the empty
    // state reads as a designed element rather than a lone floating glyph.
    return (
      <Animated.View entering={badgeEntering} style={variantStyles.iconBadge}>
        {isEmoji ? (
          <Text
            style={[variantStyles.emoji, variantStyles.emojiSize(glyphSize)]}
          >
            {icon}
          </Text>
        ) : (
          <Icon
            name={icon as IconName}
            size={glyphSize}
            color={iconColor}
            tone="textSecondary"
            library={iconLibrary}
          />
        )}
      </Animated.View>
    );
  };

  const state = (
    <Animated.View
      entering={containerEntering}
      testID={testID}
      accessibilityRole="summary"
      style={[variantStyles.container, size === 'compact' && style]}
    >
      {renderIcon()}
      <Text
        role={size === 'compact' ? 'bodyStrong' : 'subheading'}
        align="center"
        tone="primary"
        style={variantStyles.title}
      >
        {title}
      </Text>
      {!!description && (
        <Text align="center" tone="secondary" style={variantStyles.description}>
          {description}
        </Text>
      )}
      {!!hint && (
        <Text
          role="caption"
          align="center"
          tone="tertiary"
          style={variantStyles.hint}
        >
          {hint}
        </Text>
      )}
      {!!action && (
        <View
          ref={action.measure?.ref}
          collapsable={false}
          onLayout={action.measure?.onLayout}
          style={variantStyles.actionButton}
        >
          <Button
            onPress={action.onPress}
            variant={action.variant ?? 'primary'}
            size="medium"
            icon={action.icon}
            disabled={action.disabled}
            disabledReason={action.disabledReason}
            testID={action.testID}
          >
            {action.label}
          </Button>
        </View>
      )}
      {!!secondaryAction && (
        <Button
          onPress={secondaryAction.onPress}
          variant="outline"
          size="medium"
          icon={secondaryAction.icon}
          disabledReason={secondaryAction.disabledReason}
          testID={secondaryAction.testID}
        >
          {secondaryAction.label}
        </Button>
      )}
      {!!tertiaryAction && (
        <Button
          onPress={tertiaryAction.onPress}
          variant="ghost"
          size="medium"
          icon={tertiaryAction.icon}
          disabledReason={tertiaryAction.disabledReason}
          testID={tertiaryAction.testID}
        >
          {tertiaryAction.label}
        </Button>
      )}
    </Animated.View>
  );

  return size === 'compact' ? (
    state
  ) : (
    <PageCentre style={style}>{state}</PageCentre>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    alignItems: 'center',
    variants: {
      size: {
        full: { paddingHorizontal: theme.spacing['2xl'] },
        compact: {
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.lg,
        },
      },
    },
  },

  // Soft circular badge behind name/emoji icons — a subtle neutral tint so it
  // reads as a deliberate graphic without competing with the title or actions.
  iconBadge: {
    variants: {
      size: {
        full: { padding: theme.spacing.md },
        compact: { padding: theme.spacing.sm },
      },
    },
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.surfaceVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },

  emoji: {
    textAlign: 'center',
  },
  emojiSize: (size: IconSizeName) => ({
    fontSize: theme.sizes.icon[size],
  }),

  title: {
    variants: {
      size: {
        full: { marginTop: theme.spacing.md, marginBottom: theme.spacing.sm },
        compact: {
          marginTop: theme.spacing.sm,
          marginBottom: theme.spacing.xs,
        },
      },
    },
  },

  description: {
    marginBottom: theme.spacing.lg,
  },

  hint: {
    marginBottom: theme.spacing.xl,
    fontStyle: 'italic',
  },

  actionButton: {
    marginBottom: theme.spacing.sm,
  },
}));
