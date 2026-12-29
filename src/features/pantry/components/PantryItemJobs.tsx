import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Icon, type IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { ActionTarget } from '#components/molecules/ActionTarget';
import { hasNamedUnit } from '#entities/pantryItem/domain/pantryItem';
import type { PantryItemDetail } from '#entities/pantryItem/domain/pantryItemDetail';
import type { PantryJobs } from '#features/pantry/hooks/usePantryJobs';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useFiguresTwoByTwo } from '#hooks/ui/useTextEnlarged';
import { openFixCount } from '#store/accessors';

interface Job {
  icon: IconName;
  label: string;
  onPress: () => void;
  /** Takes stock out, so there has to be some. */
  takes?: boolean;
  testID: string;
}

interface PantryItemJobsProps {
  item: Pick<PantryItemDetail, 'id' | 'unitId' | 'heldQuantity'>;
  canEdit: boolean;
  jobs: Pick<
    PantryJobs,
    'handleRestockItem' | 'handleConsumeItem' | 'handleWasteItem'
  >;
}

/** What can be done to an item's stock, in words: one that can't be says why. */
export const PantryItemJobs: React.FC<PantryItemJobsProps> = ({
  item,
  canEdit,
  jobs,
}) => {
  const { t } = useTranslation('pantry');
  const variants = styles.useVariants({ twoByTwo: useFiguresTwoByTwo() });

  const refusal = !canEdit
    ? t('pantrySettings.readOnlyNote')
    : hasNamedUnit(item)
    ? undefined
    : t('jobs.notSavedYet');
  const nothingToTake = item.heldQuantity > 0 ? undefined : t('jobs.noneLeft');

  const all: Job[] = [
    {
      icon: 'add-circle-outline',
      label: t('jobs.boughtMore'),
      onPress: () => jobs.handleRestockItem(item.id),
      testID: pantryTestIDs.itemBoughtMoreButton,
    },
    {
      icon: 'restaurant-outline',
      label: t('jobs.use'),
      onPress: () => jobs.handleConsumeItem(item.id),
      takes: true,
      testID: pantryTestIDs.itemUseButton,
    },
    {
      icon: 'trash-outline',
      label: t('jobs.throwOut'),
      onPress: () => jobs.handleWasteItem(item.id),
      takes: true,
      testID: pantryTestIDs.itemThrowOutButton,
    },
    {
      icon: 'calculator-outline',
      label: t('stockCount.title'),
      onPress: () => openFixCount(item.id),
      testID: pantryTestIDs.itemCountButton,
    },
  ];

  return (
    <View style={variants.row}>
      {all.map(({ icon, label, onPress, takes, testID }) => {
        const disabledReason = refusal ?? (takes ? nothingToTake : undefined);
        return (
          <ActionTarget
            key={testID}
            style={[variants.job, disabledReason ? variants.unavailable : null]}
            onPress={onPress}
            disabled={false}
            disabledReason={disabledReason}
            accessibilityLabel={label}
            testID={testID}
          >
            <Icon name={icon} size="md" tone="primary" />
            <Text role="label" align="center">
              {label}
            </Text>
          </ActionTarget>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  job: {
    flexGrow: 1,
    alignItems: 'center',
    gap: theme.spacing.xs,
    minHeight: theme.sizes.touchTarget.min,
    paddingHorizontal: theme.spacing.xs,
    paddingVertical: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    variants: {
      // Across, a name wraps inside its quarter; two by two, each grows to a
      // half. Never by `flex` or `flexBasis`: Yoga keeps a mounted view's first
      // basis, so a new text size would not move it. (react-native 0.88.2)
      twoByTwo: {
        true: { width: '45%' },
        false: { width: '20%' },
      },
    },
  },
  unavailable: {
    opacity: theme.opacity.disabled,
  },
}));
