import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Label } from '#components/atoms/Label';

interface EntryRowRemoveButtonProps {
  onPress: () => void;
  disabled?: boolean;
}

/**
 * An entry row's remove control, level with the inputs beside it. An unseen
 * label the size of theirs sits above it, so it keeps level at any text size.
 */
export const EntryRowRemoveButton: React.FC<EntryRowRemoveButtonProps> = ({
  onPress,
  disabled = false,
}) => {
  const { t } = useTranslation('catalog');
  return (
    <View style={styles.column}>
      <View
        style={styles.labelSpacer}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Label> </Label>
      </View>
      <IconButton
        name="trash-outline"
        size="sm"
        tone="error"
        onPress={onPress}
        accessibilityLabel={t('labels.remove')}
        disabled={disabled}
        style={styles.button}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  // The fields beside it space their label from their input by this much.
  column: {
    flex: 0.1,
    gap: theme.spacing.sm,
  },
  labelSpacer: {
    opacity: 0,
  },
  button: {
    height: theme.sizes.input.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
