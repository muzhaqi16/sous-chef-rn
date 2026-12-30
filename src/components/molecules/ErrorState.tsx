import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Button } from '#components/molecules/Button';
import type { IconName, IconTone, IconSizeName } from '#components/atoms/Icon';
import { Icon } from '#components/atoms/Icon';
import { PageCentre } from '#components/atoms/PageCentre';
import { Text, type TextTone } from '#components/atoms/Text';

export interface ErrorStateProps {
  /** Icon to display (can be IconName or emoji string) */
  icon?: IconName | string;

  /** Error title */
  title: string;

  /** Error message/description */
  message: string;

  /** Optional additional details */
  details?: string;

  /** Retry action */
  onRetry?: () => void;

  /** Retry button label */
  retryLabel?: string;

  /** Secondary action (e.g., "Go Back", "Contact Support") */
  secondaryAction?: {
    label: string;
    onPress: () => void;
  };

  /** Icon size */
  iconSize?: IconSizeName;

  /** Error severity (affects colors) */
  severity?: 'error' | 'warning' | 'info';

  /** Container alignment */
  alignment?: 'flex-start' | 'center';

  /** Additional container styles */
  style?: StyleProp<ViewStyle>;

  /** Test ID for E2E testing */
  testID?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  icon = '⚠️',
  title,
  message,
  details,
  onRetry,
  retryLabel,
  secondaryAction,
  iconSize = 'xl',
  severity = 'error',
  alignment = 'flex-start',
  style,
  testID,
}) => {
  const { t } = useTranslation('common');
  // The heading of an error state is not error copy, so it takes `danger`.
  const titleTone: TextTone =
    severity === 'error'
      ? 'danger'
      : severity === 'warning'
      ? 'warning'
      : 'info';

  const severityTone: IconTone =
    severity === 'error'
      ? 'error'
      : severity === 'warning'
      ? 'warning'
      : 'info';

  const renderIcon = () => {
    // Check if icon is an emoji (single character or emoji sequence)
    const isEmoji =
      typeof icon === 'string' && icon.length <= 4 && !/^[a-z-]+$/.test(icon);

    if (isEmoji) {
      return (
        <Text style={[styles.emoji, styles.emojiSize(iconSize)]}>{icon}</Text>
      );
    }

    return <Icon name={icon} size={iconSize} tone={severityTone} />;
  };

  const centred = alignment === 'center';
  const state = (
    <View
      style={[styles.container, !centred && styles.fill, !centred && style]}
      testID={testID}
    >
      {renderIcon()}
      <Text
        role="subheading"
        accessibilityRole="header"
        align="center"
        tone={titleTone}
        style={styles.title}
      >
        {title}
      </Text>
      <Text
        role="body"
        align="center"
        tone="secondary"
        lineHeight="normal"
        style={styles.message}
      >
        {message}
      </Text>
      {!!details && (
        <Text
          role="caption"
          align="center"
          tone="tertiary"
          style={styles.details}
        >
          {details}
        </Text>
      )}
      {!!onRetry && (
        <Button
          onPress={onRetry}
          variant="primary"
          size="medium"
          style={styles.actionButton}
        >
          {retryLabel ?? t('labels.tryAgain')}
        </Button>
      )}
      {!!secondaryAction && (
        <Button
          onPress={secondaryAction.onPress}
          variant="outline"
          size="medium"
        >
          {secondaryAction.label}
        </Button>
      )}
    </View>
  );

  return centred ? <PageCentre style={style}>{state}</PageCentre> : state;
};

const styles = StyleSheet.create(theme => ({
  fill: {
    flex: 1,
  },
  container: {
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.xl,
    gap: theme.spacing.sm,
  },

  emoji: {
    marginBottom: theme.spacing.xs,
  },
  emojiSize: (size: IconSizeName) => ({
    fontSize: theme.sizes.icon[size],
  }),

  title: {
    marginBottom: theme.spacing.xs,
  },

  message: {
    marginBottom: theme.spacing.md,
  },

  details: {
    marginBottom: theme.spacing.lg,
    fontFamily: 'monospace',
  },

  actionButton: {
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
}));
