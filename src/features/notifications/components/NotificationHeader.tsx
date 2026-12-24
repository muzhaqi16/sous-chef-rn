import React from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { TextLink } from '#components/atoms/TextLink';

interface NotificationHeaderProps {
  onMarkAllRead: () => void;
  /** Clears the READ notifications; unread ones are left alone. */
  onClearRead: () => void;
  hasNotifications: boolean;
}

export const NotificationHeader: React.FC<NotificationHeaderProps> = ({
  onMarkAllRead,
  onClearRead,
  hasNotifications,
}) => {
  const { t } = useTranslation('notifications');
  if (!hasNotifications) return null;

  return (
    <View style={styles.container}>
      <TextLink
        label={t('notifications.markAllRead')}
        onPress={onMarkAllRead}
      />
      <TextLink label={t('labels.clearRead')} onPress={onClearRead} />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: theme.spacing.lg,
    // Wrapped links keep their touch targets apart.
    rowGap: theme.sizes.touchTarget.min - theme.type.label.lineHeight,
  },
}));
