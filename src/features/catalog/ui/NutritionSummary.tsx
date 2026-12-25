import React from 'react';
import { useTranslation } from '#i18n';
import type { ViewStyle } from 'react-native';
import { View, ScrollView } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import type { NutritionHighlight } from '#types/nutrition';
import {
  type NutritionSummaryFacts,
  generateHighlights,
  formatCalories,
  hasNutritionData,
} from '#domain/nutrition';
import {
  formatNutritionValue,
  extractMacroSummary,
} from '#utils/formatters/nutrition';
import { Text, type TextTone } from '#components/atoms/Text';
import { Card } from '#components/atoms/Card';
import { useFiguresTwoByTwo, useTextScale } from '#hooks/ui/useTextEnlarged';

interface NutritionSummaryProps {
  nutritionFacts: NutritionSummaryFacts | null;
  /** Show highlight badges (default: true) */
  showHighlights?: boolean;
  /** Compact mode for inline display */
  compact?: boolean;
  /** Navigation handler - shows chevron if provided */
  onPress?: () => void;
  /** Container style */
  style?: ViewStyle;
}

const RING_SIZE = 56;

type MacroTone = 'calories' | 'protein' | 'carbs' | 'fat';

const MACRO_TEXT_TONE: Record<MacroTone, TextTone> = {
  calories: 'accent',
  protein: 'success',
  carbs: 'warning',
  fat: 'danger',
};

interface MacroCircleProps {
  label: string;
  value: string;
  unit?: string;
  tone: MacroTone;
}

const MacroCircle: React.FC<MacroCircleProps> = ({
  label,
  value,
  unit,
  tone,
}) => {
  const textScale = useTextScale();
  const twoByTwo = useFiguresTwoByTwo();
  const circleStylesWithVariants = circleStyles.useVariants({
    tone,
    twoByTwo,
  });
  return (
    <View style={circleStylesWithVariants.container}>
      <View
        style={circleStylesWithVariants.circle(
          RING_SIZE * Math.max(1, textScale),
        )}
      >
        <Text role="bodyStrong" tone={MACRO_TEXT_TONE[tone]}>
          {value}
        </Text>
        {unit ? (
          <Text
            role="label"
            tone={MACRO_TEXT_TONE[tone]}
            style={circleStylesWithVariants.unit}
          >
            {unit}
          </Text>
        ) : null}
      </View>
      <Text
        role="caption"
        tone="secondary"
        align="center"
        style={circleStylesWithVariants.label}
      >
        {label}
      </Text>
    </View>
  );
};

type HighlightVariant = 'positive' | 'caution' | 'neutral';

const HIGHLIGHT_TEXT_TONE: Record<HighlightVariant, TextTone> = {
  positive: 'success',
  caution: 'warning',
  neutral: 'secondary',
};

const toVariant = (type: NutritionHighlight['type']): HighlightVariant =>
  type === 'positive' ? 'positive' : type === 'caution' ? 'caution' : 'neutral';

interface HighlightBadgeProps {
  highlight: NutritionHighlight;
}

const HighlightBadge: React.FC<HighlightBadgeProps> = ({ highlight }) => {
  const { t } = useTranslation('catalog');
  const variant = toVariant(highlight.type);
  const badgeStylesWithVariants = badgeStyles.useVariants({ variant });

  return (
    <View style={badgeStylesWithVariants.badge}>
      <Text role="label" tone={HIGHLIGHT_TEXT_TONE[variant]}>
        {t(highlight.labelKey)}
      </Text>
    </View>
  );
};

export const NutritionSummary: React.FC<NutritionSummaryProps> = ({
  nutritionFacts,
  showHighlights = true,
  compact = false,
  onPress,
  style,
}) => {
  const variantStyles = styles.useVariants({ compact });
  const { t } = useTranslation('catalog');

  const macros = extractMacroSummary(nutritionFacts);

  const highlights = showHighlights ? generateHighlights(nutritionFacts) : [];

  if (!hasNutritionData(nutritionFacts)) {
    return null;
  }

  const content = (
    <Card padding="none" style={[variantStyles.container, style]}>
      {/* The amount the figures are for */}
      {!!macros.servingSize && (
        <Text
          role="caption"
          tone="secondary"
          align="center"
          style={variantStyles.servingSize}
        >
          {t('nutrition.perAmount', { amount: macros.servingSize })}
        </Text>
      )}

      {/* Macro circles row */}
      <View style={variantStyles.macrosRow}>
        <MacroCircle
          label={t('labels.calories')}
          value={formatCalories(macros.calories)}
          tone="calories"
        />
        <MacroCircle
          label={t('labels.protein')}
          value={formatNutritionValue(macros.protein)}
          unit="g"
          tone="protein"
        />
        <MacroCircle
          label={t('labels.carbs')}
          value={formatNutritionValue(macros.carbs)}
          unit="g"
          tone="carbs"
        />
        <MacroCircle
          label={t('nutritionSummary.macroFat')}
          value={formatNutritionValue(macros.fat)}
          unit="g"
          tone="fat"
        />
      </View>

      {/* Highlight badges */}
      {!!showHighlights && highlights.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={variantStyles.highlightsScroll}
          contentContainerStyle={variantStyles.highlightsContent}
        >
          {highlights.map((highlight, index) => (
            <HighlightBadge key={index} highlight={highlight} />
          ))}
        </ScrollView>
      )}

      {/* Navigation chevron */}
      {!!onPress && (
        <View style={variantStyles.actionRow}>
          <Text role="label" tone="accent">
            {t('labels.viewDetails')}
          </Text>
          <Icon name="chevron-forward" size="sm" />
        </View>
      )}
    </Card>
  );

  if (onPress) {
    return (
      <AppPressable
        onPress={onPress}
        needsOffscreenAlphaCompositing
        style={variantStyles.pressableWrapper}
      >
        {content}
      </AppPressable>
    );
  }

  return content;
};

const styles = StyleSheet.create(theme => ({
  container: {
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
    variants: {
      compact: {
        true: { padding: theme.spacing.sm },
      },
    },
  },
  servingSize: {
    marginBottom: theme.spacing.sm,
  },
  macrosRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    alignItems: 'center',
    rowGap: theme.spacing.md,
  },
  highlightsScroll: {
    marginTop: theme.spacing.md,
  },
  highlightsContent: {
    flexDirection: 'row',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.xs,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: theme.spacing.md,
    marginTop: theme.spacing.sm,
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.border,
  },
  pressableWrapper: {
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
}));

const circleStyles = StyleSheet.create(theme => ({
  container: {
    alignItems: 'center',
    minWidth: 60,
    variants: {
      twoByTwo: {
        true: { width: '50%' },
      },
    },
  },
  // The ring grows with the text it holds.
  circle: (size: number) => ({
    width: size,
    height: size,
    borderRadius: size / 2,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.thick,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.background,
    variants: {
      tone: {
        calories: { borderColor: theme.colors.primary },
        protein: { borderColor: theme.colors.success },
        carbs: { borderColor: theme.colors.warning },
        fat: { borderColor: theme.colors.error },
      },
    },
  }),
  unit: {
    marginTop: -theme.spacing['2xs'],
  },
  label: {
    marginTop: theme.spacing.xs,
  },
}));

const badgeStyles = StyleSheet.create(theme => ({
  badge: {
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radii.full,
    variants: {
      variant: {
        positive: { backgroundColor: theme.colors.successLight },
        caution: { backgroundColor: theme.colors.warningLight },
        neutral: { backgroundColor: theme.colors.surfaceVariant },
      },
    },
  },
}));
