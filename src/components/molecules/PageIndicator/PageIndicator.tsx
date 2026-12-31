import React from 'react';
import { View } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Icon } from '#components/atoms/Icon';
import { Text, type TextTone } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';

export interface PageIndicatorItem {
  label: string;
  /** When true, the dot is an alert mark and the label says it needs fixing. */
  hasError?: boolean;
}

interface PageIndicatorProps {
  pages: readonly (string | PageIndicatorItem)[];
  currentPage: number;
  onPagePress: (index: number) => void;
  /** A page button's id by index: a registry builder, `kitTestIDs.pageIndicator` by default. */
  testIDFor?: (index: number) => string;
}

const normalize = (
  page: string | PageIndicatorItem,
): Required<PageIndicatorItem> => {
  if (typeof page === 'string') return { label: page, hasError: false };
  return { label: page.label, hasError: !!page.hasError };
};

type DotState = 'selected' | 'idle';

const LABEL_TONE: Record<DotState, TextTone> = {
  selected: 'accent',
  idle: 'secondary',
};

const PageIndicatorItemRow: React.FC<{
  label: string;
  testID: string;
  selected: boolean;
  hasError: boolean;
  onPress: () => void;
}> = ({ label, testID, selected, hasError, onPress }) => {
  const state: DotState = selected ? 'selected' : 'idle';
  const variantStyles = styles.useVariants({ state });
  const { t } = useTranslation('common');

  return (
    <AppPressable
      // Indexed, not label-derived: the labels are translated, so a test
      // targeting them would pass in English and fail in every other locale.
      testID={testID}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={hasError ? t('a11y.pageWithError', { label }) : label}
      accessibilityState={{ selected }}
      style={variantStyles.item}
    >
      {hasError ? (
        <View style={variantStyles.mark}>
          <Icon name="alert-circle" size={MARK_SIZE} tone="danger" />
        </View>
      ) : (
        <View style={variantStyles.dot} />
      )}
      <Text
        size="sm"
        weight={selected ? 'semibold' : 'regular'}
        // Flagged, not described: the label is no error copy.
        tone={hasError ? 'danger' : LABEL_TONE[state]}
      >
        {label}
      </Text>
    </AppPressable>
  );
};

export const PageIndicator: React.FC<PageIndicatorProps> = ({
  pages,
  currentPage,
  onPagePress,
  testIDFor = kitTestIDs.pageIndicator,
}) => {
  return (
    <View style={styles.container} accessibilityRole="tablist">
      {pages.map((raw, index) => {
        const { label, hasError } = normalize(raw);
        const selected = currentPage === index;
        return (
          <PageIndicatorItemRow
            key={label}
            label={label}
            testID={testIDFor(index)}
            selected={selected}
            hasError={hasError}
            onPress={() => onPagePress(index)}
          />
        );
      })}
    </View>
  );
};

/** The dot's side, as drawn. */
const DOT = 8;
/** The alert mark's size, on the icon scale. */
const MARK_SIZE = '2xsPlus';

const styles = StyleSheet.create(theme => {
  // A page's dot and label are shorter than the platform floor, and a short
  // label narrower: its target reaches the floor into the strip's padding and
  // the gap between pages, pulled so nothing moves.
  const slack = Math.max(
    0,
    (theme.sizes.touchTarget.min -
      (DOT + theme.spacing.xs + theme.type.body.lineHeight)) /
      2,
  );
  return {
    container: {
      flexDirection: 'row',
      // Large text takes a second line, so every page's name stays whole.
      flexWrap: 'wrap',
      justifyContent: 'center',
      columnGap: theme.spacing.xl,
      rowGap: theme.spacing.md,
      paddingVertical: theme.spacing.md,
      borderBottomWidth: theme.borderWidth.hairline,
      borderBottomColor: theme.colors.border,
    },
    item: {
      alignItems: 'center',
      gap: theme.spacing.xs,
      minWidth: theme.sizes.touchTarget.min,
      paddingVertical: slack,
      marginVertical: -slack,
      paddingHorizontal: theme.spacing.base,
      marginHorizontal: -theme.spacing.base,
    },
    dot: {
      width: DOT,
      height: DOT,
      borderRadius: theme.radii.full,
      variants: {
        state: {
          selected: { backgroundColor: theme.colors.primary },
          idle: { backgroundColor: theme.colors.border },
        },
      },
    },
    // Bigger than the dot, pulled to take its space: no label moves.
    mark: {
      width: theme.sizes.icon[MARK_SIZE],
      height: theme.sizes.icon[MARK_SIZE],
      margin: (DOT - theme.sizes.icon[MARK_SIZE]) / 2,
      justifyContent: 'center',
    },
  };
});
