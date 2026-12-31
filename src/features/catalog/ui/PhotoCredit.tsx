import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Link } from '#components/atoms/Link';
import { Text } from '#components/atoms/Text';
import type { PhotoCreditValue } from '#domain/attribution';
import { catalogTestIDs } from '#features/catalog/testIDs';

interface PhotoCreditProps {
  credit: PhotoCreditValue;
  /** Laid over the photo: light text on a scrim pill. */
  overPhoto?: boolean;
}

/**
 * The attribution a licensed photo needs wherever it is shown full-size, such
 * as an Open Food Facts photo's CC BY-SA: the credit links to the photo's page
 * and the licence to its text.
 */
export const PhotoCredit: React.FC<PhotoCreditProps> = ({
  credit,
  overPhoto = false,
}) => {
  const { t } = useTranslation('catalog');
  const variantStyles = styles.useVariants({ overPhoto });

  return (
    <View style={variantStyles.row}>
      <Link
        variant="caption"
        href={credit.sourceUrl}
        style={variantStyles.onPhoto}
        testID={catalogTestIDs.photoCreditSource}
      >
        {t('itemPhotos.credit', { source: credit.text })}
      </Link>
      <Text role="caption" tone="secondary" style={variantStyles.onPhoto}>
        ·
      </Text>
      <Link
        variant="caption"
        href={credit.licenseUrl}
        style={variantStyles.onPhoto}
        testID={catalogTestIDs.photoCreditLicense}
      >
        {credit.license}
      </Link>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing.xs,
    variants: {
      overPhoto: {
        true: {
          paddingHorizontal: theme.spacing.sm,
          paddingVertical: theme.spacing['2xs'],
          // Round ends on one line, and clear of the text on two.
          borderRadius: theme.radii.lg,
          borderCurve: 'continuous',
          backgroundColor: theme.colors.overlays.medium,
        },
      },
    },
  },
  onPhoto: {
    variants: {
      overPhoto: {
        true: {
          color: theme.colors.onScrim,
        },
      },
    },
  },
}));
