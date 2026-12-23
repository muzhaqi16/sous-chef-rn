import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useMoney } from '#hooks/settings/useMoney';
import { useTranslation, type TranslateFn } from '#i18n';
import { Badge } from '#components/atoms/Badge';
import { CachedImage } from '#components/atoms/CachedImage';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { Card } from '#components/atoms/Card';
import { SkeletonLine } from '#components/atoms/Skeleton/SkeletonLine';
import { SkeletonRectangle } from '#components/atoms/Skeleton/SkeletonRectangle';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { useTextScale } from '#hooks/ui/useTextEnlarged';
import {
  alertSeverityLabelKey,
  householdAlertReasonKey,
  isStrictSeverity,
  strictestFirst,
  type HouseholdAlert,
} from '#domain/dietary';
import type { RecipeIngredient } from '#entities/recipe/domain/recipe';
import { formatQuantityForDisplay, unitLabel } from '#utils/formatQuantity';
import { radii } from '#theme/foundations/radii';
import { sizes } from '#theme/foundations/sizes';
import { type } from '#theme/foundations/type';

const IMAGE_SIZE = 64;
// Wide enough for "Missing" at the default text size; it grows with the text,
// so a word never breaks across lines.
const TILE_WIDTH = 112;
const COMPACT_IMAGE_SIZE = sizes.itemCard.compact.image;

interface IngredientTileProps {
  ingredient: RecipeIngredient;
  /** On the list: added from this page, or already there. */
  isAdded?: boolean;
  /** The pantry lacks it and no list holds it. */
  isMissing?: boolean;
  /** The household's alerts on it; with any, a tap opens them instead of adding. */
  alerts: HouseholdAlert[];
  /** Budget & prices is on; off, no price is shown or read out. */
  showPrice: boolean;
  /** Left out where the recipe is only shown: the tile neither adds nor opens. */
  onPress?: () => void;
  /** A row-height pill, its photo beside the text, for a rail that only shows. */
  compact?: boolean;
  testID?: string;
}

/** "Allergy", "Avoid +1": the most serious alert, by the word the profile picked. */
function alertSummary(
  alerts: HouseholdAlert[],
  t: TranslateFn<'recipes'>,
): string | null {
  const [lead] = alerts;
  if (!lead) return null;
  const severityKey = alertSeverityLabelKey(lead);
  const label = severityKey
    ? t(severityKey)
    : t(householdAlertReasonKey(lead), { what: lead.what });
  return alerts.length > 1
    ? t('dietaryAlerts.andMore', { label, count: alerts.length - 1 })
    : label;
}

/**
 * One ingredient in the recipe page's rail: photo or nothing, amount, name and
 * price. A plain one adds itself on tap; a flagged one shows its alert and
 * opens the household sheet, so nobody adds it without seeing why.
 */
export const IngredientTile: React.FC<IngredientTileProps> = ({
  ingredient,
  isAdded = false,
  isMissing = false,
  alerts,
  showPrice,
  onPress,
  compact = false,
  testID,
}) => {
  const { t } = useTranslation('recipes');
  const money = useMoney();
  const name = ingredient.name || t('labels.unknown');
  // The server converts to the reader's own system; the stored pair is the
  // fallback when no unit of that system shares the ingredient's dimension.
  const converted = ingredient.convertedQuantity;
  const value = converted?.value ?? ingredient.quantity;
  // No amount ("salt, to taste"), or a legacy zero standing for none: show none.
  const quantity = value ? formatQuantityForDisplay(value) : null;
  const unit = unitLabel(converted ? converted.unit : ingredient.unit, {
    quantity: value ?? null,
  });
  const amount = [quantity, unit].filter(Boolean).join(' ');
  // US dollars, null until the recipe is first saved. Never derived from the name.
  const price =
    showPrice && ingredient.estimatedPrice != null
      ? money(ingredient.estimatedPrice)
      : null;
  const { imageUrl } = ingredient;
  const ordered = strictestFirst(alerts);
  const [lead] = ordered;
  const summary = alertSummary(ordered, t);
  const strict = !!lead && isStrictSeverity(lead.severity);
  const textScale = useTextScale();
  const variantStyles = styles.useVariants({
    corner: isAdded ? 'added' : 'add',
    compact,
  });

  return (
    <Card
      elevation="sm"
      padding="sm"
      style={
        compact
          ? variantStyles.tile
          : [variantStyles.tile, variantStyles.wide(textScale)]
      }
      onPress={onPress}
      disabled={isAdded ? !lead : false}
      accessibilityLabel={[
        name,
        amount,
        price,
        summary,
        isAdded
          ? t('labels.onYourList')
          : isMissing
          ? t('labels.missing')
          : null,
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={
        !onPress
          ? undefined
          : lead
          ? t('recipes.ingredientAlerts.hint')
          : isAdded
          ? undefined
          : t('labels.addToShoppingList')
      }
      testID={testID}
    >
      {!!imageUrl && (
        <CachedImage
          uri={imageUrl}
          style={variantStyles.image}
          displaySize={compact ? COMPACT_IMAGE_SIZE : IMAGE_SIZE}
          {...(testID
            ? { testID: recipesTestIDs.ingredientPhoto(testID) }
            : {})}
        />
      )}
      <View style={variantStyles.text}>
        {!!amount && (
          <Text role="caption" tone="secondary" numberOfLines={1}>
            {amount}
          </Text>
        )}
        <Text
          role="label"
          align={compact ? 'left' : 'center'}
          numberOfLines={compact ? 1 : 2}
        >
          {name}
        </Text>
        {!!price && (
          <Text role="label" tone="accent" numberOfLines={1}>
            {price}
          </Text>
        )}
        {!!summary && (
          <Badge
            variant={strict ? 'danger' : 'warning'}
            icon={strict ? 'alert-circle' : 'warning'}
          >
            {summary}
          </Badge>
        )}
        {isMissing ? (
          <Badge variant="primary">{t('labels.missing')}</Badge>
        ) : null}
      </View>
      {isAdded ? (
        <View style={variantStyles.corner}>
          <Icon name="checkmark" size="2xs" tone="onSuccess" />
        </View>
      ) : lead || !onPress ? null : (
        <View style={variantStyles.corner}>
          <Icon name="add" size="xs" tone="onPrimary" />
        </View>
      )}
    </Card>
  );
};

/** The tile's placeholder: the same card, its photo and two lines of text. */
export const IngredientTileSkeleton: React.FC = () => {
  const textScale = useTextScale();
  return (
    <Card
      elevation="sm"
      padding="sm"
      style={[styles.tile, styles.wide(textScale)]}
    >
      <SkeletonRectangle
        width={IMAGE_SIZE}
        height={IMAGE_SIZE}
        borderRadius={radii.md}
      />
      <SkeletonLine width="50%" height={type.caption.fontSize} />
      <SkeletonLine width="80%" height={type.label.fontSize} />
    </Card>
  );
};

const styles = StyleSheet.create(theme => ({
  tile: {
    alignItems: 'center',
    gap: theme.spacing.xs,
    variants: {
      compact: {
        true: {
          maxWidth: 168,
          flexDirection: 'row',
          gap: theme.spacing.sm,
        },
      },
    },
  },
  wide: (textScale: number) => ({
    width: Math.round(TILE_WIDTH * Math.max(1, textScale)),
  }),
  image: {
    width: IMAGE_SIZE,
    height: IMAGE_SIZE,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surfaceVariant,
    variants: {
      compact: {
        true: {
          width: COMPACT_IMAGE_SIZE,
          height: COMPACT_IMAGE_SIZE,
        },
      },
    },
  },
  text: {
    alignItems: 'center',
    gap: theme.spacing.xs,
    variants: {
      compact: {
        true: {
          flexShrink: 1,
          alignItems: 'flex-start',
          gap: 0,
        },
      },
    },
  },
  corner: {
    position: 'absolute',
    top: theme.spacing.xs,
    right: theme.spacing.xs,
    width: 24,
    height: 24,
    borderRadius: theme.radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    variants: {
      corner: {
        add: { backgroundColor: theme.colors.primary },
        added: { backgroundColor: theme.colors.success },
      },
    },
  },
}));
