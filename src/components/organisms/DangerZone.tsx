import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import {
  SectionHeader,
  type SectionHeaderProps,
} from '#components/atoms/SectionHeader';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

interface DangerZoneProps {
  /** Its heading's treatment; omitted where the page draws the heading. */
  heading?: SectionHeaderProps['variant'];
  /** What the action takes away. */
  description: string;
  /** The action by name, such as "Delete pantry". */
  actionLabel: string;
  onPress: () => void;
  loading?: boolean;
  /**
   * Why the person can't run it, and who can. Shown in the description's place
   * and read with the action's name.
   */
  disabledReason?: string;
  testID?: string;
}

/** The one drawing of a page's delete or leave: what it does over its button. */
export const DangerZone: React.FC<DangerZoneProps> = ({
  heading,
  description,
  actionLabel,
  onPress,
  loading = false,
  disabledReason,
  testID,
}) => {
  const { t } = useTranslation('common');
  return (
    <View style={styles.section}>
      {heading ? (
        <SectionHeader variant={heading}>
          {t('labels.dangerZone')}
        </SectionHeader>
      ) : null}
      <Text role="caption" tone="secondary">
        {disabledReason ?? description}
      </Text>
      <Button
        title={actionLabel}
        onPress={onPress}
        variant="danger"
        loading={loading}
        disabled={!!disabledReason}
        accessibilityLabel={accessibilityLabelOf(actionLabel, disabledReason)}
        testID={testID}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  section: {
    gap: theme.layout.stackGap,
  },
}));
