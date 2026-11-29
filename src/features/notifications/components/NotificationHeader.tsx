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
  const { t } = useTranslation();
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

// Text links under the chips, one stack step below them; the screen supplies
// the gutter, and the list's lead-in the space below.
const styles = StyleSheet.create(() => ({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
}));
