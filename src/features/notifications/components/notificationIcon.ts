import type { NotificationType } from '#features/notifications/domain/notification';
import type { IconName } from '#components/atoms/Icon';

export const getNotificationIcon = (type: NotificationType): IconName => {
  switch (type) {
    case 'EXPIRY_REMINDER':
      return 'time';
    case 'LOW_STOCK':
      return 'cube';
    case 'RUNNING_LOW':
      return 'trending-down';
    case 'NEW_ITEM_ADDED':
      return 'add-circle';
    case 'ITEM_UPDATED':
      return 'create';
    case 'ITEM_DELETED':
      return 'trash';
    case 'MEMBERSHIP_INVITE':
      return 'home';
    case 'COLLABORATION_INVITE':
      return 'person-add';
    case 'LIST_UPDATED':
      return 'list';
    case 'HOME_JOINED':
      return 'people';
    case 'LIST_REMINDER':
      return 'alarm';
    case 'SHARED_LIST_CHANGED':
      return 'people-circle';
    case 'MEAL_PLAN_REMINDER':
      return 'calendar';
    case 'COOKING_REMINDER':
      return 'restaurant';
    case 'RECIPE_RECOMMENDATIONS':
      return 'sparkles';
    case 'WEEKLY_DIGEST':
      return 'stats-chart';
    case 'MONTHLY_REPORT':
      return 'bar-chart';
    case 'ACCOUNT_WARNING':
    case 'COLLABORATION_ACCEPTED':
    case 'COLLABORATION_DECLINED':
    case 'COLLABORATOR_PERMISSIONS_UPDATED':
    case 'COLLABORATOR_REMOVED':
    case 'COLLABORATOR_ROLE_CHANGED':
    case 'HOME_INVITATION':
    case 'RECIPE_COOKED':
    case 'RECIPE_SAVED':
    default:
      return 'notifications';
  }
};
