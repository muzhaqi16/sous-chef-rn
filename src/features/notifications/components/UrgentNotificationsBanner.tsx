import React from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import type { Notification } from '#features/notifications/domain/notification';
import { Text } from '#components/atoms/Text';
import { commonStyles } from '#styles/commonStyles';

interface UrgentNotificationsBannerProps {
  urgentNotifications: readonly Notification[];
}

export const UrgentNotificationsBanner: React.FC<
  UrgentNotificationsBannerProps
> = ({ urgentNotifications }) => {
  const { t } = useTranslation('notifications');
  const unreadUrgentCount = urgentNotifications.filter(n => !n.isRead).length;

  if (unreadUrgentCount === 0) {
    return null;
  }

  return (
    <View style={[commonStyles.pageColumn, styles.urgentBanner]}>
      <Icon name="warning-outline" size="sm" tone="onError" />
      <Text role="label" style={styles.urgentText}>
        {t('notifications.urgentUnread', { count: unreadUrgentCount })}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  urgentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.error,
    padding: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
  },
  urgentText: {
    color: theme.colors.onError,
    marginLeft: theme.spacing.sm,
  },
}));
