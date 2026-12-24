import React from 'react';
import { View } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { SectionHeader } from '#components/atoms/SectionHeader';
import type { RecipeStatus } from '#entities/recipe/domain/recipe';
import type { RecipeNutritionFacts } from '#domain/nutrition';
import { useUsesWithoutAccount } from '#store/useAppStore';

type MacroField = Exclude<keyof RecipeNutritionFacts, 'calories'>;

// The macros under the calories, in order, with the unit each is stated in.
const MACROS: {
  field: MacroField;
  labelKey: TranslationKey<'recipes'>;
  unit: string;
}[] = [
  { field: 'protein', labelKey: 'labels.protein', unit: 'g' },
  { field: 'totalCarbs', labelKey: 'recipes.macroCarbohydrates', unit: 'g' },
  { field: 'totalFat', labelKey: 'recipes.macroFat', unit: 'g' },
  { field: 'dietaryFiber', labelKey: 'recipes.macroFiber', unit: 'g' },
  { field: 'totalSugars', labelKey: 'recipes.macroSugar', unit: 'g' },
  { field: 'sodium', labelKey: 'recipes.macroSodium', unit: 'mg' },
];

interface NutrientRow {
  labelKey: TranslationKey<'recipes'>;
  value: string;
}

function macroRows(
  nutrition: RecipeNutritionFacts | null | undefined,
): NutrientRow[] {
  if (!nutrition) return [];
  return MACROS.flatMap(({ field, labelKey, unit }) => {
    const amount = nutrition[field];
    return amount === null
      ? []
      : [{ labelKey, value: `${Math.round(amount)} ${unit}` }];
  });
}

// One item to a screen reader, label first, though the value shows above it.
function NutrientCell({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation('recipes');
  return (
    <View
      accessible
      accessibilityLabel={t('a11y.counterValue', { label, value })}
      style={styles.nutrientCell}
    >
      <Text role="label">{value}</Text>
      <Text role="caption" tone="secondary">
        {label}
      </Text>
    </View>
  );
}

interface RecipeEnrichmentProps {
  caloriesPerServing?: number;
  nutrition?: RecipeNutritionFacts | null;
  tips?: string;
  videoUrl?: string;
  forkedFromName?: string;
  tags?: readonly string[];
  status?: RecipeStatus;
  reviewNote?: string;
  hasPendingRevision?: boolean;
  revisionRejectionNote?: string;
}

export const RecipeEnrichment: React.FC<RecipeEnrichmentProps> = ({
  caloriesPerServing,
  nutrition,
  tips,
  videoUrl,
  forkedFromName,
  tags,
  status,
  reviewNote,
  hasPendingRevision,
  revisionRejectionNote,
}) => {
  const { t } = useTranslation('recipes');
  const withoutAccount = useUsesWithoutAccount();
  const calories = caloriesPerServing ?? nutrition?.calories ?? null;
  const nutrients = macroRows(nutrition);
  const hasNutrition = calories !== null || nutrients.length > 0;
  const hasTags = !!tags && tags.length > 0;

  return (
    <>
      {/* Nutrition */}
      {!!hasNutrition && (
        <View>
          <SectionHeader variant="title" style={styles.sectionTitle}>
            {t('recipes.nutritionTitle')}
          </SectionHeader>
          <View style={styles.nutrientGrid}>
            {calories !== null && (
              <NutrientCell
                label={t('recipes.caloriesPerServingLabel')}
                value={String(Math.round(calories))}
              />
            )}
            {nutrients.map(row => (
              <NutrientCell
                key={row.labelKey}
                label={t(row.labelKey)}
                value={row.value}
              />
            ))}
          </View>
        </View>
      )}

      {/* Tips */}
      {!!tips && (
        <View>
          <SectionHeader variant="title" style={styles.sectionTitle}>
            {t('labels.tips')}
          </SectionHeader>
          <Text role="caption" tone="secondary">
            {tips}
          </Text>
        </View>
      )}

      {/* Tags */}
      {!!hasTags && (
        <View style={styles.tagRow}>
          {tags.map(tag => (
            <View key={tag} style={styles.tagChip}>
              <Text role="caption" tone="secondary">
                {tag}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Provenance */}
      {(!!forkedFromName || !!videoUrl) && (
        <View style={styles.metaColumn}>
          {!!forkedFromName && (
            <View style={styles.metaLine}>
              <Icon
                name="git-branch-outline"
                size="2xsPlus"
                tone="textSecondary"
              />
              <Text role="caption" tone="secondary" style={styles.metaText}>
                {t('recipes.forkedFrom', { name: forkedFromName })}
              </Text>
            </View>
          )}
          {!!videoUrl && (
            <View style={styles.metaLine}>
              <Icon
                name="videocam-outline"
                size="2xsPlus"
                tone="textSecondary"
              />
              <Text role="caption" tone="secondary" style={styles.metaText}>
                {t('recipes.hasVideo')}
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Only the author sees a recipe that is not published; with no account
          none ever is. */}
      {status === 'DRAFT' && !withoutAccount && (
        <View style={styles.status}>
          <View style={styles.metaLine}>
            <Icon name="eye-off-outline" size="2xsPlus" tone="textSecondary" />
            <Text role="caption" tone="secondary" style={styles.metaText}>
              {t('recipes.draftBadge')}
            </Text>
          </View>
          {/* A rejection returns the recipe as a draft, always with a note. */}
          {!!reviewNote && (
            <Text role="caption" tone="secondary">
              {t('recipes.reviewNote', { note: reviewNote })}
            </Text>
          )}
        </View>
      )}
      {status === 'PENDING_REVIEW' && (
        <View style={styles.status}>
          <View style={styles.metaLine}>
            <Icon
              name="hourglass-outline"
              size="2xsPlus"
              tone="textSecondary"
            />
            <Text role="caption" tone="secondary" style={styles.metaText}>
              {t('recipes.inReviewBadge')}
            </Text>
          </View>
        </View>
      )}
      {/* An edit to a published recipe waits for review while the recipe stays live. */}
      {status === 'PUBLISHED' &&
        (!!hasPendingRevision || !!revisionRejectionNote) && (
          <View style={styles.status}>
            {!!hasPendingRevision && (
              <View style={styles.metaLine}>
                <Icon
                  name="hourglass-outline"
                  size="2xsPlus"
                  tone="textSecondary"
                />
                <Text role="caption" tone="secondary" style={styles.metaText}>
                  {t('recipes.pendingChangesBadge')}
                </Text>
              </View>
            )}
            {!!revisionRejectionNote && (
              <Text role="caption" tone="secondary">
                {t('recipes.revisionRejectedNote', {
                  note: revisionRejectionNote,
                })}
              </Text>
            )}
          </View>
        )}
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  sectionTitle: {
    marginBottom: theme.spacing.sm,
  },
  nutrientGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  nutrientCell: {
    minWidth: 64,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  tagChip: {
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.surface,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
  },
  metaColumn: {
    gap: theme.spacing.xs,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  metaText: {
    flex: 1,
  },
  status: {
    gap: theme.spacing.xs,
  },
}));
