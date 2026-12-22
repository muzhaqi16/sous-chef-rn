import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { catalogTestIDs } from '#features/catalog/testIDs';

interface AddManuallyOptionProps {
  label: string;
  onPress: () => void;
  testIDPrefix: string;
}

/** The add sheet's way to the manual form, before a search and in its results. */
export const AddManuallyOption = ({
  label,
  onPress,
  testIDPrefix,
}: AddManuallyOptionProps) => (
  <AppPressable
    style={styles.action}
    onPress={onPress}
    accessibilityRole="button"
    testID={catalogTestIDs.addManuallyButton(testIDPrefix)}
  >
    <Icon name="add-circle-outline" size="sm" tone="primary" />
    <Text role="bodyStrong" tone="accent" style={styles.label}>
      {label}
    </Text>
  </AppPressable>
);

const styles = StyleSheet.create(theme => ({
  // A plain action beside the cards, its content in line with theirs.
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.layout.rowSlotGap,
    paddingVertical: theme.layout.rowInset,
    paddingHorizontal: theme.layout.rowInsetHorizontal,
    minHeight: theme.sizes.touchTarget.min,
  },
  label: {
    flexShrink: 1,
  },
}));
