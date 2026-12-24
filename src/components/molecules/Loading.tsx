import React from 'react';
import type {
  ActivityIndicatorProps,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { View, ActivityIndicator } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { SousChefLoader } from '#components/atoms/SousChefLoader';
import { Text } from '#components/atoms/Text';
import { ThemedActivityIndicator } from '#components/atoms/themedComponents';
import { useTranslation } from '#i18n';

export interface LoadingProps {
  /** Primary loading message. The brand spinner draws it in its own banner. */
  message?: string;

  /** Secondary line under the spinner (a barcode, an id). */
  submessage?: string;

  /**
   * `fill` centres in the room its parent has; `inline` takes only its own
   * height, for a card or overlay that sizes to its content.
   */
  layout?: 'fill' | 'inline';

  /** Size of the activity indicator. Ignored by the brand spinner. */
  size?: 'small' | 'large';

  /** Which spinner draws: the themed indicator, or the brand illustration. */
  spinner?: 'indicator' | 'brand';

  /** Custom color for the indicator. */
  color?: string;

  /** Additional container styles. */
  style?: StyleProp<ViewStyle>;

  testID?: string;
}

export const Loading: React.FC<LoadingProps> = ({
  message,
  submessage,
  layout = 'fill',
  size = 'large',
  spinner: spinnerKind = 'indicator',
  color,
  style,
  testID,
}) => {
  const { t } = useTranslation('common');
  const variantStyles = styles.useVariants({
    layout,
    captioned: Boolean(message) || Boolean(submessage),
  });
  const brand = spinnerKind === 'brand';
  // Without a message the spinner is what a screen reader finds; with one, the
  // message is read and the spinner stays decorative.
  const spinnerAccessibility: Pick<
    ActivityIndicatorProps,
    'accessible' | 'accessibilityRole' | 'accessibilityLabel'
  > = message
    ? {}
    : {
        accessible: true,
        accessibilityRole: 'progressbar',
        accessibilityLabel: t('labels.loading'),
      };

  return (
    <View
      style={[variantStyles.container, style]}
      testID={testID}
      // Android reads what appears here; iOS reads it when focus reaches it.
      accessibilityLiveRegion="polite"
    >
      {brand ? (
        <SousChefLoader size="small" showBrand={false} message={message} />
      ) : color != null ? (
        <ActivityIndicator
          size={size}
          color={color}
          style={variantStyles.spinner}
          {...spinnerAccessibility}
        />
      ) : (
        <ThemedActivityIndicator
          size={size}
          style={variantStyles.spinner}
          {...spinnerAccessibility}
        />
      )}
      {/* The brand spinner already draws the message in its banner. */}
      {!brand && !!message && (
        <Text
          role="bodyStrong"
          align="center"
          tone="primary"
          style={variantStyles.message}
        >
          {message}
        </Text>
      )}
      {!!submessage && (
        <Text
          role="caption"
          align="center"
          tone="secondary"
          style={variantStyles.submessage}
        >
          {submessage}
        </Text>
      )}
    </View>
  );
};

/** The brand loader, for a spot that already has its own chrome. */
export const LoadingBranded: React.FC<
  Pick<LoadingProps, 'message' | 'submessage' | 'style' | 'testID'>
> = props => <Loading spinner="brand" {...props} />;

const styles = StyleSheet.create(theme => ({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
    variants: {
      layout: {
        fill: { flex: 1, padding: theme.spacing.lg },
        inline: {},
      },
    },
  },

  spinner: {
    variants: {
      captioned: {
        true: { marginBottom: theme.spacing.md },
      },
    },
  },

  message: {
    marginBottom: theme.spacing.xs,
  },

  submessage: {
    fontFamily: 'monospace',
  },
}));
