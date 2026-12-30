import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { StyleSheet } from 'react-native-unistyles';
import { NotificationItem } from '#features/notifications/components/NotificationItem';
import { EmptyNotifications } from '#features/notifications/components/EmptyNotifications';
import { DataStateView } from '#components/organisms/DataStateView';
import { NotificationHeader } from '#features/notifications/components/NotificationHeader';
import { NotificationGroupHeader } from '#features/notifications/components/NotificationGroupHeader';
import { NotificationFilters } from '#features/notifications/components/NotificationFilters';
import { UrgentNotificationsBanner } from '#features/notifications/components/UrgentNotificationsBanner';
import { useNotifications } from '#features/notifications/hooks/useNotifications';
import { useNotificationHistory } from '#features/notifications/hooks/useNotificationHistory';
import type { Notification } from '#features/notifications/domain/notification';
import type { NotificationCategory } from '#features/notifications/domain/notificationCategory';
import { notificationDestination } from '#services/push/notificationDestination';
import { SubScreen } from '#components/templates/SubScreen';
import { useScreenListInset } from '#components/templates/useScreenListInset';
import { ListWithControls } from '#components/templates/ListWithControls';
import { NotificationActionHandler } from '#features/notifications/components/NotificationActionHandler';
import {
  groupNotificationsByDate,
  createNotificationFeedRows,
  type NotificationFeedRow,
} from '#features/notifications/utils/notificationGrouping';
import { FlashList } from '@shopify/flash-list';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';

export const NotificationListScreen: React.FC = () => {
  useScreenTransition('NotificationListScreen');
  const { t } = useTranslation('notifications');
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate header={{ title: t('labels.notifications'), back: goBack }}>
      <NotificationActionHandler>
        {({ handleNotificationAction }) => (
          <NotificationFeed onAction={handleNotificationAction} />
        )}
      </NotificationActionHandler>
    </HeldDataGate>
  );
};

/** The feed; a notification that asks for an action goes to `onAction`. */
const NotificationFeed: React.FC<{
  onAction: (notification: Notification) => void;
}> = ({ onAction }) => {
  const { t } = useTranslation('notifications');
  const listInset = useScreenListInset({ belowControls: true });
  const { toNotificationDestination, toNotificationSettings } =
    useAppNavigation();
  const [filterCategory, setFilterCategory] =
    useState<NotificationCategory | null>(null);

  const {
    handleMarkAsRead,
    handleMarkAllAsRead,
    handleRemoveNotification,
    handleClearRead,
    recipesNamedBy,
    placeNamedBy,
  } = useNotifications();

  const {
    notifications,
    state: historyState,
    retry,
  } = useNotificationHistory(filterCategory);

  const filteredGroups = groupNotificationsByDate(notifications);

  // Where it leads is `notificationDestination`'s, which a tapped push asks too.
  const handleNotificationPress = (notification: Notification) => {
    // Never awaited: the read shows at once, and a tap must not wait on the
    // server. A read row is left alone by the hook.
    void handleMarkAsRead(notification.id);

    if (notification.action) {
      onAction(notification);
      return;
    }
    toNotificationDestination(
      notificationDestination({
        type: notification.type,
        category: notification.notificationCategory,
        id: notification.id,
        action: notification.action,
        week:
          notification.data.kind === 'pantryWeeklyDigest'
            ? notification.data.week
            : null,
        recipeIds: recipesNamedBy(notification),
        place: placeNamedBy(notification),
      }),
    );
  };

  // Headers inlined into one array; FlashList tells the two apart by item type.
  const rows = createNotificationFeedRows(filteredGroups, t);

  const hasNotifications = rows.length > 0;

  const keyExtractor = (row: NotificationFeedRow) =>
    row.kind === 'header' ? `header:${row.title}` : row.notification.id;

  const renderRow = ({ item }: { item: NotificationFeedRow }) =>
    item.kind === 'header' ? (
      <NotificationGroupHeader title={item.title} />
    ) : (
      <NotificationItem
        notification={item.notification}
        onPress={handleNotificationPress}
        onDismiss={handleRemoveNotification}
      />
    );

  return (
    <SubScreen
      title={t('labels.notifications')}
      actions={[
        {
          icon: 'settings-outline',
          accessibilityLabel: t('a11y.notificationSettings'),
          onPress: toNotificationSettings,
        },
      ]}
      scroll="list"
      gutter="none"
    >
      <UrgentNotificationsBanner urgentNotifications={filteredGroups.urgent} />

      <ListWithControls
        controls={
          <>
            <NotificationFilters
              selectedCategory={filterCategory}
              onCategoryChange={setFilterCategory}
            />
            <NotificationHeader
              onMarkAllRead={handleMarkAllAsRead}
              onClearRead={() =>
                handleClearRead(
                  notifications.filter(n => n.isRead).map(n => n.id),
                )
              }
              hasNotifications={hasNotifications}
            />
          </>
        }
      >
        <FlashList
          data={rows}
          keyExtractor={keyExtractor}
          renderItem={renderRow}
          getItemType={row => row.kind}
          renderScrollComponent={SwipeAwareScrollComponent}
          ListEmptyComponent={
            // "All caught up" is wrong for a feed the device does not hold yet.
            historyState === 'empty' ? (
              <EmptyNotifications />
            ) : (
              <DataStateView state={historyState} onRetry={retry} />
            )
          }
          contentContainerStyle={[
            styles.gutter,
            !hasNotifications && styles.emptyInset,
            listInset,
          ]}
        />
      </ListWithControls>
    </SubScreen>
  );
};

const styles = StyleSheet.create(theme => ({
  // The page's inset for each row's own card.
  gutter: {
    paddingHorizontal: theme.layout.pageGutter,
  },
  emptyInset: {
    flex: 1,
  },
}));
