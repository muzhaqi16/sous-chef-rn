import React from 'react';
import { useToday } from '#hooks/app/useToday';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { Button } from '#components/molecules/Button';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { SubScreen } from '#components/templates/SubScreen';
import { DataStateView } from '#components/organisms/DataStateView';
import { NotificationActionHandler } from '#features/notifications/components/NotificationActionHandler';
import { useNotificationDetail } from '#features/notifications/hooks/useNotificationDetail';
import { getNotificationCopy } from '#features/notifications/utils/notificationHelpers';
import { RecommendedRecipeList } from '#features/recipes/ui/RecommendedRecipeList';

import type { StaticScreenProps } from '@react-navigation/native';
import { formatDateTimeLong } from '#utils/formatters/date';
import {
  reminderStackIds,
  type NotificationAction,
} from '#features/notifications/domain/notification';
import type { TranslationKey } from '#i18n';

const ACTION_LABEL: Record<
  NotificationAction,
  TranslationKey<'notifications'>
> = {
  ACCEPT_HOME_INVITE: 'notifications.acceptHomeInvitation',
  ACCEPT_SHOPPING_LIST_INVITE: 'notifications.acceptInvitation',
  VIEW_EXPIRING_ITEMS: 'notifications.takeAction',
};

export const NotificationDetailScreen: React.FC<
  // A reminder's push opens it on its stock check, as the list's row does;
  // everything else opens it with the id alone.
  StaticScreenProps<{ id: string; checksStock?: boolean }>
> = ({ route }) => {
  const { t } = useTranslation('notifications');
  const { goBack } = useAppNavigation();
  const today = useToday();
  const { notification, state, retry } = useNotificationDetail(route.params.id);

  if (!notification) {
    return (
      <SubScreen title={t('labels.notifications')} scroll="none">
        <DataStateView
          state={state}
          onRetry={retry}
          empty={{
            icon: 'notifications-off-outline',
            title: t('notifications.notFound'),
          }}
        />
      </SubScreen>
    );
  }

  const { data, details } = notification;
  const copy = getNotificationCopy(notification, t, today);
  const recommended = data.kind === 'recipeRecommendations' ? data.recipes : [];
  const message = <Text role="body">{copy.message}</Text>;

  return (
    <NotificationActionHandler
      key={notification.id}
      checking={route.params.checksStock ? reminderStackIds(notification) : []}
      onDeclined={goBack}
    >
      {({ handleNotificationAction }) => (
        <SubScreen title={t('labels.notifications')}>
          <View style={styles.header}>
            <View style={styles.iconContainer}>
              <Icon name="notifications" size="lg" tone="primary" />
            </View>
            <Text role="title" accessibilityRole="header" style={styles.title}>
              {copy.title}
            </Text>
            <Text role="caption" tone="secondary">
              {formatDateTimeLong(new Date(notification.sentAt))}
            </Text>
          </View>

          {recommended.length > 0 ? (
            <RecommendedRecipeList recipes={recommended} fallback={message} />
          ) : (
            message
          )}

          {!!details && (
            <View style={styles.detailsContainer}>
              <Text role="label" tone="secondary" style={styles.detailsTitle}>
                {t('labels.details')}
              </Text>
              <Text role="caption" tone="primary">
                {details}
              </Text>
            </View>
          )}

          {!!notification.action && (
            <Button
              title={t(ACTION_LABEL[notification.action])}
              onPress={() => handleNotificationAction(notification)}
            />
          )}
        </SubScreen>
      )}
    </NotificationActionHandler>
  );
};

const styles = StyleSheet.create(theme => ({
  header: {
    alignItems: 'center',
    padding: theme.spacing.xl,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  title: {
    marginBottom: theme.spacing.sm,
  },
  detailsContainer: {
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.md,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
  },
  detailsTitle: {
    marginBottom: theme.spacing.sm,
  },
}));
