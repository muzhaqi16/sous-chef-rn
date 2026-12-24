import React from 'react';
import { useTranslation, type TranslationKey } from '#i18n';
import {
  ChipScrollRow,
  type ChipOption,
} from '#components/molecules/ChipScrollRow';
import { kitTestIDs } from '#components/testIDs';
import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
} from '#features/notifications/domain/notificationCategory';
import { notificationsTestIDs } from '#features/notifications/testIDs';

interface NotificationFiltersProps {
  selectedCategory: NotificationCategory | null;
  onCategoryChange: (category: NotificationCategory | null) => void;
}

// The "All" chip's key, since the absence of a category is `null`.
const ALL_TAB = 'all';
type FilterTabId = NotificationCategory | typeof ALL_TAB;

// Static category → locale key map so the label lookup can't drift from the
// enum (a new category is a compile error until it gets a key).
const CATEGORY_LABEL_KEYS: Record<
  NotificationCategory,
  TranslationKey<'notifications'>
> = {
  HOME: 'labels.home',
  PANTRY: 'labels.pantry',
  RECIPE: 'notifications.categoryRecipe',
  SHOPPING: 'labels.shopping',
  SYSTEM: 'labels.system',
};

/** The notifications list's category filter, the kit's chip strip. */
export const NotificationFilters: React.FC<NotificationFiltersProps> = ({
  selectedCategory,
  onCategoryChange,
}) => {
  const { t } = useTranslation('notifications');

  // Resolve labels at render time so a language switch re-labels the tabs.
  const keys: FilterTabId[] = [ALL_TAB, ...NOTIFICATION_CATEGORIES];
  const options: ChipOption<FilterTabId>[] = keys.map(key => ({
    key,
    label: t(key === ALL_TAB ? 'labels.all' : CATEGORY_LABEL_KEYS[key]),
    testID: kitTestIDs.filterTab(notificationsTestIDs.filterTabs, key),
  }));

  return (
    <ChipScrollRow<FilterTabId>
      options={options}
      selected={selectedCategory ?? ALL_TAB}
      onSelect={id => onCategoryChange(id === ALL_TAB ? null : id)}
      edgeFadeColor="background"
    />
  );
};
