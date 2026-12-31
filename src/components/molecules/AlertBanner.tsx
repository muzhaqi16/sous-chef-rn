import React from 'react';
import { View } from 'react-native';
import { Pressable } from '#components/atoms/themedComponents';
import { StyleSheet } from 'react-native-unistyles';
import { Icon, type IconLibrary, type IconTone } from '#components/atoms/Icon';
import { IconButton } from '#components/atoms/IconButton';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { useTranslation } from '#i18n';

export type AlertBannerVariant = 'error' | 'warning' | 'info' | 'success';

const ICON_TONE: Record<AlertBannerVariant, IconTone> = {
  error: 'alertBannerError',
  warning: 'alertBannerWarning',
  info: 'alertBannerInfo',
  success: 'alertBannerSuccess',
};

export interface AlertBannerProps {
  /** Main title. */
  title: string;
  subtitle?: string;
  /** Emoji string, or an icon name when `iconLibrary` is set. */
  icon?: string;
  iconLibrary?: IconLibrary;
  variant?: AlertBannerVariant;
  onPress?: () => void;
  /** Navigation chevron; defaults to true when `onPress` is given. */
  showChevron?: boolean;
  /** Adds a close control beside the banner's own press. */
  onDismiss?: () => void;
  /** What the person can do about it, on a banner with no press of its own. */
  action?: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    testID?: string;
  };
  testID?: string;
}

/** Generic alert banner for status messages. */
export const AlertBanner: React.FC<AlertBannerProps> = ({
  title,
  subtitle,
  icon = '⚠️',
  iconLibrary,
  variant = 'error',
  onPress,
  showChevron,
  onDismiss,
  action,
  testID,
}) => {
  const { t } = useTranslation('common');
  const variantStyles = styles.useVariants({ variant });

  const shouldShowChevron = showChevron ?? !!onPress;

  const body = (
    <>
      <View style={variantStyles.iconContainer}>
        {iconLibrary ? (
          <Icon
            name={icon}
            size="sm"
            tone={ICON_TONE[variant]}
            library={iconLibrary}
          />
        ) : (
          <Text>{icon}</Text>
        )}
      </View>

      <View style={variantStyles.content}>
        <Text role="label" style={variantStyles.title}>
          {title}
        </Text>
        {!!subtitle && (
          <Text role="caption" style={variantStyles.subtitle}>
            {subtitle}
          </Text>
        )}
      </View>

      {action ? (
        <View style={variantStyles.action}>
          <TextLink {...action} />
        </View>
      ) : null}

      {!!shouldShowChevron && (
        <Icon name="chevron-forward" size="md" tone={ICON_TONE[variant]} />
      )}
    </>
  );

  // Beside the press, never inside it: a control nested in a pressable is lost
  // to a tap and to a screen reader alike.
  if (onDismiss) {
    return (
      <View
        style={[variantStyles.container, variantStyles.dismissible]}
        testID={testID}
      >
        {onPress ? (
          <Pressable
            style={variantStyles.surface}
            onPress={onPress}
            accessibilityRole="button"
          >
            {body}
          </Pressable>
        ) : (
          <View style={variantStyles.surface}>{body}</View>
        )}
        <IconButton
          name="close"
          size="sm"
          tone="textSecondary"
          pulled="end"
          onPress={onDismiss}
          accessibilityLabel={t('labels.close')}
        />
      </View>
    );
  }

  const content = (
    <View style={variantStyles.container} testID={testID}>
      {body}
    </View>
  );

  if (onPress) {
    return <Pressable onPress={onPress}>{content}</Pressable>;
  }

  return content;
};

const styles = StyleSheet.create(theme => ({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.base,
    paddingRight: theme.spacing.md,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.hairline,
    variants: {
      variant: {
        error: {
          backgroundColor: theme.colors.alertBanner.error.bg,
          borderColor: theme.colors.alertBanner.error.border,
        },
        warning: {
          backgroundColor: theme.colors.alertBanner.warning.bg,
          borderColor: theme.colors.alertBanner.warning.border,
        },
        info: {
          backgroundColor: theme.colors.alertBanner.info.bg,
          borderColor: theme.colors.alertBanner.info.border,
        },
        success: {
          backgroundColor: theme.colors.alertBanner.success.bg,
          borderColor: theme.colors.alertBanner.success.border,
        },
      },
    },
  },
  // The banner's insets move onto its press, which reaches the edges.
  dismissible: {
    padding: 0,
    paddingRight: theme.spacing.md,
  },
  surface: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.base,
    paddingRight: 0,
  },
  iconContainer: {
    width: theme.sizes.icon.lg,
    height: theme.sizes.icon.lg,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.smPlus,
    variants: {
      variant: {
        error: { backgroundColor: theme.colors.alertBanner.error.iconBg },
        warning: { backgroundColor: theme.colors.alertBanner.warning.iconBg },
        info: { backgroundColor: theme.colors.alertBanner.info.iconBg },
        success: { backgroundColor: theme.colors.alertBanner.success.iconBg },
      },
    },
  },
  content: {
    flex: 1,
  },
  action: {
    marginLeft: theme.spacing.md,
  },
  title: {
    variants: {
      variant: {
        error: { color: theme.colors.alertBanner.error.text },
        warning: { color: theme.colors.alertBanner.warning.text },
        info: { color: theme.colors.alertBanner.info.text },
        success: { color: theme.colors.alertBanner.success.text },
      },
    },
  },
  subtitle: {
    marginTop: theme.spacing['3xs'],
    opacity: 0.8,
    variants: {
      variant: {
        error: { color: theme.colors.alertBanner.error.text },
        warning: { color: theme.colors.alertBanner.warning.text },
        info: { color: theme.colors.alertBanner.info.text },
        success: { color: theme.colors.alertBanner.success.text },
      },
    },
  },
}));
